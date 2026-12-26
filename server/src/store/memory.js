import { randomUUID } from 'node:crypto';

/** In-memory store. Same interface as store/mongo.js. Used for tests and local dev. */
export function createMemoryStore() {
  const users = new Map(); // id -> user
  const usersByEmail = new Map();
  const balls = new Map(); // matchId -> ball[] (ascending seq)
  const predictions = []; // docs
  const chat = new Map(); // matchId -> msg[]
  const summaries = new Map(); // matchId -> summary[]

  return {
    kind: 'memory',
    async init() {},
    async close() {},

    async createUser({ email, name, passwordHash, role }) {
      if (usersByEmail.has(email)) {
        const e = new Error('duplicate');
        e.code = 'DUP';
        throw e;
      }
      const user = { id: randomUUID(), email, name, passwordHash, role, createdAt: Date.now() };
      users.set(user.id, user);
      usersByEmail.set(email, user);
      return { ...user };
    },
    async getUserByEmail(email) {
      const u = usersByEmail.get(email);
      return u ? { ...u } : null;
    },
    async getUserById(id) {
      const u = users.get(id);
      return u ? { ...u } : null;
    },

    async addBall(matchId, ball) {
      if (!balls.has(matchId)) balls.set(matchId, []);
      balls.get(matchId).push({ ...ball });
    },
    async getBalls(matchId, { since = 0, tail = 0, game = null } = {}) {
      let list = (balls.get(matchId) || []).filter((b) => b.seq > since);
      if (game !== null) list = list.filter((b) => b.game === game);
      if (tail > 0) list = list.slice(-tail);
      return list.map((b) => ({ ...b }));
    },
    async getLastBall(matchId) {
      const l = balls.get(matchId) || [];
      return l.length ? { ...l[l.length - 1] } : null;
    },
    async setCommentary(matchId, seq, text, source) {
      const b = (balls.get(matchId) || []).find((x) => x.seq === seq);
      if (b) {
        b.commentary = text;
        b.commentarySource = source;
      }
    },

    /** Returns true if inserted, false if this fan already predicted this over. */
    async addPrediction(p) {
      const dup = predictions.find(
        (x) =>
          x.matchId === p.matchId &&
          x.userId === p.userId &&
          x.game === p.game &&
          x.innings === p.innings &&
          x.over === p.over,
      );
      if (dup) return false;
      predictions.push({ id: randomUUID(), points: null, scored: false, createdAt: Date.now(), ...p });
      return true;
    },
    async getPredictionsForOver(matchId, game, innings, over) {
      return predictions
        .filter((x) => x.matchId === matchId && x.game === game && x.innings === innings && x.over === over)
        .map((x) => ({ ...x }));
    },
    async setPredictionPoints(id, points) {
      const p = predictions.find((x) => x.id === id);
      if (p) {
        p.points = points;
        p.scored = true;
      }
    },
    async getUserPredictions(matchId, userId, limit = 50, { game = null } = {}) {
      return predictions
        .filter((x) => x.matchId === matchId && x.userId === userId && (game === null || x.game === game))
        .sort((a, b) => b.createdAt - a.createdAt)
        .slice(0, limit)
        .map((x) => ({ ...x }));
    },
    async leaderboard(matchId, limit = 50, { game = null } = {}) {
      const agg = new Map();
      for (const p of predictions) {
        if (p.matchId !== matchId || !p.scored || (game !== null && p.game !== game)) continue;
        const a = agg.get(p.userId) || { userId: p.userId, name: p.userName, points: 0, predictions: 0, correct: 0 };
        a.points += p.points;
        a.predictions += 1;
        if (p.points === 10) a.correct += 1;
        agg.set(p.userId, a);
      }
      return [...agg.values()]
        .sort((a, b) => b.points - a.points || b.correct - a.correct || a.name.localeCompare(b.name))
        .slice(0, limit)
        .map((a, i) => ({ rank: i + 1, ...a }));
    },

    async addChat(matchId, msg) {
      if (!chat.has(matchId)) chat.set(matchId, []);
      const m = { id: randomUUID(), matchId, ts: Date.now(), ...msg };
      chat.get(matchId).push(m);
      return { ...m };
    },
    async getChat(matchId, limit = 50, { game = null } = {}) {
      return (chat.get(matchId) || [])
        .filter((m) => game === null || m.game === game)
        .slice(-limit)
        .map((m) => ({ ...m }));
    },

    async saveSummary(matchId, summary) {
      if (!summaries.has(matchId)) summaries.set(matchId, []);
      const list = summaries.get(matchId);
      const id = `${matchId}:${summary.game}:${summary.innings}`;
      const s = { id, matchId, ...summary };
      const idx = list.findIndex((x) => x.id === id);
      if (idx >= 0) list[idx] = s;
      else list.push(s);
      return { ...s };
    },
    async getSummaries(matchId, limit = 10) {
      return (summaries.get(matchId) || []).slice(-limit).reverse().map((s) => ({ ...s }));
    },
  };
}
