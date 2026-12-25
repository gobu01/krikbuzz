# Krikbuzz Live — Architecture

This document describes the system architecture, data flow, MongoDB data model, AI grounding strategy, and scaling trade-offs for **Krikbuzz Live**.

---

## 1. System Diagram

```mermaid
flowchart LR
  subgraph Client["Fan Browser / Mobile PWA"]
    UI["React + Vite Client\n(Firebase Hosting: krikbuzzlive.web.app)"]
    SW["Service Worker + localStorage\n(offline scorecard snapshot)"]
  end

  subgraph Backend["Node.js 22 Server (Render: krikbuzz-4y69.onrender.com)"]
    API["Express REST API\n/api/auth, /matches, /predictions,\n/chat, /ask, /simulate"]
    WS["WebSocket Hub\n/ws?matchId=demo&since=<seq>"]
    SIM["Ball Simulator\n(demo match loop)"]
    ENG["Match Engine\n(persist-then-broadcast)"]
    AI["Gemini AI Wrapper\n(timeout + 429 cooldown + fallback)"]
  end

  subgraph External["External Services"]
    DB[("MongoDB Atlas\nusers, balls, predictions,\nchat, summaries")]
    LLM["Gemini API\n(commentary, moderation,\nAsk phrasing, summaries)"]
  end

  UI -- "HTTPS REST (VITE_API_URL)" --> API
  UI -- "WSS (VITE_WS_URL)" --> WS
  UI --- SW

  SIM --> ENG
  API -- "admin /simulate" --> ENG
  ENG -- "1. Persist ball" --> DB
  ENG -- "2. Broadcast" --> WS
  ENG -- "3. Off-hot-path AI" --> AI
  API --> DB
  API --> AI
  WS -- "replay since=<seq>" --> DB
  AI --> LLM
```

---

## 2. Deployment Topology

| Component | Hosting | URL |
|---|---|---|
| React SPA (`client/dist`) | Firebase Hosting (Spark / free plan) | `https://krikbuzzlive.web.app` |
| Express API + WebSocket server + static fallback (`Dockerfile`) | Render (free Docker Web Service) | `https://krikbuzz-4y69.onrender.com` |
| Persistent database | MongoDB Atlas (`M0`) | Configured via `MONGODB_URI` |
| AI provider | Google Gemini API | Configured via `GEMINI_API_KEY` |

> **Note for automated contract tests:** Firebase Hosting on the free Spark plan does not proxy `/api/**` or `/ws`. All API and WebSocket traffic (`GET /api/health`, `WS /ws?matchId=demo&since=<seq>`, etc.) is served directly from `https://krikbuzz-4y69.onrender.com`.

CI/CD (`.github/workflows/deploy.yml`):
- Every push / PR to `main` runs `npm test` (24 unit + HTTP/WebSocket contract tests).
- On push to `main`, GitHub Actions builds `client/dist` with `VITE_API_URL` and `VITE_WS_URL` pointing to Render and deploys to Firebase Hosting.
- Render auto-deploys the Docker backend from `main`.

---

## 3. Data Model (MongoDB)

The storage layer has two interchangeable implementations with the same interface: `server/src/store/mongo.js` (production) and `server/src/store/memory.js` (tests / local fallback when `MONGODB_URI` is unset).

| Collection | Key Fields | Indexes |
|---|---|---|
| `users` | `_id` (UUID), `email`, `name`, `passwordHash`, `role` (`"fan"` \| `"admin"`), `createdAt` | Unique `{ email: 1 }` |
| `balls` | `_id` (`"${matchId}:${seq}"`), `matchId`, `seq`, `game`, `innings`, `over` (0-based), `ballInOver`, `legal`, `runs`, `batRuns`, `extra`, `wicket`, `dismissal`, `batter`, `bowler`, `battingTeam`, `bowlingTeam`, `target`, `score`, `commentary`, `commentarySource`, `inningsEnd`, `matchEnd` | Unique `{ matchId: 1, seq: 1 }` |
| `predictions` | `_id` (UUID), `matchId`, `userId`, `name`, `game`, `innings`, `over` (0-based), `bucket` (`"0-5"` \| `"6-10"` \| `"11+"`), `points`, `scored`, `createdAt` | Unique `{ matchId: 1, userId: 1, game: 1, innings: 1, over: 1 }`; `{ matchId: 1, game: 1, innings: 1, over: 1 }`; `{ matchId: 1, scored: 1, userId: 1 }` |
| `chat` | `_id` (UUID), `matchId`, `userId`, `name`, `text`, `ts` | `{ matchId: 1, ts: 1 }` |
| `summaries` | `_id` (UUID), `matchId`, `game`, `innings`, `summary`, `highlights` (3 items), `source` | `{ matchId: 1, game: -1, innings: -1 }` |

### Key Invariants
- **Gap-free replay ordering:** every ball gets a monotonically increasing integer `seq` and is **persisted before broadcast**.
- **No double predictions:** enforced at the database layer via the unique compound index on `(matchId, userId, game, innings, over)`.
- **Role enforcement:** public signup always creates `role: "fan"`; admin accounts are seeded only from `ADMIN_EMAIL` / `ADMIN_PASSWORD`.
- **0-based overs:** `over` is 0-based across balls, predictions, and API payloads (over `0` is the first over).

---

## 4. Realtime Replay-Before-Live Protocol

When a client reconnects to `/ws?matchId=demo&since=<lastSeq>`:

1. **Queue mode:** the hub subscribes the socket and buffers incoming live messages instead of sending them immediately.
2. **Stored replay:** reads every ball with `seq > since` from storage in ascending order and sends them.
3. **Drain buffer:** flushes buffered live messages, dropping any `seq` already sent during replay.
4. **Live mode:** switches the socket to direct delivery. If a gap is ever detected, the socket drops back into catch-up.

The React client (`client/src/useMatch.js`) tracks `lastSeq`, reconnects with exponential backoff + jitter, and also triggers reconnect on browser `online` and tab-visibility events.

---

## 5. AI Grounding & Guardrails

| Feature | How hallucinations / latency are prevented |
|---|---|
| **Ball commentary** | Prompt only includes fields from that single delivery. Output is rejected if it introduces numbers not in the input or exceeds length; falls back to a deterministic grounded template. Runs **after** persist + broadcast, off the hot path. |
| **Ask the match** | Recognised intents (top scorer, score, wickets, run rate, boundaries, extras, last wicket, target, named players) are answered deterministically from stored balls. Open-ended questions may be phrased by Gemini from computed facts JSON, and are rejected if any number isn't in facts, numbers appear as words, or unknown capitalised names appear. Out-of-scope / forecast questions return a fixed refusal. |
| **Chat moderation** | Server-side check blocks abusive/threatening messages with HTTP `422`, combined with a per-user sliding-window rate limiter (`5` messages / `10s`, HTTP `429`). |
| **Innings summaries** | Generated when an innings ends with 3 highlights. Every number in the model JSON must match the computed facts JSON, otherwise a deterministic 3-highlight summary is stored. |
| **Resilience** | Per-request timeout (`AI_TIMEOUT_MS`, default `6000ms`), automatic cooldown on HTTP `429` or repeated timeouts/503s, and background throttling so rate limits never interrupt the live match feed. |

---

## 6. Key Trade-offs & Scaling Path (100,000 Fans)

| Current choice | Trade-off | What breaks first & how to scale |
|---|---|---|
| **Single-process WebSocket hub** | Simple, zero-dependency, fast for tens/hundreds of clients; verified at 50 concurrent sockets < 1s. | First bottleneck at ~100k fans (event loop fan-out, FDs, memory). **Fix:** shard across multiple Node instances behind a load balancer with **Redis pub/sub** (or NATS); `hub.broadcast` is the single seam to replace. |
| **DB reads for `since` replay** | Simple and durable; zero risk of losing history on restart. | Reconnect storms after a network blip spike DB reads. **Fix:** keep a per-match in-memory ring buffer of the last few hundred balls per instance + CDN caching for `GET /api/matches/:id/balls`. |
| **In-memory rate limiters** | Zero extra infrastructure for a single instance. | Counters aren't shared across replicas. **Fix:** move chat and login limiters to Redis. |
| **Render free tier + Firebase Hosting** | \$0 hosting cost with no credit card; keeps `krikbuzzlive.web.app`. | Free Render instance sleeps after ~15 min of inactivity (~30–60s cold start), and frontend/backend use separate origins (CORS enabled, `VITE_API_URL` / `VITE_WS_URL` configured at build time). **Fix for production:** always-on instance behind a single domain/CDN. |
| **Browser Notifications + offline shell** | Works immediately without VAPID key management or icon assets. | Background Web Push when the browser tab is closed requires VAPID + push subscriptions; full PWA installability requires PNG icons in `client/public/manifest.webmanifest`. |
