import { useEffect, useRef, useState } from 'react';
import { api, m, session } from './api.js';
import { useMatch } from './useMatch.js';

const TABS = [
  { id: 'feed', label: 'Feed' },
  { id: 'predict', label: 'Predict' },
  { id: 'board', label: 'Leaders' },
  { id: 'chat', label: 'Chat' },
  { id: 'ask', label: 'Ask' },
];
const BUCKETS = ['0-5', '6-10', '11+'];

export default function App() {
  const match = useMatch();
  const [auth, setAuth] = useState(() => session.load());
  const [tab, setTab] = useState('feed');

  const signOut = () => { session.clear(); setAuth(null); };
  const onAuth = (a) => { session.save(a); setAuth(a); };

  return (
    <div className="app">
      <a className="skip" href="#main">Skip to content</a>
      <header className="top">
        <h1>Krikbuzz <span>Live</span></h1>
        <div className="top-right">
          <ConnectionBadge status={match.status} />
          {auth ? (
            <button className="link" onClick={signOut} aria-label={`Sign out ${auth.user.name}`}>{auth.user.name} · Sign out</button>
          ) : null}
        </div>
      </header>

      <main id="main">
        {match.loading ? <Skeleton /> : match.error ? (
          <ErrorBox message={match.error} onRetry={match.retry} />
        ) : (
          <>
            <Scoreboard info={match.info} scores={match.scores} balls={match.balls} />
            <Tabs tab={tab} setTab={setTab} />
            <section id={`panel-${tab}`} role="tabpanel" aria-labelledby={`tab-${tab}`} tabIndex={0} className="panel">
              {tab === 'feed' && <Feed balls={match.balls} />}
              {tab === 'predict' && <Predict match={match} auth={auth} onAuth={onAuth} />}
              {tab === 'board' && <Leaderboard rows={match.leaderboard} me={auth?.user.id} />}
              {tab === 'chat' && <Chat match={match} auth={auth} onAuth={onAuth} />}
              {tab === 'ask' && <Ask />}
            </section>
          </>
        )}
      </main>
    </div>
  );
}

function ConnectionBadge({ status }) {
  const text = status === 'live' ? 'Live' : status === 'reconnecting' ? 'Reconnecting…' : 'Connecting…';
  return (
    <span className={`badge ${status}`} role="status" aria-live="polite">
      <span className="dot" aria-hidden="true" /> {text}
    </span>
  );
}

function Skeleton() {
  return (
    <div aria-busy="true" aria-label="Loading match">
      <div className="card skel" style={{ height: 150 }} />
      <div className="card skel" style={{ height: 44, marginTop: 12 }} />
      <div className="card skel" style={{ height: 220, marginTop: 12 }} />
    </div>
  );
}

function ErrorBox({ message, onRetry }) {
  return (
    <div className="card error" role="alert">
      <p><strong>Couldn't load the match.</strong></p>
      <p>{message}</p>
      <button className="btn" onClick={onRetry}>Try again</button>
    </div>
  );
}

function Scoreboard({ info, scores, balls }) {
  const cur = info?.current;
  if (!cur) {
    return (
      <div className="card score">
        <p className="muted">Waiting for the first ball…</p>
      </div>
    );
  }
  const s = scores[cur.innings];
  const last6 = balls.filter((b) => b.innings === cur.innings).slice(-6);
  const first = scores[1];
  const need = cur.innings === 2 && info.target ? Math.max(0, info.target - (s?.runs ?? 0)) : null;
  const ballsLeft = cur.innings === 2 && s ? Math.max(0, 120 - s.legalBalls) : null;
  const spoken = s ? `${cur.battingTeam} ${s.runs} for ${s.wickets}, ${s.overs} overs, run rate ${s.runRate.toFixed(2)}` : '';
  return (
    <div className="card score">
      <div className="score-head">
        <span>{info.title}</span>
        <span className="pill">Innings {cur.innings}</span>
      </div>
      <p className="team">{cur.battingTeam}</p>
      <p className="big" aria-label={spoken}>
        {s ? s.runs : 0}<span className="slash">/</span>{s ? s.wickets : 0}
        <span className="overs"> ({s ? s.overs : '0.0'} ov)</span>
      </p>
      <p className="muted">Run rate {s ? s.runRate.toFixed(2) : '0.00'}
        {cur.innings === 2 && first ? ` · First innings ${first.runs}/${first.wickets}` : ''}
      </p>
      {need !== null && <p className="chase">Need {need} from {ballsLeft} balls (target {info.target})</p>}
      <p className="muted small">{cur.bowler} to {cur.batter}</p>
      <ol className="last6" aria-label="Last six deliveries">
        {last6.map((b) => <li key={b.seq}><BallChip ball={b} /></li>)}
      </ol>
      <span className="sr-only" role="status" aria-live="polite">
        {balls.length && balls[balls.length - 1].wicket ? `Wicket! ${spoken}` : ''}
      </span>
    </div>
  );
}

function ballText(b) {
  if (b.wicket) return 'W';
  if (b.extra === 'wd') return 'Wd';
  if (b.extra === 'nb') return `Nb${b.batRuns ? b.runs : ''}`;
  if (b.extra === 'b' || b.extra === 'lb') return `${b.runs}${b.extra}`;
  return String(b.runs);
}
function ballKind(b) {
  if (b.wicket) return 'w';
  if (b.extra) return 'x';
  if (b.batRuns === 6) return 's6';
  if (b.batRuns === 4) return 's4';
  return b.runs === 0 ? 'dot' : 'run';
}
function BallChip({ ball }) {
  return <span className={`chip ${ballKind(ball)}`} aria-label={describe(ball)}>{ballText(ball)}</span>;
}
function describe(b) {
  if (b.wicket) return `wicket, ${b.dismissal}`;
  if (b.extra) return `${b.runs} runs, ${{ wd: 'wide', nb: 'no ball', b: 'bye', lb: 'leg bye' }[b.extra]}`;
  return `${b.runs} runs`;
}

function Tabs({ tab, setTab }) {
  const refs = useRef({});
  const onKey = (e, i) => {
    let n = null;
    if (e.key === 'ArrowRight') n = (i + 1) % TABS.length;
    if (e.key === 'ArrowLeft') n = (i + TABS.length - 1) % TABS.length;
    if (e.key === 'Home') n = 0;
    if (e.key === 'End') n = TABS.length - 1;
    if (n === null) return;
    e.preventDefault();
    setTab(TABS[n].id);
    refs.current[TABS[n].id]?.focus();
  };
  return (
    <div className="tabs" role="tablist" aria-label="Match centre sections">
      {TABS.map((t, i) => (
        <button
          key={t.id} id={`tab-${t.id}`} role="tab" ref={(el) => { refs.current[t.id] = el; }}
          aria-selected={tab === t.id} aria-controls={`panel-${t.id}`} tabIndex={tab === t.id ? 0 : -1}
          className={tab === t.id ? 'tab on' : 'tab'} onClick={() => setTab(t.id)} onKeyDown={(e) => onKey(e, i)}
        >{t.label}</button>
      ))}
    </div>
  );
}

function Feed({ balls }) {
  if (!balls.length) return <Empty text="No balls bowled yet. The first delivery will appear here." />;
  return (
    <ol className="feed" aria-label="Ball by ball">
      {[...balls].reverse().map((b) => (
        <li key={b.seq} className={`row ${ballKind(b)}`}>
          <span className="lbl">{b.label}</span>
          <BallChip ball={b} />
          <span className="txt">
            {b.commentary || <span className="muted">{b.bowler} to {b.batter}…</span>}
            <span className="muted small"> · {b.score.runs}/{b.score.wickets}</span>
          </span>
        </li>
      ))}
    </ol>
  );
}

function Empty({ text }) {
  return <p className="empty">{text}</p>;
}

function useInlineError() {
  const [msg, setMsg] = useState('');
  return [msg, setMsg];
}

function Predict({ match, auth, onAuth }) {
  const pred = match.info?.prediction;
  const [choice, setChoice] = useState('');
  const [err, setErr] = useInlineError();
  const [ok, setOk] = useState('');
  const [busy, setBusy] = useState(false);
  const [mine, setMine] = useState([]);
  const over = pred?.nextOver ?? 0;

  useEffect(() => {
    if (!auth) return;
    api(m('/predictions/mine'), { token: auth.token }).then((r) => setMine(r.predictions)).catch(() => {});
  }, [auth, match.overResult, ok]);

  useEffect(() => { setChoice(''); setOk(''); setErr(''); }, [over, pred?.innings]);

  if (!auth) return <AuthPanel why="Sign in to predict each over and climb the leaderboard." onAuth={onAuth} />;

  const submit = async (e) => {
    e.preventDefault();
    if (!choice) { setErr('Pick a runs range first.'); return; }
    setBusy(true); setErr(''); setOk('');
    try {
      await api(m('/predictions'), { token: auth.token, body: { innings: pred.innings, over, bucket: choice } });
      setOk(`Locked in ${choice} runs for over ${over + 1}.`);
    } catch (e2) {
      setErr(e2.status === 409 ? e2.message : e2.message);
    } finally { setBusy(false); }
  };

  return (
    <div>
      <form onSubmit={submit}>
        <fieldset>
          <legend>How many runs in over {over + 1}{pred ? ` (innings ${pred.innings})` : ''}?</legend>
          <p className="muted small">10 points for the right range, 3 for the neighbouring range. Locks when the over starts.</p>
          <div className="buckets">
            {BUCKETS.map((b) => (
              <label key={b} className={choice === b ? 'bucket on' : 'bucket'}>
                <input type="radio" name="bucket" value={b} checked={choice === b} onChange={() => setChoice(b)} />
                <span>{b}</span>
              </label>
            ))}
          </div>
        </fieldset>
        <button className="btn" disabled={busy}>{busy ? 'Saving…' : 'Lock in prediction'}</button>
        <p className="form-msg" role="alert">{err}</p>
        <p className="form-ok" role="status">{ok}</p>
      </form>
      <h2 className="h2">Your recent predictions</h2>
      {mine.length === 0 ? <Empty text="No predictions yet. Make one for the next over." /> : (
        <ul className="plain">
          {mine.slice(0, 8).map((p) => (
            <li key={p.id}>Over {p.over + 1} · {p.bucket} · {p.scored ? <strong>{p.points} pts</strong> : <span className="muted">pending</span>}</li>
          ))}
        </ul>
      )}
    </div>
  );
}

function Leaderboard({ rows, me }) {
  if (!rows.length) return <Empty text="No scored predictions yet. Predict an over and check back when it ends." />;
  return (
    <table className="lb">
      <caption className="sr-only">Prediction leaderboard</caption>
      <thead><tr><th scope="col">#</th><th scope="col">Fan</th><th scope="col">Points</th><th scope="col">Exact</th></tr></thead>
      <tbody>
        {rows.map((r) => (
          <tr key={r.userId} className={r.userId === me ? 'me' : ''}>
            <td>{r.rank}</td><th scope="row">{r.name}{r.userId === me ? ' (you)' : ''}</th><td>{r.points}</td><td>{r.correct}/{r.predictions}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function Chat({ match, auth, onAuth }) {
  const [text, setText] = useState('');
  const [err, setErr] = useInlineError();
  const [busy, setBusy] = useState(false);
  const logRef = useRef(null);
  useEffect(() => { const el = logRef.current; if (el) el.scrollTop = el.scrollHeight; }, [match.chat.length]);

  const send = async (e) => {
    e.preventDefault();
    if (!text.trim()) return;
    setBusy(true); setErr('');
    try {
      await api(m('/chat'), { token: auth.token, body: { text } });
      setText('');
    } catch (e2) {
      if (e2.status === 422) setErr(`Message blocked: ${e2.body?.reason || 'please keep it friendly'}.`);
      else if (e2.status === 429) setErr('Slow down: you can send 5 messages every 10 seconds.');
      else setErr(e2.message);
    } finally { setBusy(false); }
  };

  return (
    <div className="chat">
      <div className="log" ref={logRef} role="log" aria-live="polite" aria-label="Fan chat" tabIndex={0}>
        {match.chat.length === 0 ? <Empty text="No messages yet. Say something about that last over!" /> : match.chat.map((c) => (
          <p key={c.id} className="msg"><strong>{c.name}</strong> {c.text}</p>
        ))}
      </div>
      {auth ? (
        <form onSubmit={send} className="composer">
          <label htmlFor="chat-input" className="sr-only">Message</label>
          <input id="chat-input" value={text} onChange={(e) => setText(e.target.value)} maxLength={280} placeholder="Cheer, groan, or predict…" autoComplete="off" />
          <button className="btn" disabled={busy || !text.trim()}>Send</button>
        </form>
      ) : <AuthPanel why="Sign in to join the chat." onAuth={onAuth} />}
      <p className="form-msg" role="alert">{err}</p>
    </div>
  );
}

const SUGGESTIONS = ['Who is the top scorer?', "What's the score?", 'Who has taken the most wickets?', 'How many sixes?', 'Who got out last?'];

function Ask() {
  const [q, setQ] = useState('');
  const [items, setItems] = useState([]);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useInlineError();

  const ask = async (question) => {
    if (!question.trim()) return;
    setBusy(true); setErr('');
    try {
      const r = await api(m('/ask'), { body: { question } });
      setItems((l) => [{ q: question, a: r.answer }, ...l]);
      setQ('');
    } catch (e) {
      setErr(e.status === 429 ? 'Too many questions, try again in a moment.' : e.message);
    } finally { setBusy(false); }
  };

  return (
    <div>
      <form onSubmit={(e) => { e.preventDefault(); ask(q); }} className="composer">
        <label htmlFor="ask-input" className="sr-only">Ask the match a question</label>
        <input id="ask-input" value={q} onChange={(e) => setQ(e.target.value)} maxLength={300} placeholder="Ask the match…" autoComplete="off" />
        <button className="btn" disabled={busy || !q.trim()}>{busy ? 'Asking…' : 'Ask'}</button>
      </form>
      <div className="chips" aria-label="Suggested questions">
        {SUGGESTIONS.map((s) => <button key={s} type="button" className="suggest" onClick={() => ask(s)} disabled={busy}>{s}</button>)}
      </div>
      <p className="form-msg" role="alert">{err}</p>
      <div aria-live="polite">
        {items.length === 0 ? <Empty text="Answers come only from this match's recorded data." /> : items.map((it, i) => (
          <div key={i} className="qa"><p className="q">{it.q}</p><p className="a">{it.a}</p></div>
        ))}
      </div>
    </div>
  );
}

function AuthPanel({ why, onAuth }) {
  const [mode, setMode] = useState('login');
  const [f, setF] = useState({ name: '', email: '', password: '' });
  const [err, setErr] = useInlineError();
  const [busy, setBusy] = useState(false);
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });

  const submit = async (e) => {
    e.preventDefault();
    setBusy(true); setErr('');
    try {
      const body = mode === 'signup' ? f : { email: f.email, password: f.password };
      const r = await api(`/api/auth/${mode}`, { body });
      onAuth({ token: r.token, user: r.user });
    } catch (e2) { setErr(e2.message); } finally { setBusy(false); }
  };

  return (
    <form onSubmit={submit} className="auth card">
      <p>{why}</p>
      {mode === 'signup' && (
        <label>Name<input value={f.name} onChange={set('name')} required maxLength={50} autoComplete="name" /></label>
      )}
      <label>Email<input type="email" value={f.email} onChange={set('email')} required autoComplete="email" /></label>
      <label>Password<input type="password" value={f.password} onChange={set('password')} required minLength={8} autoComplete={mode === 'signup' ? 'new-password' : 'current-password'} /></label>
      <button className="btn" disabled={busy}>{busy ? 'Please wait…' : mode === 'signup' ? 'Create account' : 'Log in'}</button>
      <p className="form-msg" role="alert">{err}</p>
      <button type="button" className="link" onClick={() => setMode(mode === 'login' ? 'signup' : 'login')}>
        {mode === 'login' ? 'New here? Create an account' : 'Have an account? Log in'}
      </button>
    </form>
  );
}
