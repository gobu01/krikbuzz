import { useEffect, useState } from 'react';
import { session } from './api.js';
import { useMatch } from './useMatch.js';
import Header from './components/Header.jsx';
import Scoreboard from './components/Scoreboard.jsx';
import Feed from './components/Feed.jsx';
import Scorecard from './components/Scorecard.jsx';
import Predictions from './components/Predictions.jsx';
import Chat from './components/Chat.jsx';
import Ask from './components/Ask.jsx';
import AuthPage from './components/AuthPage.jsx';
import { ErrorBox, Skeleton } from './components/Shared.jsx';

export default function App() {
  const path = window.location.pathname.replace(/\/+$/, '') || '/';
  if (path === '/login') return <AuthPage mode="login" />;
  if (path === '/signup') return <AuthPage mode="signup" />;
  return <MatchApp />;
}

function MatchApp() {
  const match = useMatch();
  const [auth, setAuth] = useState(() => session.load());
  const [tab, setTab] = useState('feed');
  const [alertsEnabled, setAlertsEnabled] = useState(() => {
    try { return localStorage.getItem('kb_wicket_alerts') === '1'; } catch { return false; }
  });

  const signOut = () => {
    session.clear();
    setAuth(null);
  };

  const toggleAlerts = async () => {
    if (alertsEnabled) {
      setAlertsEnabled(false);
      try { localStorage.setItem('kb_wicket_alerts', '0'); } catch { /* ignore */ }
      return;
    }
    if (typeof Notification !== 'undefined' && Notification.permission === 'default') {
      const perm = await Notification.requestPermission();
      if (perm !== 'granted') return;
    }
    setAlertsEnabled(true);
    try { localStorage.setItem('kb_wicket_alerts', '1'); } catch { /* ignore */ }
  };

  useEffect(() => {
    if (!match.wicketToast) return;
    if (alertsEnabled && typeof Notification !== 'undefined' && Notification.permission === 'granted') {
      try {
        new Notification(match.wicketToast.title, { body: match.wicketToast.body, tag: `wicket-${match.wicketToast.seq}` });
      } catch { /* ignore */ }
    }
    const timer = setTimeout(() => match.dismissWicketToast(), 5000);
    return () => clearTimeout(timer);
  }, [match.wicketToast, alertsEnabled]);

  return (
    <div className="app">
      <a className="skip" href="#main">Skip to content</a>

      <Header
        match={match}
        auth={auth}
        onSignOut={signOut}
        tab={tab}
        setTab={setTab}
        alertsEnabled={alertsEnabled}
        onToggleAlerts={toggleAlerts}
      />

      {match.wicketToast && (
        <div className="wicket-toast" role="alert" aria-live="assertive">
          <div>
            <strong>{match.wicketToast.title}</strong>
            <span>{match.wicketToast.body}</span>
          </div>
          <button type="button" onClick={match.dismissWicketToast} aria-label="Dismiss wicket alert">×</button>
        </div>
      )}

      <main id="main">
        {match.loading ? (
          <Skeleton />
        ) : match.error ? (
          <ErrorBox message={match.error} onRetry={match.retry} />
        ) : (
          <>
            <Scoreboard info={match.info} scores={match.scores} balls={match.balls} />
            <section
              id="panel-content"
              role="tabpanel"
              aria-labelledby={`tab-${tab}`}
              tabIndex={0}
              className="panel"
            >
              {tab === 'feed' && <Feed balls={match.balls} />}
              {tab === 'scorecard' && (
                <Scorecard
                  balls={match.scorecardBalls}
                  info={match.info}
                  scores={match.scores}
                  summaries={match.summaries}
                  offline={match.offline}
                />
              )}
              {tab === 'predict' && <Predictions match={match} auth={auth} />}
              {tab === 'chat' && <Chat match={match} auth={auth} />}
              {tab === 'ask' && <Ask />}
            </section>
          </>
        )}
      </main>
    </div>
  );
}
