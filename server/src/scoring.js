// Pure cricket + prediction scoring logic. No I/O, fully unit-tested.

export const BUCKETS = ['0-5', '6-10', '11+'];
export const BALLS_PER_OVER = 6;
export const OVERS_PER_INNINGS = 20;

export function bucketFor(runs) {
  if (runs <= 5) return '0-5';
  if (runs <= 10) return '6-10';
  return '11+';
}

export function isBucket(b) {
  return BUCKETS.includes(b);
}

/** 10 for the right bucket, 3 for the adjacent one, else 0. */
export function predictionPoints(predicted, actual) {
  const d = Math.abs(BUCKETS.indexOf(predicted) - BUCKETS.indexOf(actual));
  if (d === 0) return 10;
  if (d === 1) return 3;
  return 0;
}

export function oversString(legalBalls) {
  return `${Math.floor(legalBalls / BALLS_PER_OVER)}.${legalBalls % BALLS_PER_OVER}`;
}

export function emptyTally() {
  return { runs: 0, wickets: 0, legalBalls: 0, extras: 0 };
}

/** Returns a NEW tally with the ball applied. Overs count legal deliveries only. */
export function applyBall(t, ball) {
  return {
    runs: t.runs + ball.runs,
    wickets: t.wickets + (ball.wicket ? 1 : 0),
    legalBalls: t.legalBalls + (ball.legal ? 1 : 0),
    extras: t.extras + (ball.extra ? (ball.extra === 'nb' ? 1 : ball.runs) : 0),
  };
}

export function snapshot(t) {
  return {
    runs: t.runs,
    wickets: t.wickets,
    legalBalls: t.legalBalls,
    overs: oversString(t.legalBalls),
    runRate: t.legalBalls ? Math.round((t.runs * 6 * 100) / t.legalBalls) / 100 : 0,
  };
}

/** Scoreboard per innings for the given balls (already filtered to one game). */
export function computeScoreboard(balls) {
  const byInnings = {};
  for (const b of balls) {
    const cur = byInnings[b.innings] || emptyTally();
    byInnings[b.innings] = applyBall(cur, b);
  }
  const out = {};
  for (const [inn, t] of Object.entries(byInnings)) out[inn] = snapshot(t);
  return out;
}

export function ballLabel(over, legalAfter, legal) {
  return `${over}.${legal ? legalAfter : legalAfter + 1}`;
}
