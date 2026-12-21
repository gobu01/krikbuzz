// Aggregate statistics from stored balls (one game). Everything "Ask the match" says
// about numbers comes from here, never from a model's memory.
import { snapshot, emptyTally, applyBall } from './scoring.js';

export function computeStats(balls) {
  const batters = new Map(); // name -> stats
  const bowlers = new Map();
  const innings = {};
  const tallies = {};
  const fall = [];
  const overRuns = {}; // `${innings}:${over}` -> runs
  const extras = { wd: 0, nb: 0, b: 0, lb: 0, total: 0 };
  let fours = 0;
  let sixes = 0;

  for (const b of balls) {
    tallies[b.innings] = applyBall(tallies[b.innings] || emptyTally(), b);
    innings[b.innings] = { team: b.battingTeam, bowlingTeam: b.bowlingTeam, ...snapshot(tallies[b.innings]) };
    if (b.target) innings[b.innings].target = b.target;

    const bat = batters.get(b.batter) || { name: b.batter, team: b.battingTeam, runs: 0, balls: 0, fours: 0, sixes: 0, out: false };
    bat.runs += b.batRuns || 0;
    if (b.extra !== 'wd') bat.balls += 1;
    if (b.batRuns === 4) { bat.fours += 1; fours += 1; }
    if (b.batRuns === 6) { bat.sixes += 1; sixes += 1; }
    if (b.wicket) {
      bat.out = true;
      bat.dismissal = b.dismissal;
    }
    batters.set(b.batter, bat);

    const bowl = bowlers.get(b.bowler) || { name: b.bowler, team: b.bowlingTeam, legalBalls: 0, runs: 0, wickets: 0, wides: 0, noBalls: 0 };
    if (b.legal) bowl.legalBalls += 1;
    if (b.extra !== 'b' && b.extra !== 'lb') bowl.runs += b.runs;
    if (b.wicket && b.dismissal !== 'run out') bowl.wickets += 1;
    if (b.extra === 'wd') bowl.wides += 1;
    if (b.extra === 'nb') bowl.noBalls += 1;
    bowlers.set(b.bowler, bowl);

    if (b.extra) {
      extras[b.extra] += b.extra === 'nb' ? 1 : b.runs;
      extras.total += b.extra === 'nb' ? 1 : b.runs;
    }
    if (b.wicket) {
      fall.push({
        innings: b.innings, wicket: tallies[b.innings].wickets, batter: b.batter, dismissal: b.dismissal,
        bowler: b.bowler, label: b.label, teamRuns: tallies[b.innings].runs,
      });
    }
    const key = `${b.innings}:${b.over}`;
    overRuns[key] = (overRuns[key] || 0) + b.runs;
  }

  const last = balls[balls.length - 1] || null;
  const batterList = [...batters.values()].sort((a, b) => b.runs - a.runs || a.balls - b.balls);
  const bowlerList = [...bowlers.values()].sort((a, b) => b.wickets - a.wickets || a.runs - b.runs);
  return { game: last?.game ?? null, ballCount: balls.length, innings, batters: batterList, bowlers: bowlerList, fall, overRuns, extras, fours, sixes, last, balls };
}

export function bowlerOvers(b) {
  return `${Math.floor(b.legalBalls / 6)}.${b.legalBalls % 6}`;
}

/** Compact, number-rich context handed to the LLM. Every number it may quote is in here. */
export function buildFacts(stats, match) {
  return {
    match: match.title,
    game: stats.game,
    innings: stats.innings,
    topBatters: stats.batters.slice(0, 6).map((b) => ({ name: b.name, team: b.team, runs: b.runs, balls: b.balls, fours: b.fours, sixes: b.sixes, out: b.out })),
    topBowlers: stats.bowlers.slice(0, 6).map((b) => ({ name: b.name, team: b.team, overs: bowlerOvers(b), runsConceded: b.runs, wickets: b.wickets })),
    fallOfWickets: stats.fall.slice(-10),
    totals: { fours: stats.fours, sixes: stats.sixes, extras: stats.extras },
    recentBalls: stats.balls.slice(-12).map((b) => ({ ball: b.label, innings: b.innings, bowler: b.bowler, batter: b.batter, runs: b.runs, extra: b.extra, wicket: b.wicket, dismissal: b.dismissal })),
  };
}
