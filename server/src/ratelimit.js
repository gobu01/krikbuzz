/** Sliding-window limiter, in memory (per instance; use Redis counters when scaling out). */
export function createLimiter({ max, windowMs }) {
  const hits = new Map(); // key -> timestamps[]
  const sweep = setInterval(() => {
    const cutoff = Date.now() - windowMs;
    for (const [k, v] of hits) {
      const kept = v.filter((t) => t > cutoff);
      if (kept.length) hits.set(k, kept);
      else hits.delete(k);
    }
  }, Math.max(windowMs, 5000));
  sweep.unref();

  return {
    /** Records an attempt. Returns { ok, retryAfterMs }. */
    hit(key, now = Date.now()) {
      const cutoff = now - windowMs;
      const list = (hits.get(key) || []).filter((t) => t > cutoff);
      if (list.length >= max) {
        hits.set(key, list);
        return { ok: false, retryAfterMs: list[0] + windowMs - now };
      }
      list.push(now);
      hits.set(key, list);
      return { ok: true, retryAfterMs: 0 };
    },
    reset(key) {
      hits.delete(key);
    },
    stop: () => clearInterval(sweep),
  };
}
