import { useState } from 'react';

export function useInlineError() {
  return useState('');
}

export function ballText(b) {
  if (b.wicket) return 'W';
  if (b.extra === 'wd') return 'Wd';
  if (b.extra === 'nb') return `Nb${b.batRuns ? b.runs : ''}`;
  if (b.extra === 'b' || b.extra === 'lb') return `${b.runs}${b.extra}`;
  return String(b.runs);
}

export function ballKind(b) {
  if (b.wicket) return 'w';
  if (b.extra) return 'x';
  if (b.batRuns === 6) return 's6';
  if (b.batRuns === 4) return 's4';
  return b.runs === 0 ? 'dot' : 'run';
}

export function describeBall(b) {
  if (b.wicket) return `wicket, ${b.dismissal}`;
  if (b.extra) {
    const names = { wd: 'wide', nb: 'no ball', b: 'bye', lb: 'leg bye' };
    return `${b.runs} runs, ${names[b.extra] || b.extra}`;
  }
  return `${b.runs} runs`;
}

export function BallChip({ ball }) {
  return (
    <span className={`chip ${ballKind(ball)}`} aria-label={describeBall(ball)}>
      {ballText(ball)}
    </span>
  );
}

export function ConnectionBadge({ status }) {
  const text = status === 'live' ? 'Live' : status === 'reconnecting' ? 'Reconnecting' : 'Connecting';
  return (
    <span className={`badge ${status}`} role="status" aria-live="polite">
      <span className="dot" aria-hidden="true" />
      <span>{text}</span>
    </span>
  );
}

export function Empty({ text }) {
  return <p className="empty">{text}</p>;
}

export function Skeleton() {
  return (
    <div className="skel-wrap" aria-busy="true" aria-label="Loading match">
      <div className="skel" style={{ height: 180 }} />
      <div className="skel" style={{ height: 48 }} />
      <div className="skel" style={{ height: 240 }} />
    </div>
  );
}

export function ErrorBox({ message, onRetry }) {
  return (
    <div className="card error" role="alert">
      <p><strong>Couldn't load the match.</strong></p>
      <p className="muted">{message}</p>
      <button className="btn" type="button" onClick={onRetry}>Try again</button>
    </div>
  );
}

export function SignInPrompt({ why }) {
  return (
    <div className="sign-in-prompt">
      <span className="eyebrow">Fan account required</span>
      <p>{why}</p>
      <div className="sign-in-actions">
        <a className="btn" href="/login">Log in</a>
        <a className="prompt-signup" href="/signup">Create account</a>
      </div>
    </div>
  );
}
