// Ball simulator: plays T20 games on a loop, forever, with no breaks between innings or
// games, so the demo match always delivers a ball every `intervalMs`.
import { DEMO } from './matches.js';

const pick = (rng, table) => {
  const total = table.reduce((a, [, w]) => a + w, 0);
  let r = rng() * total;
  for (const [v, w] of table) {
    r -= w;
    if (r <= 0) return v;
  }
  return table[table.length - 1][0];
};

const BAT_RUNS = [[0, 34], [1, 31], [2, 9], [3, 1], [4, 15], [6, 10]];
const DISMISSALS = [['bowled', 22], ['caught', 40], ['lbw', 14], ['stumped', 6], ['run out', 18]];

export function createSimulator({ engine, matchId = 'demo', intervalMs = 2000, rng = Math.random, match = DEMO, log = console }) {
  let g = null; // current game state
  let timer = null;
  let paused = false;
  let running = false;

  function startGame(gameNo) {
    g = {
      game: gameNo,
      innings: 1,
      bat: 0, // index into match.teams of the batting side
      legalBalls: 0,
      runs: 0,
      wickets: 0,
      striker: 0,
      nonStriker: 1,
      nextBatter: 2,
      target: null,
    };
  }

  function setupInnings(innings) {
    g.innings = innings;
    g.bat = innings === 1 ? 0 : 1;
    g.legalBalls = 0;
    g.runs = 0;
    g.wickets = 0;
    g.striker = 0;
    g.nonStriker = 1;
    g.nextBatter = 2;
  }

  /** Builds the next delivery. Synchronous so concurrent callers never interleave state. */
  function nextDraft() {
    if (!g) startGame(engine.getState(matchId).game);
    const batting = match.teams[g.bat];
    const bowling = match.teams[1 - g.bat];
    const over = Math.floor(g.legalBalls / 6);
    const bowlers = bowling.players.slice(6); // 5 bowlers, 4 overs each
    const bowler = bowlers[over % bowlers.length];
    const batter = batting.players[g.striker];

    let legal = true;
    let runs = 0;
    let batRuns = 0;
    let extra = null;
    let wicket = false;
    let dismissal = null;

    const r = rng();
    if (r < 0.03) {
      extra = 'wd'; legal = false; runs = 1;
    } else if (r < 0.045) {
      extra = 'nb'; legal = false; batRuns = pick(rng, [[0, 40], [1, 25], [2, 5], [4, 20], [6, 10]]); runs = 1 + batRuns;
    } else if (r < 0.06) {
      extra = rng() < 0.5 ? 'b' : 'lb'; runs = pick(rng, [[1, 80], [2, 15], [4, 5]]);
    } else if (rng() < 0.07) {
      wicket = true; dismissal = pick(rng, DISMISSALS);
    } else {
      batRuns = pick(rng, BAT_RUNS); runs = batRuns;
    }

    const before = g.legalBalls;
    if (legal) g.legalBalls += 1;
    g.runs += runs;
    if (wicket) g.wickets += 1;
    const ballInOver = legal ? (before % 6) + 1 : before % 6;

    // strike rotation (odd completed runs), then end-of-over swap
    let swap = false;
    if (!wicket && extra !== 'wd') swap = extra === 'nb' ? batRuns % 2 === 1 : runs % 2 === 1;
    if (swap) [g.striker, g.nonStriker] = [g.nonStriker, g.striker];
    if (wicket) {
      g.striker = g.nextBatter;
      g.nextBatter += 1;
    }
    if (legal && ballInOver === 6) [g.striker, g.nonStriker] = [g.nonStriker, g.striker];

    const chaseDone = g.innings === 2 && g.runs >= g.target;
    const inningsEnd = g.wickets >= 10 || g.legalBalls >= 120 || chaseDone;
    const matchEnd = inningsEnd && g.innings === 2;

    const draft = {
      game: g.game, innings: g.innings, over, ballInOver, legal, runs, batRuns, extra, wicket, dismissal,
      batter, bowler, battingTeam: batting.name, bowlingTeam: bowling.name,
      target: g.innings === 2 ? g.target : null, inningsEnd, matchEnd,
    };

    if (inningsEnd) {
      if (matchEnd) {
        startGame(g.game + 1);
      } else {
        const t = g.runs + 1;
        setupInnings(2);
        g.target = t;
      }
    }
    return draft;
  }

  async function step() {
    return engine.ingest(matchId, nextDraft());
  }

  async function emit(n = 1) {
    let last = null;
    for (let i = 0; i < n; i++) last = await step();
    return last;
  }

  function schedule() {
    if (!running) return;
    timer = setTimeout(async () => {
      if (!paused) {
        try { await step(); } catch (e) { log.error?.('simulator step failed', e); }
      }
      schedule();
    }, intervalMs);
  }

  return {
    emit,
    start() {
      if (running) return;
      running = true;
      schedule();
    },
    stop() {
      running = false;
      clearTimeout(timer);
    },
    pause() { paused = true; },
    resume() { paused = false; },
    isPaused: () => paused,
    isRunning: () => running,
  };
}
