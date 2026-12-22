import { useState } from 'react';
import { api, session } from '../api.js';
import { useInlineError } from './Shared.jsx';

export default function AuthPage({ mode }) {
  const isSignup = mode === 'signup';
  return (
    <div className="app auth-page">
      <a className="skip" href="#auth-main">Skip to sign in</a>
      <header className="site-header auth-site-header">
        <div className="masthead auth-masthead">
          <a className="brand" href="/" aria-label="Krikbuzz Live home">
            <span className="brand-mark" aria-hidden="true" />
            <span className="brand-text">
              <strong>Krikbuzz</strong>
              <span className="brand-live">Live</span>
            </span>
          </a>
          <span className="auth-page-caption">
            {isSignup ? 'Create your fan account' : 'Fan account access'}
          </span>
          <a className="account-link" href="/">Back to match</a>
        </div>
      </header>

      <main id="auth-main" className="auth-page-main">
        <section className="auth-page-form">
          <AuthForm mode={mode} />
        </section>
        <aside className="auth-page-info">
          <span className="feature-tag violet-tag">Krikbuzz Live</span>
          <h1>{isSignup ? 'Join the conversation.' : 'Your match, live.'}</h1>
          <p>Follow every delivery, make over-by-over predictions, and join the live fan chat.</p>
          <ul>
            <li>
              <strong>Live scorecards</strong>
              <span>Follow runs, wickets, and every over as it happens.</span>
            </li>
            <li>
              <strong>Fan predictions</strong>
              <span>Pick an over and earn points on the leaderboard.</span>
            </li>
            <li>
              <strong>Grounded match Q&amp;A</strong>
              <span>Get answers from recorded match data.</span>
            </li>
          </ul>
          <a href="/" className="back-match-link">
            Return to the match centre <span aria-hidden="true">→</span>
          </a>
        </aside>
      </main>
    </div>
  );
}

function AuthForm({ mode }) {
  const [f, setF] = useState({ name: '', email: '', password: '' });
  const [err, setErr] = useInlineError();
  const [busy, setBusy] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const isSignup = mode === 'signup';
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });

  const submit = async (e) => {
    e.preventDefault();
    setBusy(true);
    setErr('');
    try {
      const body = isSignup ? f : { email: f.email, password: f.password };
      const r = await api(`/api/auth/${mode}`, { body });
      session.save({ token: r.token, user: r.user });
      window.location.assign('/');
    } catch (e2) {
      setErr(e2.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <form onSubmit={submit} className="auth card">
      <header className="auth-heading">
        <span className="eyebrow">{isSignup ? 'Join the stadium' : 'Secure fan access'}</span>
        <h1>{isSignup ? 'Create fan account' : 'Log in to match'}</h1>
        <p>
          {isSignup
            ? 'Create an account to take part in the live match.'
            : 'Sign in to continue to the live match centre.'}
        </p>
      </header>

      {isSignup && (
        <label>
          Name
          <input value={f.name} onChange={set('name')} required maxLength={50} autoComplete="name" />
        </label>
      )}
      <label>
        Email
        <input type="email" value={f.email} onChange={set('email')} required autoComplete="email" />
      </label>

      <div className="auth-field">
        <label htmlFor="auth-password">Password</label>
        <div className="auth-password">
          <input
            id="auth-password"
            type={showPassword ? 'text' : 'password'}
            value={f.password}
            onChange={set('password')}
            required
            minLength={8}
            autoComplete={isSignup ? 'new-password' : 'current-password'}
          />
          <button
            type="button"
            className="password-toggle"
            aria-label={showPassword ? 'Hide password' : 'Show password'}
            aria-pressed={showPassword}
            onClick={() => setShowPassword((v) => !v)}
          >
            {showPassword ? 'Hide' : 'Show'}
          </button>
        </div>
      </div>

      <button className="btn" disabled={busy}>
        {busy ? 'Please wait…' : isSignup ? 'Create account' : 'Log in'}
      </button>
      <p className="form-msg" role="alert">{err}</p>
      <p className="auth-switch">
        {isSignup ? 'Already registered?' : 'New to Krikbuzz Live?'}
        <a href={isSignup ? '/login' : '/signup'}>{isSignup ? 'Log in' : 'Create account'}</a>
      </p>
    </form>
  );
}
