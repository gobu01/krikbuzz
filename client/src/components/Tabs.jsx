import { useRef } from 'react';

export const TABS = [
  { id: 'feed', label: 'Ball-by-Ball', shortLabel: 'Feed' },
  { id: 'scorecard', label: 'Scorecard', shortLabel: 'Scorecard' },
  { id: 'predict', label: 'Predictions', shortLabel: 'Predict' },
  { id: 'chat', label: 'Fan Chat', shortLabel: 'Chat' },
  { id: 'ask', label: 'Ask Match AI', shortLabel: 'Ask AI' },
];

export default function Tabs({ tab, setTab, counts = {} }) {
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
    <nav className="top-nav" aria-label="Match centre navigation">
      <div className="tabs" role="tablist" aria-label="Match centre sections">
        {TABS.map((t, i) => {
          const active = tab === t.id;
          const count = counts[t.id];
          return (
            <button
              key={t.id}
              id={`tab-${t.id}`}
              type="button"
              role="tab"
              ref={(el) => { refs.current[t.id] = el; }}
              aria-selected={active}
              aria-controls="panel-content"
              tabIndex={active ? 0 : -1}
              className={active ? 'tab on' : 'tab'}
              onClick={() => setTab(t.id)}
              onKeyDown={(e) => onKey(e, i)}
            >
              <span className="tab-label-full">{t.label}</span>
              <span className="tab-label-short">{t.shortLabel}</span>
              {typeof count === 'number' && count > 0 && (
                <span className="tab-count" aria-label={`${count} items`}>{count}</span>
              )}
            </button>
          );
        })}
      </div>
    </nav>
  );
}
