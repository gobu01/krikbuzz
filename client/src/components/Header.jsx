import { ConnectionBadge } from './Shared.jsx';
import Tabs from './Tabs.jsx';

export default function Header({ match, auth, tab, setTab, alertsEnabled, onToggleAlerts }) {
  const currentScore = match.scores[match.info?.current?.innings];
  const matchBalls = match.scorecardBalls.length || match.balls.length;
  const hasNotifications = typeof Notification !== 'undefined';

  return (
    <div className="nav-shell">
      <header className="site-header">
        <div className="masthead">
          {/* 1. Brand */}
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

          {/* 2. Active Match Summary */}
          <div className="header-match" aria-label="Active match">
            <div className="header-match-text">
              <span className="eyebrow">Match centre</span>
              <strong>{match.info?.title || 'Loading match…'}</strong>
            </div>
            {currentScore && (
              <div className="header-score-pill" aria-label={`Score ${currentScore.runs} for ${currentScore.wickets}`}>
                <strong>{currentScore.runs}/{currentScore.wickets}</strong>
                <span>{currentScore.overs} ov</span>
              </div>
            )}
          </div>

          {/* 3. Live Status & Utility Controls */}
          <div className="header-controls">
            <div className="header-status-group">
              <ConnectionBadge status={match.status} />
              <span className="sync-label">
                {matchBalls ? `Ball #${matchBalls}` : 'Ready'}
              </span>
            </div>

            {hasNotifications && (
              <button
                type="button"
                className={alertsEnabled ? 'alert-toggle on' : 'alert-toggle'}
                onClick={onToggleAlerts}
                aria-pressed={alertsEnabled}
                aria-label={alertsEnabled ? 'Disable wicket alerts' : 'Enable wicket alerts'}
              >
                <svg className="alert-icon" viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <path d="M18 8a6 6 0 0 0-12 0c0 7-3 9-3 9h18s-3-2-3-9" />
                  <path d="M13.73 21a2 2 0 0 1-3.46 0" />
                </svg>
                <span>{alertsEnabled ? 'Alerts on' : 'Alerts'}</span>
              </button>
            )}
          </div>

          {/* 4. Account / Profile */}
          <div className="header-account">
            {auth ? (
              <a
                className="profile-link"
                href="/profile"
                aria-label={`Open profile for ${auth.user.name}`}
              >
                <span className="profile-icon" aria-hidden="true">
                  <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                    <circle cx="12" cy="8" r="4" />
                    <path d="M4 20c0-4 3.6-7 8-7s8 3 8 7" />
                  </svg>
                </span>
                <span className="account-name">{auth.user.name}</span>
              </a>
            ) : (
              <div className="account-actions">
                <a className="account-link" href="/login">Log in</a>
                <a className="account-button" href="/signup">Sign up</a>
              </div>
            )}
          </div>
        </div>

        {/* Compact match summary bar shown only on mobile */}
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
