const MATCH = 'demo';
export const matchId = MATCH;

const store = {
  get: (k) => { try { return localStorage.getItem(k); } catch { return null; } },
  set: (k, v) => { try { localStorage.setItem(k, v); } catch { /* private mode */ } },
  del: (k) => { try { localStorage.removeItem(k); } catch { /* ignore */ } },
};
export const session = {
  load() { try { return JSON.parse(store.get('kb_session') || 'null'); } catch { return null; } },
  save(s) { store.set('kb_session', JSON.stringify(s)); },
  clear() { store.del('kb_session'); },
};

export class ApiError extends Error {
  constructor(status, message, body) { super(message); this.status = status; this.body = body; }
}

const API_BASE = (import.meta.env.VITE_API_URL || '').replace(/\/+$/, '');

export async function api(path, { method, body, token } = {}) {
  let res;
  try {
    res = await fetch(`${API_BASE}${path}`, {
      method: method || (body ? 'POST' : 'GET'),
      headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) },
      body: body ? JSON.stringify(body) : undefined,
    });
  } catch {
    throw new ApiError(0, 'Network problem. Check your connection and try again.');
  }
  let json = null;
  try { json = await res.json(); } catch { /* no body */ }
  if (!res.ok) throw new ApiError(res.status, json?.error || `Request failed (${res.status})`, json);
  return json;
}

export const m = (p) => `/api/matches/${MATCH}${p}`;
