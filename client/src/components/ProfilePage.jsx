import { useEffect, useState } from 'react';
import { api, m, session } from '../api.js';

function initialsOf(name = '') {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return '?';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

export default function ProfilePage() {
  const auth = session.load();
  const [preds, setPreds] = useState(null);
  const [rankInfo, setRankInfo] = useState(null);
  const [loadErr, setLoadErr] = useState('');

  useEffect(() => {
    if (!auth) return;
    let active = true;
    Promise.all([
      api(m('/predictions/mine'), { token: auth.token }),
      api(m('/leaderboard')),
    ])
      .then(([predRes, lbRes]) => {
        if (!active) return;
        setPreds(predRes.predictions || []);
        const lb = lbRes.leaderboard || [];
        const idx = lb.findIndex((r) => r.userId === auth.user.id);
        setRankInfo(idx >= 0 ? { rank: idx + 1, points: lb[idx].points, exact: lb[idx].exact } : null);
      })
      .catch(() => {
        if (!active) return;
        setLoadErr('Could not load match stats right now.');
      });
    return () => { active = false; };
  }, [auth?.token, auth?.user?.id]);

  const signOut = () => {
    session.clear();
    window.location.assign('/');
  };

  const totalPreds = preds?.length ?? 0;
  const scoredPreds = preds?.filter((p) => p.scored) ?? [];
  const totalPoints = rankInfo ? rankInfo.points : scoredPreds.reduce((sum, p) => sum + (p.points || 0), 0);

  return (
    <div className="app profile-page">
      <a className="skip" href="#profile-main">Skip to profile</a>
      <header className="site-header auth-site-header">
        <div className="masthead auth-masthead">
          <a className="brand" href="/" aria-label="Krikbuzz Live home">
            <span className="brand-mark" aria-hidden="true" />
            <span className="brand-text">
              <strong>Krikbuzz</strong>
              <span className="brand-live">Live</span>
            </span>
          </a>
          <span className="auth-page-caption">Fan profile</span>
          <a className="account-link" href="/">Back to match</a>
        </div>
      </header>

      <main id="profile-main" className="profile-page-main">
        {!auth ? (
          <section className="profile-card">
            <span className="eyebrow">Account</span>
            <h1>You are not signed in</h1>
            <p className="muted">Log in or create a fan account to view your profile, prediction history, and leaderboard rank.</p>
            <div className="profile-actions">
              <a className="btn" href="/login">Log in</a>
              <a className="account-link profile-secondary-link" href="/signup">Create account</a>
            </div>
          </section>
        ) : (
          <section className="profile-card" aria-label="User profile">
            <div className="profile-hero">
              <div className="profile-avatar" aria-hidden="true">
                {initialsOf(auth.user.name)}
              </div>
              <div className="profile-identity">
                <div className="profile-name-row">
                  <h1>{auth.user.name}</h1>
                  <span className="feature-tag">{auth.user.role || 'fan'}</span>
                </div>
                <p className="profile-email mono">{auth.user.email}</p>
              </div>
            </div>

            <div className="profile-stats" aria-label="Prediction stats">
              <div className="profile-stat">
                <span className="eyebrow">Predictions</span>
                <strong>{preds === null ? '—' : totalPreds}</strong>
              </div>
              <div className="profile-stat">
                <span className="eyebrow">Points</span>
                <strong>{preds === null ? '—' : totalPoints}</strong>
              </div>
              <div className="profile-stat">
                <span className="eyebrow">Leaderboard</span>
                <strong>{rankInfo ? `#${rankInfo.rank}` : '—'}</strong>
              </div>
            </div>
            {loadErr && <p className="muted small profile-note">{loadErr}</p>}

            {preds && preds.length > 0 && (
              <div className="profile-history">
                <h2>Recent predictions</h2>
                <ul className="prediction-history">
                  {preds.slice(0, 6).map((p) => (
                    <li key={p.id}>
                      <span>
                        <strong>Innings {p.innings} · Over {p.over + 1}</strong>
                        <span className="pred-meta"> · Picked {p.bucket}</span>
                      </span>
                      <span className="mono">
                        {p.scored ? `${p.points} pts` : 'Pending'}
                      </span>
                    </li>
                  ))}
                </ul>
              </div>
            )}

            <div className="profile-actions">
              <a className="account-link profile-secondary-link" href="/">Back to match</a>
              <button type="button" className="btn btn-danger" onClick={signOut}>
                Sign out
              </button>
            </div>
          </section>
        )}
      </main>
    </div>
  );
}
