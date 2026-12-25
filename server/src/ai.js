import { bowlerOvers, buildFacts, computeStats } from './stats.js';

// Gemini client + ball commentary + innings summary. All calls are bounded by a timeout and fail soft:
// callers always get a usable result, so AI trouble never blocks the live feed.

export function createAI(config, { fetchImpl = fetch, log = console } = {}) {
  const enabled = Boolean(config.geminiKey);
  const commentaryGapMs = config.commentaryGapMs ?? 12_000;
  let cooldownUntil = 0;
  let lastCommentaryAt = 0;
  let consecutiveTimeouts = 0;

  /** Returns text, or null on any failure/timeout/cooldown. */
  async function generate({ system, prompt, json = false, maxTokens = 200 }) {
    if (!enabled) return null;
    if (Date.now() < cooldownUntil) return null;
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), config.aiTimeoutMs);
    try {
      const res = await fetchImpl(
        `https://generativelanguage.googleapis.com/v1beta/models/${config.geminiModel}:generateContent`,
        {
          method: 'POST',
          signal: ctrl.signal,
          headers: { 'content-type': 'application/json', 'x-goog-api-key': config.geminiKey },
          body: JSON.stringify({
            systemInstruction: { parts: [{ text: system }] },
            contents: [{ role: 'user', parts: [{ text: prompt }] }],
            generationConfig: {
              temperature: 0.2,
              maxOutputTokens: maxTokens,
              ...(json ? { responseMimeType: 'application/json' } : {}),
            },
          }),
        },
      );
      if (!res.ok) {
        if (res.status === 429) {
          const retryAfter = Number(res.headers?.get?.('retry-after'));
          const waitMs = Number.isFinite(retryAfter) && retryAfter > 0 ? retryAfter * 1000 : 60_000;
          cooldownUntil = Date.now() + waitMs;
          log.warn?.(`gemini 429 quota/rate limit: pausing AI calls for ${Math.round(waitMs / 1000)}s (using grounded fallback)`);
          return null;
        }
        let detail = '';
        try { detail = (await res.json())?.error?.message || ''; } catch { /* ignore */ }
        log.warn?.(`gemini http ${res.status}${detail ? `: ${detail.slice(0, 140)}` : ''}`);
        return null;
      }
      consecutiveTimeouts = 0;
      const data = await res.json();
      const parts = data?.candidates?.[0]?.content?.parts || [];
      const text = parts.filter((p) => !p.thought).map((p) => p.text || '').join('');
      return text.trim() || null;
    } catch (e) {
      if (e.name === 'AbortError') {
        consecutiveTimeouts += 1;
        if (consecutiveTimeouts >= 3) {
          cooldownUntil = Date.now() + 30_000;
          consecutiveTimeouts = 0;
          log.warn?.('gemini timed out 3 times in a row: pausing AI calls for 30s (using grounded fallback)');
          return null;
        }
      }
      log.warn?.(`gemini failed: ${e.name}`);
      return null;
    } finally {
      clearTimeout(timer);
    }
  }

  function shouldCallAIForCommentary(ball) {
    if (!enabled || Date.now() < cooldownUntil) return false;
    const elapsed = Date.now() - lastCommentaryAt;
    const isKeyEvent = Boolean(ball.wicket || ball.batRuns === 4 || ball.batRuns === 6);
    if (elapsed < (isKeyEvent ? Math.min(commentaryGapMs, 6000) : commentaryGapMs)) return false;
    lastCommentaryAt = Date.now();
    return true;
  }

  return {
    enabled,
    generate,
    commentary: (ball) => commentaryFor(ball, generate, shouldCallAIForCommentary(ball)),
    inningsSummary: (balls, match, game, innings) => inningsSummaryFor(balls, match, game, innings, generate, enabled),
  };
}

const DISMISSAL = {
  bowled: 'bowled',
  caught: 'caught',
  lbw: 'out lbw',
  stumped: 'stumped',
  'run out': 'run out',
};

/** Deterministic commentary built only from the ball record. Always available. */
export function templateCommentary(b) {
  if (b.wicket) {
    const how = DISMISSAL[b.dismissal] || 'out';
    return b.dismissal === 'run out'
      ? `Run out! ${b.batter} is gone, and the score is ${b.score.runs}/${b.score.wickets}.`
      : `Wicket! ${b.bowler} gets ${b.batter}, ${how}. ${b.score.runs}/${b.score.wickets}.`;
  }
  if (b.extra === 'wd') return `Wide from ${b.bowler}, ${b.runs} to the total.`;
  if (b.extra === 'nb') return `No-ball from ${b.bowler}! ${b.runs} runs come off it.`;
  if (b.extra === 'b') return `${b.runs} bye${b.runs > 1 ? 's' : ''} as the ball beats everyone.`;
  if (b.extra === 'lb') return `${b.runs} leg-bye${b.runs > 1 ? 's' : ''} taken off the pads.`;
  if (b.batRuns === 6) return `SIX! ${b.batter} sends ${b.bowler} high over the boundary.`;
  if (b.batRuns === 4) return `FOUR! ${b.batter} finds the gap off ${b.bowler}.`;
  if (b.batRuns === 0) return `Dot ball. ${b.bowler} keeps ${b.batter} quiet.`;
  return `${b.batter} takes ${b.batRuns} off ${b.bowler}.`;
}

const COMMENTARY_SYSTEM = `You are a cricket commentator. Write ONE short sentence (max 18 words) describing the delivery in the JSON.
Use ONLY information present in the JSON. Do not add players, teams, numbers, history or opinions about form. No emojis, no hashtags.`;

/** Input handed to the model: this ball only, nothing else. */
function commentaryInput(b) {
  return {
    over: b.label,
    bowler: b.bowler,
    batter: b.batter,
    runsOnThisBall: b.runs,
    runsOffTheBat: b.batRuns,
    extra: b.extra,
    wicket: b.wicket,
    dismissal: b.dismissal,
    teamScoreAfter: `${b.score.runs}/${b.score.wickets}`,
  };
}

async function commentaryFor(ball, generate, enabled) {
  const fallback = { text: templateCommentary(ball), source: 'template' };
  if (!enabled) return fallback;
  const input = commentaryInput(ball);
  const text = await generate({ system: COMMENTARY_SYSTEM, prompt: JSON.stringify(input), maxTokens: 120 });
  if (!text) return fallback;
  const line = text.split('\n')[0].trim();
  // Guardrail: numbers in the line must exist in the input; no extra lines.
  const allowed = new Set(JSON.stringify(input).match(/\d+(?:\.\d+)?/g) || []);
  const numbers = line.match(/\d+(?:\.\d+)?/g) || [];
  if (line.length > 160 || numbers.some((n) => !allowed.has(n))) return fallback;
  return { text: line, source: 'ai' };
}

export function templateInningsSummary(balls, match, game, innings) {
  const stats = computeStats(balls);
  const inn = stats.innings[innings];
  if (!inn) return null;
  const topBat = stats.batters[0];
  const topBowl = stats.bowlers[0];
  const highlights = [
    `${inn.team} finished at ${inn.runs}/${inn.wickets} in ${inn.overs} overs (RR ${inn.runRate.toFixed(2)}) with ${stats.fours} fours and ${stats.sixes} sixes.`,
    topBat
      ? `${topBat.name} led the batting with ${topBat.runs} runs off ${topBat.balls} balls (${topBat.fours} fours, ${topBat.sixes} sixes).`
      : `No batting standouts recorded in innings ${innings}.`,
    topBowl
      ? `${topBowl.name} led the bowling with ${topBowl.wickets} wicket${topBowl.wickets === 1 ? '' : 's'} for ${topBowl.runs} runs in ${bowlerOvers(topBowl)} overs.`
      : `No bowling figures recorded in innings ${innings}.`,
  ];
  const summary = innings === 2 && inn.target
    ? inn.runs >= inn.target
      ? `${inn.team} chased down the target of ${inn.target} to finish on ${inn.runs}/${inn.wickets} in ${inn.overs} overs.`
      : `${inn.team} finished on ${inn.runs}/${inn.wickets} in ${inn.overs} overs chasing ${inn.target}.`
    : `${inn.team} posted ${inn.runs}/${inn.wickets} in ${inn.overs} overs against ${inn.bowlingTeam}.`;
  return { game, innings, team: inn.team, score: `${inn.runs}/${inn.wickets}`, overs: inn.overs, summary, highlights, source: 'template', ts: Date.now() };
}

const SUMMARY_SYSTEM = `You are a cricket analyst summarizing a completed innings.
Return JSON ONLY with shape: {"summary":"one short sentence","highlights":["h1","h2","h3"]}.
Use ONLY numbers and names present in FACTS. Exactly 3 concise highlights. No emojis.`;

async function inningsSummaryFor(balls, match, game, innings, generate, enabled) {
  const fallback = templateInningsSummary(balls, match, game, innings);
  if (!fallback || !enabled) return fallback;
  const stats = computeStats(balls);
  const factsText = JSON.stringify(buildFacts(stats, match));
  const raw = await generate({ system: SUMMARY_SYSTEM, prompt: `FACTS:\n${factsText}`, json: true, maxTokens: 512 });
  if (!raw) return fallback;
  try {
    const cleaned = raw.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '').trim();
    const parsed = JSON.parse(cleaned);
    const summary = typeof parsed.summary === 'string' ? parsed.summary.trim() : '';
    const highlights = Array.isArray(parsed.highlights)
      ? parsed.highlights.map((h) => String(h).trim()).filter(Boolean)
      : [];
    if (!summary || highlights.length !== 3) return fallback;
    const allowed = new Set(factsText.match(/\d+(?:\.\d+)?/g) || []);
    const allNums = [summary, ...highlights].join(' ').match(/\d+(?:\.\d+)?/g) || [];
    if (allNums.some((n) => !allowed.has(n))) return fallback;
    return { ...fallback, summary, highlights, source: 'ai' };
  } catch {
    return fallback;
  }
}
