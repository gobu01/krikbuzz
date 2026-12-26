// Ingest pipeline: every delivery goes through here, in order, exactly once.
//   assign seq + score snapshot -> persist -> broadcast -> score predictions -> (async) commentary
import { applyBall, bucketFor, emptyTally, predictionPoints, snapshot, ballLabel } from './scoring.js';
import { getMatch } from './matches.js';

export function createEngine({ store, hub, ai, log = console }) {
  const states = new Map();

  function newState() {
    return {
      seq: 0,
      game: 1,
      innings: 1,
      nextOver: 0, // first over of the current innings that has not started yet
      tally: emptyTally(),
      overKey: null,
      overRuns: 0,
      chain: Promise.resolve(),
    };
  }

  const stateOf = (matchId) => {
    if (!states.has(matchId)) states.set(matchId, newState());
    return states.get(matchId);
  };

  /** Restore counters after a restart so seq keeps increasing. */
  async function init(matchId) {
    const s = stateOf(matchId);
    const last = await store.getLastBall(matchId);
    if (!last) return;
    s.seq = Number.isInteger(last.seq) ? last.seq : 0;
    // A restart abandons any half-played game: start the next one cleanly.
    const prevGame = Number.isInteger(last.game) && last.game >= 1 ? last.game : 0;
    s.game = prevGame + 1;
    s.innings = 1;
    s.nextOver = 0;
    s.tally = emptyTally();
  }

  function getState(matchId) {
    const s = stateOf(matchId);
    return { game: s.game, innings: s.innings, nextOver: s.nextOver, lastSeq: s.seq };
  }

  async function scoreOver(matchId, game, innings, over, runs) {
    const bucket = bucketFor(runs);
    const preds = await store.getPredictionsForOver(matchId, game, innings, over);
    for (const p of preds) await store.setPredictionPoints(p.id, predictionPoints(p.bucket, bucket));
    hub.broadcast(matchId, { type: 'over_result', game, innings, over, runs, bucket, predictions: preds.length });
    if (preds.length) {
      hub.broadcast(matchId, { type: 'leaderboard', leaderboard: await store.leaderboard(matchId, 10, { game }) });
    }
  }

  function queueCommentary(matchId, ball) {
    setImmediate(async () => {
      try {
        const { text, source } = await ai.commentary(ball);
        await store.setCommentary(matchId, ball.seq, text, source);
        hub.broadcast(matchId, { type: 'commentary', seq: ball.seq, text, source });
      } catch (e) {
        log.warn?.('commentary failed', e.message);
      }
    });
  }

  function queueInningsSummary(matchId, game, innings) {
    if (!Number.isInteger(game) || game < 1) return;
    setImmediate(async () => {
      try {
        const match = getMatch(matchId);
        if (!match || !ai.inningsSummary) return;
        const gameBalls = await store.getBalls(matchId, { game });
        const inningsBalls = gameBalls.filter((b) => b.innings === innings);
        if (!inningsBalls.length) return;
        const summary = await ai.inningsSummary(inningsBalls, match, game, innings);
        if (!summary) return;
        const saved = await store.saveSummary(matchId, summary);
        hub.broadcast(matchId, { type: 'innings_summary', summary: saved });
      } catch (e) {
        log.error?.('innings summary failed', e.message);
      }
    });
  }

  async function doIngest(matchId, d) {
    const s = stateOf(matchId);
    // ---- synchronous section: state (and therefore prediction locking) updates first ----
    s.seq += 1;
    const game = Number.isInteger(d.game) && d.game >= 1 ? d.game : (Number.isInteger(s.game) && s.game >= 1 ? s.game : 1);
    s.game = game;
    s.innings = d.innings;
    s.tally = applyBall(s.tally, d);
    const key = `${game}:${d.innings}:${d.over}`;
    if (s.overKey !== key) {
      s.overKey = key;
      s.overRuns = 0;
    }
    s.overRuns += d.runs;
    s.nextOver = d.over + 1; // this over has started, so it is locked for predictions

    const overDone = (d.legal && d.ballInOver === 6) || d.inningsEnd;
    const ball = {
      matchId,
      seq: s.seq,
      game,
      innings: d.innings,
      over: d.over,
      ballInOver: d.ballInOver,
      label: ballLabel(d.over, d.ballInOver, d.legal),
      legal: d.legal,
      runs: d.runs,
      batRuns: d.batRuns,
      extra: d.extra || null,
      wicket: Boolean(d.wicket),
      dismissal: d.dismissal || null,
      batter: d.batter,
      bowler: d.bowler,
      battingTeam: d.battingTeam,
      bowlingTeam: d.bowlingTeam,
      target: d.target || null,
      inningsEnd: Boolean(d.inningsEnd),
      matchEnd: Boolean(d.matchEnd),
      score: snapshot(s.tally),
      commentary: null,
      ts: Date.now(),
    };
    const finishedOver = overDone ? { game, innings: d.innings, over: d.over, runs: s.overRuns } : null;
    if (d.inningsEnd) {
      s.tally = emptyTally();
      s.overKey = null;
      s.nextOver = 0;
      s.innings = d.matchEnd ? 1 : d.innings + 1;
      s.game = d.matchEnd ? game + 1 : game;
    }
    // ---- persist first, then fan out, so replay-from-storage can never miss a live ball ----
    await store.addBall(matchId, ball);
    hub.broadcast(matchId, { type: 'ball', ...ball });
    queueCommentary(matchId, ball);
    if (d.inningsEnd) queueInningsSummary(matchId, game, d.innings);
    if (finishedOver) await scoreOver(matchId, finishedOver.game, finishedOver.innings, finishedOver.over, finishedOver.runs);
    if (d.matchEnd) {
      hub.broadcast(matchId, { type: 'leaderboard', leaderboard: [] });
      hub.broadcast(matchId, { type: 'match_reset', game: game + 1 });
    }
    return ball;
  }

  /** Serialised: seq order == broadcast order, even under concurrent callers. */
  function ingest(matchId, draft) {
    const s = stateOf(matchId);
    const run = s.chain.then(() => doIngest(matchId, draft));
    s.chain = run.catch((e) => log.error?.('ingest failed', e));
    return run;
  }

  return { init, ingest, getState };
}
