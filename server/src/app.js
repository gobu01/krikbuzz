import express from 'express';
import cors from 'cors';
import fs from 'node:fs';
import path from 'node:path';
import { createAuth, publicUser } from './auth.js';
import { createLimiter } from './ratelimit.js';
import { createModerator } from './moderation.js';
import { answerQuestion } from './ask.js';
import { getMatch, MATCHES } from './matches.js';
import { computeScoreboard, isBucket, OVERS_PER_INNINGS } from './scoring.js';

const EMAIL_RE = /^[^\s@]{1,64}@[^\s@]{1,255}\.[^\s@]{2,}$/;
const wrap = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);

export function createApp({ config, store, hub, engine, ai, simulator }) {
  const app = express();
  const auth = createAuth({ store, config });
  const moderator = createModerator(ai);
  const chatLimiter = createLimiter(config.chatLimit);
  const askLimiter = createLimiter({ max: 20, windowMs: 60_000 });
  const loginFails = createLimiter({ max: 10, windowMs: 15 * 60_000 });

  app.set('trust proxy', true);
  app.disable('x-powered-by');
  app.use(cors());
  app.use(express.json({ limit: '10kb' }));

  const withMatch = (req, res, next) => {
    const match = getMatch(req.params.id);
    if (!match) return res.status(404).json({ error: 'Match not found' });
    req.match = match;
    next();
  };

  async function currentGameBalls(matchId, last) {
    if (!last) return [];
    if (Number.isInteger(last.game) && last.game >= 1) {
      return store.getBalls(matchId, { game: last.game });
    }
    // Fallback for legacy balls stored with game: null/undefined: slice from after the previous matchEnd.
    const recent = await store.getBalls(matchId, { tail: 300 });
    let start = 0;
    for (let i = recent.length - 2; i >= 0; i--) {
      if (recent[i].matchEnd) { start = i + 1; break; }
    }
    return recent.slice(start);
  }

  async function matchState(match) {
    const last = await store.getLastBall(match.id);
    const balls = await currentGameBalls(match.id, last);
    return {
      id: match.id,
      title: match.title,
      format: match.format,
      oversPerInnings: match.oversPerInnings,
      teams: match.teams.map((t) => ({ name: t.name, short: t.short })),
      status: balls.length ? 'live' : 'upcoming',
      game: last?.game ?? null,
      scoreboard: computeScoreboard(balls),
      target: last?.target ?? null,
      current: last
        ? { innings: last.innings, over: last.over, label: last.label, batter: last.batter, bowler: last.bowler, battingTeam: last.battingTeam, bowlingTeam: last.bowlingTeam }
        : null,
      prediction: engine.getState(match.id),
      lastSeq: last?.seq ?? 0,
    };
  }

  // ---------- health ----------
  app.get('/api/health', (req, res) => res.json({ status: 'ok' }));

  // ---------- auth ----------
  app.post('/api/auth/signup', wrap(async (req, res) => {
    const { email, password, name } = req.body || {};
    if (typeof email !== 'string' || !EMAIL_RE.test(email.trim())) return res.status(400).json({ error: 'A valid email is required' });
    if (typeof password !== 'string' || password.length < 8 || password.length > 128) return res.status(400).json({ error: 'Password must be 8-128 characters' });
    if (typeof name !== 'string' || !name.trim() || name.trim().length > 50) return res.status(400).json({ error: 'Name is required (max 50 characters)' });
    try {
      // role is always "fan": it can never be chosen by the client
      const user = await store.createUser({
        email: email.trim().toLowerCase(), name: name.trim(), passwordHash: await auth.hashPassword(password), role: 'fan',
      });
      res.status(201).json({ token: auth.sign(user), user: publicUser(user) });
    } catch (e) {
      if (e.code === 'DUP') return res.status(409).json({ error: 'That email is already registered' });
      throw e;
    }
  }));

  app.post('/api/auth/login', wrap(async (req, res) => {
    const { email, password } = req.body || {};
    if (typeof email !== 'string' || typeof password !== 'string') return res.status(400).json({ error: 'Email and password are required' });
    const key = email.trim().toLowerCase();
    const gate = loginFails.hit(`peek:${key}`);
    if (!gate.ok) return res.status(429).set('Retry-After', Math.ceil(gate.retryAfterMs / 1000)).json({ error: 'Too many attempts. Try again later.' });
    const user = await store.getUserByEmail(key);
    if (!(await auth.verifyPassword(user, password))) return res.status(401).json({ error: 'Invalid email or password' });
    loginFails.reset(`peek:${key}`);
    res.json({ token: auth.sign(user), user: publicUser(user) });
  }));

  app.get('/api/auth/me', auth.requireAuth, (req, res) => res.json({ user: publicUser(req.user) }));

  // ---------- matches & balls ----------
  app.get('/api/matches', wrap(async (req, res) => {
    res.json({ matches: await Promise.all(MATCHES.map(matchState)) });
  }));

  app.get('/api/matches/:id', withMatch, wrap(async (req, res) => {
    res.json({ match: await matchState(req.match) });
  }));

  app.get('/api/matches/:id/balls', withMatch, wrap(async (req, res) => {
    const since = req.query.since === undefined ? 0 : Number(req.query.since);
    const tail = req.query.tail === undefined ? 0 : Number(req.query.tail);
    if (!Number.isInteger(since) || since < 0) return res.status(400).json({ error: 'since must be a non-negative integer' });
    if (!Number.isInteger(tail) || tail < 0 || tail > 1000) return res.status(400).json({ error: 'tail must be an integer 0-1000' });
    res.json({ balls: await store.getBalls(req.match.id, { since, tail }) });
  }));

  // ---------- predictions ----------
  app.post('/api/matches/:id/predictions', withMatch, auth.requireAuth, wrap(async (req, res) => {
    const { innings, over, bucket } = req.body || {};
    if (!Number.isInteger(innings) || innings < 1 || innings > 2) return res.status(400).json({ error: 'innings must be 1 or 2' });
    if (!Number.isInteger(over) || over < 0 || over >= OVERS_PER_INNINGS) return res.status(400).json({ error: `over must be an integer 0-${OVERS_PER_INNINGS - 1}` });
    if (!isBucket(bucket)) return res.status(400).json({ error: 'bucket must be "0-5", "6-10" or "11+"' });
    const st = engine.getState(req.match.id);
    if (innings !== st.innings) return res.status(409).json({ error: `Predictions are open for innings ${st.innings} only`, state: st });
    if (over < st.nextOver) return res.status(409).json({ error: 'That over has already started: predictions are locked', state: st });
    const inserted = await store.addPrediction({
      matchId: req.match.id, userId: req.user.id, userName: req.user.name, game: st.game, innings, over, bucket,
    });
    if (!inserted) return res.status(409).json({ error: 'You have already predicted this over' });
    res.status(201).json({ prediction: { game: st.game, innings, over, bucket } });
  }));

  app.get('/api/matches/:id/predictions/mine', withMatch, auth.requireAuth, wrap(async (req, res) => {
    const { game } = engine.getState(req.match.id);
    const list = await store.getUserPredictions(req.match.id, req.user.id, 50, { game });
    res.json({ predictions: list.map(({ id, game, innings, over, bucket, points, scored }) => ({ id, game, innings, over, bucket, points, scored })) });
  }));

  app.get('/api/matches/:id/leaderboard', withMatch, wrap(async (req, res) => {
    const { game } = engine.getState(req.match.id);
    res.json({ leaderboard: await store.leaderboard(req.match.id, 50, { game }) });
  }));

  function isValidSummary(s, maxOvers) {
    if (!s || !Number.isInteger(s.game) || s.game < 1) return false;
    if (!Array.isArray(s.highlights) || s.highlights.length === 0) return false;
    const ov = Number(s.overs);
    return Number.isFinite(ov) && ov >= 0 && ov <= maxOvers;
  }

  app.get('/api/matches/:id/summaries', withMatch, wrap(async (req, res) => {
    const maxOvers = req.match.oversPerInnings || OVERS_PER_INNINGS;
    let summaries = [];
    try {
      const raw = await store.getSummaries(req.match.id, 10);
      summaries = raw.filter((s) => isValidSummary(s, maxOvers));
    } catch (e) {
      console.error('getSummaries failed', e.message);
    }

    // Guarantee a summary exists as soon as an innings ends (even if async generation raced or DB write failed).
    const last = await store.getLastBall(req.match.id);
    const completedInnings =
      last && Number.isInteger(last.game) && last.game >= 1
        ? (last.inningsEnd ? last.innings : (last.innings === 2 ? 1 : null))
        : null;

    if (completedInnings) {
      const exists = summaries.some((s) => s.game === last.game && s.innings === completedInnings);
      if (!exists && ai.inningsSummary) {
        try {
          const gameBalls = await store.getBalls(req.match.id, { game: last.game });
          const innBalls = gameBalls.filter((b) => b.innings === completedInnings);
          if (innBalls.length) {
            const generated = await ai.inningsSummary(innBalls, req.match, last.game, completedInnings);
            if (generated) {
              let saved = { id: `${req.match.id}:${generated.game}:${generated.innings}`, matchId: req.match.id, ...generated };
              try {
                saved = await store.saveSummary(req.match.id, generated);
                hub.broadcast(req.match.id, { type: 'innings_summary', summary: saved });
              } catch (saveErr) {
                console.error('on-demand saveSummary failed', saveErr.message);
              }
              summaries = [saved, ...summaries];
            }
          }
        } catch (e) {
          console.error('on-demand summary failed', e.message);
        }
      }
    }
    res.json({ summaries });
  }));

  // ---------- chat ----------
  app.get('/api/matches/:id/chat', withMatch, wrap(async (req, res) => {
    const { game } = engine.getState(req.match.id);
    const msgs = await store.getChat(req.match.id, 50, { game });
    res.json({ messages: msgs.map(({ id, userId, name, text, ts }) => ({ id, userId, name, text, ts })) });
  }));

  app.post('/api/matches/:id/chat', withMatch, auth.requireAuth, wrap(async (req, res) => {
    const text = typeof req.body?.text === 'string' ? req.body.text.trim() : '';
    if (!text || text.length > 280) return res.status(400).json({ error: 'Message must be 1-280 characters' });
    const gate = chatLimiter.hit(`${req.match.id}:${req.user.id}`);
    if (!gate.ok) {
      res.set('Retry-After', String(Math.ceil(gate.retryAfterMs / 1000)));
      return res.status(429).json({ error: 'Slow down: max 5 messages per 10 seconds', retryAfterMs: gate.retryAfterMs });
    }
    const verdict = await moderator.check(text);
    if (verdict.blocked) return res.status(422).json({ error: 'Message blocked by moderation', reason: verdict.reason });
    const { game } = engine.getState(req.match.id);
    const saved = await store.addChat(req.match.id, { userId: req.user.id, name: req.user.name, text, game });
    const message = { id: saved.id, userId: saved.userId, name: saved.name, text: saved.text, ts: saved.ts };
    hub.broadcast(req.match.id, { type: 'chat', message });
    res.status(201).json({ message });
  }));

  // ---------- ask the match ----------
  app.post('/api/matches/:id/ask', withMatch, wrap(async (req, res) => {
    const question = typeof req.body?.question === 'string' ? req.body.question.trim() : '';
    if (!question || question.length > 300) return res.status(400).json({ error: 'question must be 1-300 characters' });
    const gate = askLimiter.hit(req.ip);
    if (!gate.ok) return res.status(429).set('Retry-After', String(Math.ceil(gate.retryAfterMs / 1000))).json({ error: 'Too many questions. Try again shortly.' });
    const last = await store.getLastBall(req.match.id);
    const balls = await currentGameBalls(req.match.id, last);
    const { answer, source } = await answerQuestion({ question, balls, match: req.match, ai });
    res.json({ answer, source });
  }));

  // ---------- admin ----------
  app.post('/api/matches/:id/simulate', withMatch, auth.requireAdmin, wrap(async (req, res) => {
    if (req.match.id !== 'demo') return res.status(400).json({ error: 'Only the demo match can be simulated' });
    const { count = 1, action } = req.body || {};
    if (action === 'pause') simulator.pause();
    else if (action === 'resume') simulator.resume();
    else if (action !== undefined && action !== 'emit') return res.status(400).json({ error: 'action must be pause, resume or emit' });
    let emitted = 0;
    if (action === undefined || action === 'emit') {
      if (!Number.isInteger(count) || count < 1 || count > 120) return res.status(400).json({ error: 'count must be an integer 1-120' });
      await simulator.emit(count);
      emitted = count;
    }
    res.json({ ok: true, emitted, paused: simulator.isPaused(), lastSeq: engine.getState(req.match.id).lastSeq });
  }));

  // ---------- static client ----------
  if (config.clientDir && fs.existsSync(config.clientDir)) {
    app.use(express.static(config.clientDir));
    app.get(/^\/(?!api\/|ws).*/, (req, res) => res.sendFile(path.join(config.clientDir, 'index.html')));
  }

  app.use('/api', (req, res) => res.status(404).json({ error: 'Not found' }));
  // eslint-disable-next-line no-unused-vars
  app.use((err, req, res, next) => {
    if (err.type === 'entity.parse.failed') return res.status(400).json({ error: 'Invalid JSON' });
    if (err.type === 'entity.too.large') return res.status(413).json({ error: 'Payload too large' });
    console.error(err);
    res.status(500).json({ error: 'Internal error' });
  });

  app.locals.stop = () => { chatLimiter.stop(); askLimiter.stop(); loginFails.stop(); };
  app.locals.auth = auth;
  return app;
}
