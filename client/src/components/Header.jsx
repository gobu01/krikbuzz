import { ConnectionBadge } from './Shared.jsx';
import Tabs from './Tabs.jsx';

export default function Header({ match, auth, onSignOut, tab, setTab, alertsEnabled, onToggleAlerts }) {
  const currentScore = match.scores[match.info?.current?.innings];
  const matchBalls = match.scorecardBalls.length || match.balls.length;

  return (
    <div className="nav-shell">
      <header className="site-header">
        <div className="masthead">
          <a
            className="brand"
            href="/"
            aria-label="Krikbuzz Live home"
            onClick={(e) => {
              if (window.location.pathname === '/') {
                e.preventDefault();
                setTab('feed');
              }
            }}
          >
            <span className="brand-mark" aria-hidden="true" />
            <span className="brand-text">
              <strong>Krikbuzz</strong>
              <span className="brand-live">Live</span>
            </span>
          </a>

          <div className="header-match" aria-label="Active match">
            <span className="eyebrow">Match centre</span>
            <strong>{match.info?.title || 'Loading match…'}</strong>
          </div>

          <div className="header-sync">
            <ConnectionBadge status={match.status} />
            <span className="sync-label">
              {matchBalls ? `Ball #${matchBalls}` : 'Ready'}
            </span>
            {typeof Notification !== 'undefined' && (
              <button
                type="button"
                className={alertsEnabled ? 'alert-toggle on' : 'alert-toggle'}
                onClick={onToggleAlerts}
                aria-pressed={alertsEnabled}
                aria-label={alertsEnabled ? 'Disable wicket alerts' : 'Enable wicket alerts'}
              >
                {alertsEnabled ? 'Alerts on' : 'Wicket alerts'}
              </button>
            )}
            {currentScore && (
              <strong className="header-score">
                {currentScore.runs}/{currentScore.wickets}{' '}
                <span>({currentScore.overs})</span>
              </strong>
            )}
          </div>

          <div className="header-account">
            {auth ? (
              <button
                className="account-button"
                type="button"
                onClick={onSignOut}
                aria-label={`Sign out ${auth.user.name}`}
              >
                <span className="account-name">{auth.user.name}</span>
                <span className="account-sep" aria-hidden="true">·</span>
                <span>Sign out</span>
              </button>
            ) : (
              <div className="account-actions">
                <a className="account-link" href="/login">Log in</a>
                <a className="account-button" href="/signup">Sign up</a>
              </div>
            )}
          </div>
        </div>

        <div className="mobile-strip">
          <span className="mobile-title">{match.info?.title || 'Krikbuzz match centre'}</span>
          <span className="mono mobile-score">
            {currentScore ? `${currentScore.runs}/${currentScore.wickets} · ${currentScore.overs} OV` : 'Awaiting data'}
          </span>
        </div>
      </header>

      <Tabs
        tab={tab}
        setTab={setTab}
        counts={{
          feed: match.balls.length || null,
          chat: match.chat.length || null,
        }}
      />
    </div>
  );
}
