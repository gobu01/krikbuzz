import { useEffect, useState } from 'react';
import { api, m } from '../api.js';
import { Empty, SignInPrompt, useInlineError } from './Shared.jsx';

const BUCKETS = ['0-5', '6-10', '11+'];

export default function Predictions({ match, auth }) {
  return (
    <div className="predictions-layout">
      <PredictCard match={match} auth={auth} />
      <Leaderboard rows={match.leaderboard} me={auth?.user.id} />
    </div>
  );
}

function PredictCard({ match, auth }) {
  const pred = match.info?.prediction;
  const [choice, setChoice] = useState('');
  const [err, setErr] = useInlineError();
  const [ok, setOk] = useState('');
  const [busy, setBusy] = useState(false);
  const [mine, setMine] = useState([]);
  const over = pred?.nextOver ?? 0;

  useEffect(() => {
    if (!auth) return;
    api(m('/predictions/mine'), { token: auth.token })
      .then((r) => setMine(r.predictions))
      .catch(() => {});
  }, [auth, match.overResult, ok]);

  useEffect(() => {
    setChoice('');
    setOk('');
    setErr('');
  }, [over, pred?.innings, setErr]);

  if (!auth) {
    return (
      <div className="prediction-card">
        <SignInPrompt why="Sign in to predict each over and climb the leaderboard." />
      </div>
    );
  }

  const submit = async (e) => {
    e.preventDefault();
    if (!choice) {
      setErr('Pick a runs range first.');
      return;
    }
    setBusy(true);
    setErr('');
    setOk('');
    try {
      await api(m('/predictions'), {
        token: auth.token,
        body: { innings: pred.innings, over, bucket: choice },
      });
      setOk(`Locked in ${choice} runs for over ${over + 1}.`);
    } catch (e2) {
      setErr(e2.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="prediction-card">
      <header className="page-heading">
        <div>
          <span className="eyebrow">Next over · locks when the over starts</span>
          <h2>Predict over {over + 1}</h2>
        </div>
        <span className="feature-tag">{pred ? `Innings ${pred.innings}` : 'Open'}</span>
      </header>

      <div className="prediction-body">
        <form onSubmit={submit}>
          <fieldset>
            <legend>
              How many runs in over {over + 1}{pred ? ` (innings ${pred.innings})` : ''}?
            </legend>
            <p className="muted small">
              10 points for the exact range, 3 for the neighbouring range. Locks when the over starts.
            </p>
            <div className="buckets">
              {BUCKETS.map((b) => (
                <label key={b} className={choice === b ? 'bucket on' : 'bucket'}>
                  <input
                    type="radio"
                    name="bucket"
                    value={b}
                    checked={choice === b}
                    onChange={() => setChoice(b)}
                  />
                  <span>{b === '0-5' ? '0–5 Runs' : b === '6-10' ? '6–10 Runs' : '11+ Runs'}</span>
                </label>
              ))}
            </div>
          </fieldset>
          <button className="btn" disabled={busy}>
            {busy ? 'Saving…' : 'Lock in prediction'}
          </button>
          <p className="form-msg" role="alert">{err}</p>
          <p className="form-ok" role="status">{ok}</p>
        </form>

        <h3 className="h2">Your recent predictions</h3>
        {mine.length === 0 ? (
          <Empty text="No predictions yet. Make one for the next over." />
        ) : (
          <ul className="plain prediction-history">
            {mine.slice(0, 8).map((p) => (
              <li key={p.id}>
                <span className="mono pred-meta">G{p.game} · I{p.innings}</span>
                <span>Over {p.over + 1} · {p.bucket}</span>
                {p.scored ? <strong>{p.points} pts</strong> : <span className="muted">pending</span>}
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}

function Leaderboard({ rows, me }) {
  return (
    <aside className="leaderboard-card">
      <header className="section-header">
        <h2>Live leaderboard</h2>
        <span className="feature-tag gold-tag">Top fans</span>
      </header>
      {rows.length ? (
        <div className="table-scroll">
          <table className="lb">
            <caption className="sr-only">Prediction leaderboard</caption>
            <thead>
              <tr>
                <th scope="col">#</th>
                <th scope="col">Fan</th>
                <th scope="col" className="num">Points</th>
                <th scope="col" className="num">Exact</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.userId} className={r.userId === me ? 'me' : ''}>
                  <td className="mono">{r.rank}</td>
                  <th scope="row">{r.name}{r.userId === me ? ' (you)' : ''}</th>
                  <td className="num">{r.points}</td>
                  <td className="num">{r.correct}/{r.predictions}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <Empty text="No scored predictions yet. Predict an over and check back when it ends." />
      )}
    </aside>
  );
}
