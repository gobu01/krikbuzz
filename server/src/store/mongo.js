import { MongoClient } from 'mongodb';
import { randomUUID } from 'node:crypto';

/**
 * MongoDB store. Same interface as store/memory.js.
 * Collections: users, balls, predictions, chat. Documents use string UUID `_id`s.
 */
export function createMongoStore({ uri, dbName }) {
  let client;
  let db;
  const strip = ({ _id, ...rest }) => ({ id: _id, ...rest });

  return {
    kind: 'mongo',

    async init() {
      client = new MongoClient(uri, { serverSelectionTimeoutMS: 8000 });
      await client.connect();
      db = client.db(dbName);
      await Promise.all([
        db.collection('users').createIndex({ email: 1 }, { unique: true }),
        db.collection('balls').createIndex({ matchId: 1, seq: 1 }, { unique: true }),
        db.collection('predictions').createIndex(
          { matchId: 1, userId: 1, game: 1, innings: 1, over: 1 },
          { unique: true },
        ),
        db.collection('predictions').createIndex({ matchId: 1, game: 1, innings: 1, over: 1 }),
        db.collection('predictions').createIndex({ matchId: 1, scored: 1, userId: 1 }),
        db.collection('chat').createIndex({ matchId: 1, ts: 1 }),
        db.collection('summaries').createIndex({ matchId: 1, game: -1, innings: -1 }),
      ]);
    },
    async close() {
      await client?.close();
    },

    async createUser({ email, name, passwordHash, role }) {
      const doc = { _id: randomUUID(), email, name, passwordHash, role, createdAt: Date.now() };
      try {
        await db.collection('users').insertOne(doc);
      } catch (e) {
        if (e.code === 11000) {
          const err = new Error('duplicate');
          err.code = 'DUP';
          throw err;
        }
        throw e;
      }
      return strip(doc);
    },
    async getUserByEmail(email) {
      const d = await db.collection('users').findOne({ email });
      return d ? strip(d) : null;
    },
    async getUserById(id) {
      const d = await db.collection('users').findOne({ _id: id });
      return d ? strip(d) : null;
    },

    async addBall(matchId, ball) {
      await db.collection('balls').insertOne({ _id: `${matchId}:${ball.seq}`, ...ball, matchId });
    },
    async getBalls(matchId, { since = 0, tail = 0, game = null } = {}) {
      const q = { matchId, seq: { $gt: since } };
      if (game !== null) q.game = game;
      let docs;
      if (tail > 0) {
        docs = await db.collection('balls').find(q).sort({ seq: -1 }).limit(tail).toArray();
        docs.reverse();
      } else {
        docs = await db.collection('balls').find(q).sort({ seq: 1 }).toArray();
      }
      return docs.map(({ _id, ...b }) => b);
    },
    async getLastBall(matchId) {
      const d = await db.collection('balls').find({ matchId }).sort({ seq: -1 }).limit(1).next();
      if (!d) return null;
      const { _id, ...b } = d;
      return b;
    },
    async setCommentary(matchId, seq, text, source) {
      await db
        .collection('balls')
        .updateOne({ _id: `${matchId}:${seq}` }, { $set: { commentary: text, commentarySource: source } });
    },

    async addPrediction(p) {
      try {
        await db
          .collection('predictions')
          .insertOne({ _id: randomUUID(), points: null, scored: false, createdAt: Date.now(), ...p });
        return true;
      } catch (e) {
        if (e.code === 11000) return false;
        throw e;
      }
    },
    async getPredictionsForOver(matchId, game, innings, over) {
      const docs = await db.collection('predictions').find({ matchId, game, innings, over }).toArray();
      return docs.map(strip);
    },
    async setPredictionPoints(id, points) {
      await db.collection('predictions').updateOne({ _id: id }, { $set: { points, scored: true } });
    },
    async getUserPredictions(matchId, userId, limit = 50, { game = null } = {}) {
      const q = { matchId, userId };
      if (game !== null) q.game = game;
      const docs = await db
        .collection('predictions')
        .find(q)
        .sort({ createdAt: -1 })
        .limit(limit)
        .toArray();
      return docs.map(strip);
    },
    async leaderboard(matchId, limit = 50, { game = null } = {}) {
      const match = { matchId, scored: true };
      if (game !== null) match.game = game;
      const rows = await db
        .collection('predictions')
        .aggregate([
          { $match: match },
          {
            $group: {
              _id: '$userId',
              name: { $first: '$userName' },
              points: { $sum: '$points' },
              predictions: { $sum: 1 },
              correct: { $sum: { $cond: [{ $eq: ['$points', 10] }, 1, 0] } },
            },
          },
          { $sort: { points: -1, correct: -1, name: 1 } },
          { $limit: limit },
        ])
        .toArray();
      return rows.map((r, i) => ({
        rank: i + 1,
        userId: r._id,
        name: r.name,
        points: r.points,
        predictions: r.predictions,
        correct: r.correct,
      }));
    },

    async addChat(matchId, msg) {
      const doc = { _id: randomUUID(), matchId, ts: Date.now(), ...msg };
      await db.collection('chat').insertOne(doc);
      return strip(doc);
    },
    async getChat(matchId, limit = 50, { game = null } = {}) {
      const q = { matchId };
      if (game !== null) q.game = game;
      const docs = await db.collection('chat').find(q).sort({ ts: -1 }).limit(limit).toArray();
      return docs.reverse().map(strip);
    },

    async saveSummary(matchId, summary) {
      const id = `${matchId}:${summary.game}:${summary.innings}`;
      const body = { matchId, ...summary };
      await db.collection('summaries').updateOne({ _id: id }, { $set: body }, { upsert: true });
      return { id, ...body };
    },
    async getSummaries(matchId, limit = 10) {
      const docs = await db
        .collection('summaries')
        .find({ matchId, game: { $type: 'number', $gte: 1 } })
        .sort({ ts: -1 })
        .limit(limit)
        .toArray();
      return docs.map(strip);
    },
  };
}
