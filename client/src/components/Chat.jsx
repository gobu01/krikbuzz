import { useEffect, useRef, useState } from 'react';
import { api, m } from '../api.js';
import { Empty, SignInPrompt, useInlineError } from './Shared.jsx';

export default function Chat({ match, auth }) {
  const [text, setText] = useState('');
  const [err, setErr] = useInlineError();
  const [busy, setBusy] = useState(false);
  const logRef = useRef(null);

  useEffect(() => {
    const el = logRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [match.chat.length]);

  const send = async (e) => {
    e.preventDefault();
    if (!text.trim()) return;
    setBusy(true);
    setErr('');
    try {
      await api(m('/chat'), { token: auth.token, body: { text } });
      setText('');
    } catch (e2) {
      if (e2.status === 422) {
        setErr(`Message blocked: ${e2.body?.reason || 'please keep it friendly'}.`);
      } else if (e2.status === 429) {
        setErr('Slow down: you can send 5 messages every 10 seconds.');
      } else {
        setErr(e2.message);
      }
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="chat-layout">
      <section className="chat chat-panel">
        <header className="section-header">
          <div>
            <h2>Live fan chat · {match.info?.title || 'Match'}</h2>
            <p>AI moderated · max 5 messages per 10 seconds</p>
          </div>
          <span className="feature-tag">Live</span>
        </header>

        <div className="log" ref={logRef} role="log" aria-live="polite" aria-label="Fan chat" tabIndex={0}>
          {match.chat.length === 0 ? (
            <Empty text="No messages yet. Say something about that last over!" />
          ) : (
            match.chat.map((c) => (
              <p key={c.id} className="msg">
                <strong>{c.name}</strong>
                <span>{c.text}</span>
              </p>
            ))
          )}
        </div>

        {auth ? (
          <form onSubmit={send} className="composer">
            <label htmlFor="chat-input" className="sr-only">Message</label>
            <input
              id="chat-input"
              value={text}
              onChange={(e) => setText(e.target.value)}
              maxLength={280}
              placeholder="Cheer, groan, or predict…"
              autoComplete="off"
            />
            <button className="btn" disabled={busy || !text.trim()}>Send</button>
          </form>
        ) : (
          <div className="composer-signin">
            <SignInPrompt why="Sign in to join the chat." />
          </div>
        )}
        {err && <p className="form-msg chat-err" role="alert">{err}</p>}
      </section>

      <aside className="guardrail-card">
        <h3>Chat guardrails</h3>
        <div className="guardrail-list">
          <p><strong>Rate limit</strong> Maximum 5 messages per 10 seconds.</p>
          <p><strong>AI moderation</strong> Inappropriate messages are reviewed server-side.</p>
          <p><strong>Live fan-out</strong> Accepted messages are shared with fans in this match.</p>
        </div>
      </aside>
    </div>
  );
}
