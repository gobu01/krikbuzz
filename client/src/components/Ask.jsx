import { useRef, useState } from 'react';
import { api, m } from '../api.js';
import { Empty, useInlineError } from './Shared.jsx';

const SpeechRec = typeof window !== 'undefined'
  ? (window.SpeechRecognition || window.webkitSpeechRecognition)
  : null;

const SUGGESTIONS = [
  'Who is the top scorer?',
  'What is the current run rate?',
  'Who has the most wickets?',
  'How many sixes?',
  'Who got out last?',
];

export default function Ask() {
  const [q, setQ] = useState('');
  const [items, setItems] = useState([]);
  const [busy, setBusy] = useState(false);
  const [listening, setListening] = useState(false);
  const [err, setErr] = useInlineError();
  const nextId = useRef(1);
  const recRef = useRef(null);

  const ask = async (question) => {
    if (!question.trim()) return;
    setBusy(true);
    setErr('');
    try {
      const r = await api(m('/ask'), { body: { question } });
      const id = nextId.current++;
      setItems((l) => [{ id, q: question, a: r.answer }, ...l]);
      setQ('');
    } catch (e) {
      setErr(e.status === 429 ? 'Too many questions, try again in a moment.' : e.message);
    } finally {
      setBusy(false);
    }
  };

  const toggleVoice = () => {
    if (!SpeechRec) return;
    if (listening) {
      recRef.current?.stop();
      setListening(false);
      return;
    }
    const rec = new SpeechRec();
    rec.lang = 'en-IN';
    rec.interimResults = false;
    rec.maxAlternatives = 1;
    recRef.current = rec;
    setErr('');
    setListening(true);
    rec.onresult = (event) => {
      const transcript = event.results?.[0]?.[0]?.transcript || '';
      if (transcript.trim()) {
        setQ(transcript);
        ask(transcript);
      }
    };
    rec.onerror = () => {
      setErr('Could not capture voice input. Try typing your question.');
      setListening(false);
    };
    rec.onend = () => setListening(false);
    rec.start();
  };

  return (
    <div className="ask-layout">
      <section className="ask-console">
        <header className="page-heading">
          <div>
            <span className="eyebrow">Match data assistant</span>
            <h2>Ask the match</h2>
          </div>
          <span className="feature-tag violet-tag">Grounded AI</span>
        </header>

        <div className="ask-body">
          <p className="muted">
            Ask about this match. Answers use recorded ball-by-ball data and questions outside the match data are refused.
          </p>
          <form onSubmit={(e) => { e.preventDefault(); ask(q); }} className="composer">
            <label htmlFor="ask-input" className="sr-only">Ask the match a question</label>
            <input
              id="ask-input"
              value={q}
              onChange={(e) => setQ(e.target.value)}
              maxLength={300}
              placeholder="e.g. Who is the top scorer?"
              autoComplete="off"
            />
            {SpeechRec && (
              <button
                type="button"
                className={listening ? 'btn-voice on' : 'btn-voice'}
                onClick={toggleVoice}
                aria-label={listening ? 'Stop voice input' : 'Ask by voice'}
                aria-pressed={listening}
                disabled={busy}
              >
                {listening ? 'Stop' : 'Voice'}
              </button>
            )}
            <button className="btn" disabled={busy || !q.trim()}>
              {busy ? 'Asking…' : 'Ask'}
            </button>
          </form>

          <div className="chips" aria-label="Suggested questions">
            {SUGGESTIONS.map((s) => (
              <button
                key={s}
                type="button"
                className="suggest"
                onClick={() => ask(s)}
                disabled={busy}
              >
                {s}
              </button>
            ))}
          </div>

          {err && <p className="form-msg" role="alert">{err}</p>}

          <div className="qa-history" aria-live="polite">
            {items.length === 0 ? (
              <Empty text="Answers come only from this match's recorded data." />
            ) : (
              items.map((it) => (
                <div key={it.id} className="qa">
                  <p className="q">{it.q}</p>
                  <p className="a">{it.a}</p>
                </div>
              ))
            )}
          </div>
        </div>
      </section>

      <aside className="guardrail-card">
        <h3>Data guardrails</h3>
        <div className="guardrail-list">
          <p><strong>Grounded answers</strong> use numbers and names from the match's recorded deliveries.</p>
          <p><strong>Explicit refusals</strong> for future outcomes or facts outside match data.</p>
        </div>
      </aside>
    </div>
  );
}
