import { useState } from 'react';
import { BallChip, ballKind, Empty } from './Shared.jsx';

export default function Feed({ balls }) {
  const [filter, setFilter] = useState('all');
  const wickets = balls.filter((b) => b.wicket).length;
  const boundaries = balls.filter((b) => b.batRuns === 4 || b.batRuns === 6).length;
  const visibleBalls = balls.filter((b) => (
    filter === 'all' ||
    (filter === 'wickets' && b.wicket) ||
    (filter === 'boundaries' && (b.batRuns === 4 || b.batRuns === 6))
  ));

  return (
    <div className="feed-view section-card">
      <header className="page-heading">
        <div>
          <span className="eyebrow">Live commentary</span>
          <h2>Ball-by-ball feed</h2>
        </div>
        <div className="heading-meta">
          <span className="feature-tag">AI commentary</span>
          <span className="mono">{balls.length} balls</span>
        </div>
      </header>

      <div className="feed-tools" role="group" aria-label="Filter ball-by-ball feed">
        {[
          { id: 'all', label: `All (${balls.length})` },
          { id: 'wickets', label: `Wickets (${wickets})` },
          { id: 'boundaries', label: `Boundaries (${boundaries})` },
        ].map((item) => (
          <button
            key={item.id}
            type="button"
            className={filter === item.id ? 'feed-filter on' : 'feed-filter'}
            aria-pressed={filter === item.id}
            onClick={() => setFilter(item.id)}
          >
            {item.label}
          </button>
        ))}
      </div>

      {visibleBalls.length === 0 ? (
        <Empty
          text={balls.length
            ? 'No deliveries match this filter yet.'
            : 'No balls bowled yet. The first delivery will appear here.'}
        />
      ) : (
        <ol className="feed" aria-label="Ball by ball">
          {[...visibleBalls].reverse().map((b) => (
            <li key={b.seq} className={`row ${ballKind(b)}`}>
              <span className="lbl">{b.label}</span>
              <BallChip ball={b} />
              <span className="txt">
                {b.commentary || (
                  <span className="muted">{b.bowler} to {b.batter}…</span>
                )}
                <span className="row-score"> · {b.score.runs}/{b.score.wickets}</span>
              </span>
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}
