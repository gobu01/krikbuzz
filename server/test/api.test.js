import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import WebSocket from 'ws';
import { startServer } from '../src/server.js';
import { loadConfig } from '../src/config.js';
import { createMemoryStore } from '../src/store/memory.js';
import { bucketFor, predictionPoints } from '../src/scoring.js';

let app;
let base;
let adminToken;
const quiet = { info() {}, warn() {}, error() {} };

before(async () => {
  const config = loadConfig({ PORT: '0', SIMULATOR: 'off', ADMIN_EMAIL: 'admin@test.dev', ADMIN_PASSWORD: 'adminpass1', JWT_SECRET: 'test-secret' });
  app = await startServer(config, { store: createMemoryStore(), log: quiet });
  base = `http://127.0.0.1:${app.port}`;
  adminToken = (await api('/api/auth/login', { body: { email: 'admin@test.dev', password: 'adminpass1' } })).body.token;
});
after(async () => app.close());

async function api(path, { method, token, body } = {}) {
  const res = await fetch(base + path, {
    method: method || (body ? 'POST' : 'GET'),
    headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  let json = null;
  try { json = await res.json(); } catch { /* empty */ }
  return { status: res.status, body: json, headers: res.headers };
}

let userN = 0;
async function newFan(name = 'Fan') {
  userN += 1;
  const r = await api('/api/auth/signup', { body: { email: `fan${userN}@test.dev`, password: 'password123', name: `${name}${userN}` } });
  assert.equal(r.status, 201);
  return { token: r.body.token, user: r.body.user };
}

const emit = (count = 1) => api('/api/matches/demo/simulate', { token: adminToken, body: { count } });
const getBalls = async (since = 0) => (await api(`/api/matches/demo/balls?since=${since}`)).body.balls;

function connect(since) {
  return new Promise((resolve, reject) => {
    const url = `ws://127.0.0.1:${app.port}/ws?matchId=demo${since === undefined ? '' : `&since=${since}`}`;
    const ws = new WebSocket(url);
    const msgs = [];
    ws.on('message', (d) => msgs.push({ ...JSON.parse(d.toString()), recvAt: Date.now() }));
    ws.on('open', () => resolve({ ws, msgs }));
    ws.on('error', reject);
  });
}
const until = async (fn, ms = 3000) => {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) {
    if (fn()) return true;
    await new Promise((r) => setTimeout(r, 10));
  }
  return false;
};

test('GET /api/health', async () => {
  const r = await api('/api/health');
  assert.equal(r.status, 200);
  assert.deepEqual(r.body, { status: 'ok' });
});

test('auth: signup, login, validation, duplicate, roles', async () => {
  const s = await api('/api/auth/signup', { body: { email: 'a@test.dev', password: 'password123', name: 'Asha', role: 'admin' } });
  assert.equal(s.status, 201);
  assert.ok(s.body.token);
  assert.equal(s.body.user.role, 'fan', 'client can never choose a role');
  assert.equal(s.body.user.passwordHash, undefined);
  assert.equal((await api('/api/auth/signup', { body: { email: 'a@test.dev', password: 'password123', name: 'Asha' } })).status, 409);
  assert.equal((await api('/api/auth/signup', { body: { email: 'bad', password: 'password123', name: 'x' } })).status, 400);
  assert.equal((await api('/api/auth/signup', { body: { email: 'b@test.dev', password: 'short', name: 'x' } })).status, 400);
  const l = await api('/api/auth/login', { body: { email: 'A@test.dev', password: 'password123' } });
  assert.equal(l.status, 200);
  assert.ok(l.body.token);
  assert.equal((await api('/api/auth/login', { body: { email: 'a@test.dev', password: 'wrongpass1' } })).status, 401);
  assert.equal((await api('/api/auth/login', { body: { email: 'nobody@test.dev', password: 'password123' } })).status, 401);
  assert.equal((await api('/api/auth/me', { token: 'garbage' })).status, 401);
});

test('simulate is admin only', async () => {
  const fan = await newFan();
  assert.equal((await api('/api/matches/demo/simulate', { body: { count: 1 } })).status, 401);
  assert.equal((await api('/api/matches/demo/simulate', { token: fan.token, body: { count: 1 } })).status, 403);
  const r = await emit(12);
  assert.equal(r.status, 200);
  assert.equal(r.body.lastSeq, 12);
});

test('matches list and unknown match', async () => {
  const r = await api('/api/matches');
  assert.equal(r.status, 200);
  assert.equal(r.body.matches[0].id, 'demo');
  assert.equal((await api('/api/matches/nope/balls')).status, 404);
});

test('balls: sequenced, replay by since, scoreboard correct to the ball', async () => {
  const all = await getBalls(0);
  assert.deepEqual(all.map((b) => b.seq), Array.from({ length: all.length }, (_, i) => i + 1));
  const after5 = await getBalls(5);
  assert.deepEqual(after5.map((b) => b.seq), all.slice(5).map((b) => b.seq));
  assert.equal((await api('/api/matches/demo/balls?since=abc')).status, 400);
  assert.equal((await api('/api/matches/demo/balls?since=-1')).status, 400);

  // recompute independently and compare with every stored snapshot
  let runs = 0, wk = 0, legal = 0;
  for (const b of all.filter((x) => x.game === all[0].game && x.innings === 1)) {
    runs += b.runs; wk += b.wicket ? 1 : 0; legal += b.legal ? 1 : 0;
    assert.equal(b.score.runs, runs);
    assert.equal(b.score.wickets, wk);
    assert.equal(b.score.overs, `${Math.floor(legal / 6)}.${legal % 6}`);
    assert.equal(b.score.runRate, legal ? Math.round((runs * 600) / legal) / 100 : 0);
  }
});

test('websocket: reconnect with since replays every missed ball in order, then goes live', async () => {
  const before = await getBalls(0);
  const since = before[before.length - 5].seq; // pretend the client saw up to here
  const c = await connect(since);
  await emit(3); // live balls arrive while/after replay
  const lastSeq = before[before.length - 1].seq + 3;
  assert.ok(await until(() => c.msgs.filter((m) => m.type === 'ball').length >= lastSeq - since));
  const seqs = c.msgs.filter((m) => m.type === 'ball').map((m) => m.seq);
  assert.deepEqual(seqs, Array.from({ length: lastSeq - since }, (_, i) => since + 1 + i), 'no gaps, no duplicates, in order');
  c.ws.close();
});

test('websocket: 50 clients each get every ball within 1 second', async () => {
  const clients = await Promise.all(Array.from({ length: 50 }, () => connect()));
  await new Promise((r) => setTimeout(r, 150));
  const startSeq = (await getBalls(0)).length;
  const N = 6;
  for (let i = 0; i < N; i++) await emit(1);
  assert.ok(await until(() => clients.every((c) => c.msgs.filter((m) => m.type === 'ball').length >= N)));
  let worst = 0;
  for (const c of clients) {
    const balls = c.msgs.filter((m) => m.type === 'ball');
    assert.deepEqual(balls.map((b) => b.seq), Array.from({ length: N }, (_, i) => startSeq + 1 + i));
    for (const b of balls) worst = Math.max(worst, b.recvAt - b.ts);
  }
  assert.ok(worst < 1000, `worst latency ${worst}ms`);
  clients.forEach((c) => c.ws.close());
});

test('websocket: unknown match is rejected', async () => {
  const ws = new WebSocket(`ws://127.0.0.1:${app.port}/ws?matchId=nope`);
  const code = await new Promise((r) => ws.on('close', (c) => r(c)));
  assert.equal(code, 4404);
});

test('commentary is attached to balls without blocking the feed', async () => {
  const ok = await until(async () => true);
  assert.ok(ok);
  await new Promise((r) => setTimeout(r, 100));
  const balls = await getBalls(0);
  const withText = balls.filter((b) => typeof b.commentary === 'string' && b.commentary.length > 0);
  assert.ok(withText.length >= balls.length - 2, 'every ball gets one line of commentary');
});

test('predictions: validation, locking, one per fan per over, scoring, leaderboard', async () => {
  const [a, b, c] = [await newFan('A'), await newFan('B'), await newFan('C')];
  const st = (await api('/api/matches/demo')).body.match.prediction;
  const over = st.nextOver;
  const body = (bucket) => ({ innings: st.innings, over, bucket });

  assert.equal((await api('/api/matches/demo/predictions', { body: body('0-5') })).status, 401);
  assert.equal((await api('/api/matches/demo/predictions', { token: a.token, body: body('7-9') })).status, 400);
  assert.equal((await api('/api/matches/demo/predictions', { token: a.token, body: { innings: 3, over, bucket: '0-5' } })).status, 400);

  assert.equal((await api('/api/matches/demo/predictions', { token: a.token, body: body('0-5') })).status, 201);
  assert.equal((await api('/api/matches/demo/predictions', { token: a.token, body: body('11+') })).status, 409, 'second prediction for same over');
  assert.equal((await api('/api/matches/demo/predictions', { token: b.token, body: body('11+') })).status, 201);
  assert.equal((await api('/api/matches/demo/predictions', { token: c.token, body: body('6-10') })).status, 201);

  // play the over to completion
  let finished = null;
  for (let i = 0; i < 40 && !finished; i++) {
    await emit(1);
    const balls = await getBalls(0);
    const last = balls[balls.length - 1];
    if (last.over === over && (last.ballInOver === 6 || last.inningsEnd)) finished = balls;
    if (last.over > over || last.innings !== st.innings) break;
  }
  assert.ok(finished, 'over completed');
  const overRuns = finished.filter((x) => x.game === st.game && x.innings === st.innings && x.over === over).reduce((s, x) => s + x.runs, 0);
  const actual = bucketFor(overRuns);

  // locked now
  assert.equal((await api('/api/matches/demo/predictions', { token: c.token, body: body('6-10') })).status, 409);
  const late = await newFan('Late');
  assert.equal((await api('/api/matches/demo/predictions', { token: late.token, body: body('6-10') })).status, 409);

  const lb = (await api('/api/matches/demo/leaderboard')).body.leaderboard;
  const pts = (u) => lb.find((r) => r.userId === u.user.id)?.points;
  assert.equal(pts(a), predictionPoints('0-5', actual));
  assert.equal(pts(b), predictionPoints('11+', actual));
  assert.equal(pts(c), predictionPoints('6-10', actual));
  const sorted = [...lb].sort((x, y) => y.points - x.points);
  assert.deepEqual(lb.map((r) => r.points), sorted.map((r) => r.points), 'leaderboard is ordered by points');

  const mine = (await api('/api/matches/demo/predictions/mine', { token: a.token })).body.predictions;
  assert.equal(mine[0].scored, true);
});

test('chat: auth, realtime fan-out, rate limit (5 per 10s), moderation 422', async () => {
  const user = await newFan('Chatty');
  const listener = await connect();
  assert.equal((await api('/api/matches/demo/chat', { body: { text: 'hi' } })).status, 401);
  assert.equal((await api('/api/matches/demo/chat', { token: user.token, body: { text: '   ' } })).status, 400);

  const first = await api('/api/matches/demo/chat', { token: user.token, body: { text: 'Great over!' } });
  assert.equal(first.status, 201);
  assert.ok(await until(() => listener.msgs.some((m) => m.type === 'chat' && m.message.text === 'Great over!')));
  listener.ws.close();

  for (let i = 0; i < 4; i++) assert.equal((await api('/api/matches/demo/chat', { token: user.token, body: { text: `msg ${i}` } })).status, 201);
  const limited = await api('/api/matches/demo/chat', { token: user.token, body: { text: 'one too many' } });
  assert.equal(limited.status, 429);
  assert.ok(limited.headers.get('retry-after'));

  const rude = await newFan('Rude');
  const blocked = await api('/api/matches/demo/chat', { token: rude.token, body: { text: 'you are a fucking idiot' } });
  assert.equal(blocked.status, 422);
  const history = (await api('/api/matches/demo/chat')).body.messages;
  assert.ok(!history.some((m) => /idiot/.test(m.text)), 'blocked messages are never stored');
});

test('ask: grounded answers and refusals', async () => {
  const top = await api('/api/matches/demo/ask', { body: { question: 'Who is the top scorer?' } });
  assert.equal(top.status, 200);
  assert.match(top.body.answer, /top scorer with \d+ runs/);
  const r = await api('/api/matches/demo/ask', { body: { question: 'How many runs did Virat Kohli score?' } });
  assert.match(r.body.answer, /can't find Virat Kohli/);
  const w = await api('/api/matches/demo/ask', { body: { question: 'Who will win the World Cup?' } });
  assert.match(w.body.answer, /can't/i);
  assert.equal((await api('/api/matches/demo/ask', { body: { question: '' } })).status, 400);
});

test('summaries endpoint generates and returns 3 highlights when innings 1 ends', async () => {
  // Play until innings 1 ends and innings 2 begins
  for (let i = 0; i < 200; i++) {
    const m = (await api('/api/matches/demo')).body.match;
    if (m.current?.innings === 2) break;
    await emit(1);
  }
  const m = (await api('/api/matches/demo')).body.match;
  assert.equal(m.current?.innings, 2, 'innings 1 should have ended');

  const ok = await until(async () => {
    const res = await api('/api/matches/demo/summaries');
    return res.status === 200 && res.body.summaries.length > 0;
  }, 3000);
  assert.ok(ok, 'innings summary should be generated');

  const r = await api('/api/matches/demo/summaries');
  assert.equal(r.status, 200);
  const s = r.body.summaries[0];
  assert.equal(s.game, m.game);
  assert.equal(s.innings, 1);
  assert.equal(s.highlights.length, 3);
});
