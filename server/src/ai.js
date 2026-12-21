// Gemini client + ball commentary. All calls are bounded by a timeout and fail soft:
// callers always get a usable result, so AI trouble never blocks the live feed.

export function createAI(config, { fetchImpl = fetch, log = console } = {}) {
  const enabled = Boolean(config.geminiKey);

  /** Returns text, or null on any failure/timeout. */
  async function generate({ system, prompt, json = false, maxTokens = 200 }) {
    if (!enabled) return null;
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
        log.warn?.(`gemini http ${res.status}`);
        return null;
      }
      const data = await res.json();
      const text = data?.candidates?.[0]?.content?.parts?.map((p) => p.text || '').join('') ?? '';
      return text.trim() || null;
    } catch (e) {
      log.warn?.(`gemini failed: ${e.name}`);
      return null;
    } finally {
      clearTimeout(timer);
    }
  }

  return {
    enabled,
    generate,
    commentary: (ball) => commentaryFor(ball, generate, enabled),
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
  const text = await generate({ system: COMMENTARY_SYSTEM, prompt: JSON.stringify(input), maxTokens: 60 });
  if (!text) return fallback;
  const line = text.split('\n')[0].trim();
  // Guardrail: numbers in the line must exist in the input; no extra lines.
  const allowed = new Set(JSON.stringify(input).match(/\d+(?:\.\d+)?/g) || []);
  const numbers = line.match(/\d+(?:\.\d+)?/g) || [];
  if (line.length > 160 || numbers.some((n) => !allowed.has(n))) return fallback;
  return { text: line, source: 'ai' };
}
