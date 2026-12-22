import test from 'node:test';
import assert from 'node:assert/strict';
import { applyBall, bucketFor, computeScoreboard, emptyTally, oversString, predictionPoints, snapshot } from '../src/scoring.js';
import { localCheck } from '../src/moderation.js';
import { isGrounded, ruleAnswer, answerQuestion, REFUSAL } from '../src/ask.js';
import { computeStats } from '../src/stats.js';
import { templateCommentary, templateInningsSummary } from '../src/ai.js';
import { createLimiter } from '../src/ratelimit.js';
import { DEMO } from '../src/matches.js';

const ball = (o = {}) => ({
  game: 1, innings: 1, over: 0, ballInOver: 1, legal: true, runs: 0, batRuns: 0, extra: null, wicket: false, dismissal: null,
  batter: 'Arjun Rao', bowler: 'Omkar Patil', battingTeam: 'Chennai Kings', bowlingTeam: 'Mumbai Mariners', label: '0.1', ...o,
});

test('buckets', () => {
  assert.equal(bucketFor(0), '0-5');
  assert.equal(bucketFor(5), '0-5');
  assert.equal(bucketFor(6), '6-10');
  assert.equal(bucketFor(10), '6-10');
  assert.equal(bucketFor(11), '11+');
  assert.equal(bucketFor(36), '11+');
});

test('prediction points: 10 exact, 3 adjacent, 0 otherwise', () => {
  assert.equal(predictionPoints('6-10', '6-10'), 10);
  assert.equal(predictionPoints('0-5', '6-10'), 3);
  assert.equal(predictionPoints('11+', '6-10'), 3);
  assert.equal(predictionPoints('0-5', '11+'), 0);
  assert.equal(predictionPoints('11+', '0-5'), 0);
});

test('overs count legal balls only', () => {
  let t = emptyTally();
  t = applyBall(t, ball({ legal: false, extra: 'wd', runs: 1 }));
  t = applyBall(t, ball({ legal: false, extra: 'nb', runs: 5, batRuns: 4 }));
  assert.equal(snapshot(t).overs, '0.0');
  for (let i = 0; i < 6; i++) t = applyBall(t, ball({ runs: 1, batRuns: 1 }));
  const s = snapshot(t);
  assert.equal(s.overs, '1.0');
  assert.equal(s.runs, 12);
  assert.equal(s.runRate, 12);
  assert.equal(oversString(13), '2.1');
});

test('wickets and run rate are correct to the ball', () => {
  const balls = [
    ball({ runs: 4, batRuns: 4 }),
    ball({ wicket: true, dismissal: 'bowled' }),
    ball({ runs: 2, batRuns: 2 }),
    ball({ innings: 2, runs: 6, batRuns: 6 }),
  ];
  const sb = computeScoreboard(balls);
  assert.deepEqual([sb[1].runs, sb[1].wickets, sb[1].overs], [6, 1, '0.3']);
  assert.equal(sb[1].runRate, 12);
  assert.deepEqual([sb[2].runs, sb[2].wickets, sb[2].overs], [6, 0, '0.1']);
});

test('moderation blocks abuse and threats, allows banter', () => {
  assert.equal(localCheck('you are a f u c k i n g idiot').blocked, true);
  assert.equal(localCheck('what a sh1t shot').blocked, true);
  assert.equal(localCheck('tu chutiya hai').blocked, true);
  assert.equal(localCheck('i will kill you').blocked, true);
  assert.equal(localCheck('kys').blocked, true);
  assert.equal(localCheck('What a six! Sensational hitting').blocked, false);
  assert.equal(localCheck('we will beat them easily, bowling is rubbish today').blocked, false);
  assert.equal(localCheck('He should be dropped, terrible captaincy').blocked, false);
});

test('ask: deterministic answers come from stored balls', () => {
  const balls = [
    ball({ runs: 6, batRuns: 6, label: '0.1' }),
    ball({ runs: 4, batRuns: 4, label: '0.2', batter: 'Karthik Iyer' }),
    ball({ runs: 1, batRuns: 1, label: '0.3', batter: 'Karthik Iyer', ballInOver: 3 }),
  ];
  const stats = computeStats(balls);
  assert.match(ruleAnswer('who is the top scorer?', stats, DEMO), /Arjun Rao.*6 runs/);
  assert.match(ruleAnswer("what's the score", stats, DEMO), /11\/0 after 0\.3 overs/);
  assert.match(ruleAnswer('how many sixes?', stats, DEMO), /1 sixes|1 six/);
  assert.match(ruleAnswer('how many runs has Karthik score', stats, DEMO), /5 off 2 balls/);
});

test('ask: refuses what the data cannot answer', () => {
  const stats = computeStats([ball({ runs: 1, batRuns: 1 })]);
  assert.match(ruleAnswer('How many runs did Virat Kohli score?', stats, DEMO), /can't find Virat Kohli/);
  assert.match(ruleAnswer('who will win this match?', stats, DEMO), /can't predict/);
  assert.equal(ruleAnswer('what is the capital of France', stats, DEMO), null);
});

test('ask: LLM answers are rejected unless every number and name is grounded', async () => {
  const facts = JSON.stringify({ topBatters: [{ name: 'Arjun Rao', runs: 41 }] });
  const names = ['Arjun Rao', 'Chennai Kings'];
  assert.equal(isGrounded('Arjun Rao has 41 runs.', facts, names), true);
  assert.equal(isGrounded('Arjun Rao has 42 runs.', facts, names), false); // invented number
  assert.equal(isGrounded('Arjun Rao has forty runs.', facts, names), false); // number in words
  assert.equal(isGrounded('Virat Kohli has 41 runs.', facts, names), false); // invented name

  const balls = [ball({ runs: 1, batRuns: 1 })];
  const liar = { enabled: true, generate: async () => 'Arjun Rao has hit 99 runs.' };
  const r = await answerQuestion({ question: 'tell me something interesting', balls, match: DEMO, ai: liar });
  assert.equal(r.answer, REFUSAL);
  const off = { enabled: false, generate: async () => null };
  assert.equal((await answerQuestion({ question: 'tell me something interesting', balls, match: DEMO, ai: off })).answer, REFUSAL);
});

test('template commentary only uses ball data', () => {
  const t = templateCommentary({ ...ball({ wicket: true, dismissal: 'bowled' }), score: { runs: 10, wickets: 1 } });
  assert.match(t, /Omkar Patil/);
  assert.match(t, /Arjun Rao/);
  assert.match(t, /10\/1/);
});

test('template innings summary returns 3 grounded highlights', () => {
  const balls = [
    ball({ runs: 6, batRuns: 6, label: '0.1' }),
    ball({ runs: 4, batRuns: 4, label: '0.2', batter: 'Karthik Iyer' }),
    ball({ runs: 0, batRuns: 0, label: '0.3', wicket: true, dismissal: 'bowled', batter: 'Karthik Iyer' }),
  ];
  const s = templateInningsSummary(balls, DEMO, 1, 1);
  assert.ok(s);
  assert.equal(s.highlights.length, 3);
  assert.match(s.summary, /Chennai Kings/);
  assert.equal(s.source, 'template');
});

test('limiter: 5 per 10s window', () => {
  const l = createLimiter({ max: 5, windowMs: 10_000 });
  for (let i = 0; i < 5; i++) assert.equal(l.hit('u', 1000 + i).ok, true);
  assert.equal(l.hit('u', 1100).ok, false);
  assert.equal(l.hit('u', 11_100).ok, true); // window has passed
  l.stop();
});
