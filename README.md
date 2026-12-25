# Krikbuzz Live

A real-time cricket match centre: live scoreboard, ball-by-ball feed with AI commentary, over-by-over predictions with a live leaderboard, fan chat with AI moderation, and "Ask the match".

Stack: Node 22+ + Express + `ws`, MongoDB Atlas, React (Vite), Gemini (`gemini-3.5-flash-lite`) for AI.

## Live URLs

- **Frontend (Firebase Hosting):** https://krikbuzzlive.web.app
- **Backend API & WebSocket (Render):** https://krikbuzz-4y69.onrender.com (also serves the full app from a single origin)
  - Health check: `GET https://krikbuzz-4y69.onrender.com/api/health`
  - WebSocket: `wss://krikbuzz-4y69.onrender.com/ws?matchId=demo&since=0`

> **Note for automated tests:** Firebase Hosting's free Spark plan serves static files only and does not proxy `/api/**` or `/ws`. Point API and WebSocket contract tests at `https://krikbuzz-4y69.onrender.com`. Render's free tier sleeps after ~15 minutes of inactivity and may take 30–60 seconds to wake on the first request.

## Test logins

- **Fan account:** Sign up directly on the site (`/signup`) or via `POST /api/auth/signup` with any email, name, and 8+ character password. Public signup always assigns role `fan`.
- **Admin account (for `POST /api/matches/:id/simulate`):** Seeded automatically at startup from `ADMIN_EMAIL` and `ADMIN_PASSWORD` environment variables (never committed to the repo). Share test admin credentials separately through the submission form rather than committing them here.

## Run it

```bash
npm run install:all
npm run build                 # builds client/dist, served by the API server
cp .env.example .env          # then fill in MONGODB_URI, JWT_SECRET, ADMIN_*, GEMINI_API_KEY
npm start                     # http://localhost:8080
```

`.env` is loaded automatically at startup (existing shell environment variables take precedence).

Dev with hot reload: `npm --prefix server start` and `npm --prefix client run dev` (Vite proxies `/api` and `/ws` to :8080).

Docker: `docker build -t krikbuzz . && docker run -p 8080:8080 --env-file .env krikbuzz`.

| Variable | Purpose |
|---|---|
| `MONGODB_URI`, `MONGODB_DB` | Persistent storage (note: MongoDB Atlas database names are case-sensitive). **Unset = in-memory store (data lost on restart).** |
| `JWT_SECRET` | Token signing key. Unset = random per boot. |
| `ADMIN_EMAIL`, `ADMIN_PASSWORD` | Seeds the admin account if that email does not already exist. Signup can only ever create `fan`s. |
| `GEMINI_API_KEY`, `GEMINI_MODEL` | Enables AI commentary, Q&A phrasing, moderation and innings summaries (default `gemini-3.5-flash-lite`). Unset = deterministic fallbacks. |
| `AI_TIMEOUT_MS` | Timeout per Gemini request in ms (default `6000`). |
| `BALL_INTERVAL_MS` | Demo pace (default `2000`, spec needs at most `3000`). |
| `SIMULATOR=off` | Disable the timer (tests drive balls through the admin endpoint). |

## Tests

```bash
npm test      # 24 tests: unit (scoring, moderation, grounding, summary, limiter) + HTTP/WebSocket contract tests
```

Contract tests boot the real server on a random port and cover auth and roles, sequenced balls and `since` replay, scoreboard correct to the ball, reconnect replay order, 50 simultaneous WebSocket clients each receiving every ball within 1 s, prediction locking/duplicates/scoring/leaderboard, chat rate limit (429) and moderation (422), grounded Ask answers and refusals, and innings summaries.

## API

All bodies are JSON; auth is `Authorization: Bearer <token>`.

| Endpoint | Notes |
|---|---|
| `GET /api/health` | `{status:"ok"}` |
| `POST /api/auth/signup`, `POST /api/auth/login` | `{token, user}`; `GET /api/auth/me` |
| `GET /api/matches`, `GET /api/matches/:id` | live scoreboard, current batter/bowler, prediction state |
| `GET /api/matches/:id/balls?since=<seq>&tail=<n>` | `{balls}` with `seq > since`, ascending |
| `GET /api/matches/:id/summaries` | completed innings summaries with 3 grounded highlights |
| `WS /ws?matchId=<id>&since=<seq>` | messages: `ball` (with `seq`), `commentary`, `chat`, `leaderboard`, `over_result`, `innings_summary` |
| `POST /api/matches/:id/predictions` | `{innings, over, bucket}`; bucket `"0-5"`, `"6-10"`, `"11+"`; 201 / 400 / 401 / 409 |
| `GET /api/matches/:id/predictions/mine`, `GET /api/matches/:id/leaderboard` | |
| `GET/POST /api/matches/:id/chat` | POST `{text}`: 201 / 400 / 401 / **422** moderated / **429** rate limited |
| `POST /api/matches/:id/ask` | `{question}` -> `{answer, source}` |
| `POST /api/matches/:id/simulate` | **admin only**: `{count}` emits balls now; `{action:"pause"|"resume"}` |

Conventions: `over` is 0-based everywhere (over 0 is the first over) and is the same value on balls and predictions. A ball carries `seq`, `game`, `innings`, `over`, `ballInOver` (legal balls bowled in the over after this delivery), `legal`, `runs` (added to the total), `batRuns`, `extra` (`wd|nb|b|lb`), `wicket`, `dismissal`, `score` (team score after the ball) and `commentary`.

## Design, and the walkthrough questions

### How a reconnecting fan gets missed balls

Every delivery gets a gap-free integer `seq`, is **persisted first**, then broadcast. A client reconnects to `/ws?matchId=demo&since=<last seq it saw>` and the server:

1. subscribes the socket in *queue mode*: live messages are buffered, not sent;
2. reads every ball with `seq > since` from storage and sends them in order;
3. drains the buffer, skipping anything already sent;
4. switches the socket to live mode.

Because persistence happens before broadcast, a ball is always in the stored replay or the buffer (or both, and duplicates are dropped by `seq`). If a live ball ever arrives with a gap, the socket drops back into catch-up automatically. The React client keeps `lastSeq` and reconnects with backoff, also on `online` and tab-visible events.

### How the AI is stopped from inventing stats

- **Commentary**: the model only sees that one ball's fields. Its output is rejected if it contains any number not present in that input, or runs long, and a deterministic template (also built only from the ball) is used instead. It runs after the ball is persisted and broadcast, off the hot path, with a 6 s timeout, a 429 rate-limit cooldown, and background throttling (12 s routine / 6 s key events) so a slow or rate-limited LLM never blocks the feed or burns free-tier quota.
- **Innings summaries**: generated when an innings ends with 3 highlights. Every number in the LLM JSON must appear in the computed facts JSON, otherwise a deterministic 3-highlight summary is stored.
- **Ask the match**: numbers come from code, not the model.
  1. Recognised questions (top scorer, score, wickets, run rate, boundaries, extras, last wicket, target, a named player...) are answered by deterministic queries over the stored balls.
  2. Anything else may be phrased by the LLM from a facts JSON built from the stored balls; the reply is accepted only if every number is in the facts, no number is written as a word, and every capitalised name is a known player or team.
  3. Otherwise a fixed refusal. Questions about unknown players, forecasts ("who will win") and off-topic topics are refused.

### What breaks first at 100,000 fans

1. **The single WebSocket process.** 100k sockets at one ball per 2 s plus a commentary message is ~100k sends/s from one Node event loop, plus file descriptors and per-socket memory. Fix: shard the hub across instances with Redis pub/sub (or NATS); each instance subscribes once per match and fans out locally. The `hub.broadcast` function is the only seam that needs to change.
2. **Reconnect storms hitting the database.** After a network blip, many fans ask for `since=N` at once. Fix: an in-memory ring buffer of the last few hundred balls per match in every instance, so replays rarely touch storage, plus CDN caching for `GET /balls`.
3. **Per-instance rate limits and counters.** The chat and login limiters are in memory per instance; behind a load balancer they need shared Redis counters.
4. **Chat and leaderboard broadcast volume.** Coalesce chat into short batches and send leaderboard diffs only to those in the top ranks.

## Honest status

- **Implemented:** M1–M7, **G2** (AI innings summary with 3 highlights), **wicket alerts** (in-app toast + browser `Notification` API when tab is open), **voice "Ask the match"** (Web Speech API), and **offline scorecard** (service worker shell cache + `localStorage` snapshot).
- **Not implemented / partial:**
  - **G1** (Redis pub/sub across 2 instances; the `hub.broadcast` seam is documented above).
  - **PWA installability:** `client/public/manifest.webmanifest` currently has `"icons": []`.
  - **Background Web Push (VAPID):** wicket notifications work while the app is open, not when closed.
- **Verified:** All 24 unit/contract tests pass (`npm test`), client production build succeeds (`npm run build`), and end-to-end startup verified against live MongoDB Atlas (`krikbuzz`) and Gemini (`gemini-3.5-flash-lite`). On Gemini's free tier, background commentary uses the 429 cooldown and throttling described above and falls back to grounded templates whenever quota is exhausted.

See [ARCHITECTURE.md](./ARCHITECTURE.md) for the system diagram, MongoDB data model, replay protocol, and scaling trade-offs.

## AI usage log

Record how AI tools were used while building this project (fill in any additional entries before submitting):

| Date | Area | Tool / Model | Summary of use & human review |
|---|---|---|---|
| 2026-12-21 | Core backend, tests & React UI | Coding assistant + Gemini | Scaffolded Express/`ws` API, ball simulator, MongoDB/in-memory stores, contract tests, and mobile-first UI; reviewed scoring rules, replay ordering, and ran `npm test`. |
| 2026-12-22 | Bonus features & CI/CD | Coding assistant | Added innings summaries, offline scorecard shell, voice Ask, and deployment workflow; checked grounding logic and UI states. |
| 2026-12-24 | Deployment, responsive CSS & docs | Antigravity | Configured free Firebase Hosting + Render backend (`VITE_API_URL`), updated GitHub Actions CI/CD, improved mobile/tablet responsiveness in `client/src/styles.css`, and added `ARCHITECTURE.md` + updated `README.md`. |
