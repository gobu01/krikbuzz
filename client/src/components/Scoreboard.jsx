import { BallChip } from './Shared.jsx';

export default function Scoreboard({ info, scores, balls }) {
  const cur = info?.current;
  if (!cur) {
    return (
      <section className="score-stage" aria-label="Live scoreboard">
        <div className="score-accent" aria-hidden="true" />
        <div className="score-main">
          <p className="muted">Waiting for the first ball…</p>
        </div>
      </section>
    );
  }

  const s = scores[cur.innings];
  const thisOver = balls
    .filter((b) => b.game === info.game && b.innings === cur.innings && b.over === cur.over)
    .slice(-6);
  const first = scores[1];
  const need = cur.innings === 2 && info.target ? Math.max(0, info.target - (s?.runs ?? 0)) : null;
  const ballsLeft = cur.innings === 2 && s ? Math.max(0, 120 - s.legalBalls) : null;
  const spoken = s
    ? `${cur.battingTeam} ${s.runs} for ${s.wickets}, ${s.overs} overs, run rate ${s.runRate.toFixed(2)}`
    : '';

  return (
    <section className="score-stage" aria-label="Live scoreboard">
      <div className="score-accent" aria-hidden="true" />
      <div className="score-main">
        <div className="score-context">
          <div className="score-kicker">
            <span className="live-tag">LIVE</span>
            <span>{cur.innings === 2 ? '2ND INNINGS' : '1ST INNINGS'}</span>
            {info.format && <span className="format-tag">{info.format}</span>}
          </div>
          <h1>{info.title}</h1>
          <p>{cur.battingTeam} batting · {cur.bowler} to {cur.batter}</p>
        </div>

        <div className="score-total" aria-label={spoken}>
          <strong>
            {s ? s.runs : 0}
            <span>/</span>
            {s ? s.wickets : 0}
          </strong>
          <span className="score-overs">
            {s ? s.overs : '0.0'} OV <i aria-hidden="true" /> CRR {s ? s.runRate.toFixed(2) : '0.00'}
          </span>
        </div>
      </div>

      <div className="score-details">
        <div className="score-metrics">
          <div className="score-metric">
            <span className="eyebrow">Batter</span>
            <strong>{cur.batter}</strong>
          </div>
          <div className="score-metric">
            <span className="eyebrow">Bowler</span>
            <strong>{cur.bowler}</strong>
          </div>
          <div className="score-metric">
            <span className="eyebrow">This over</span>
            <div className="last6">
              {thisOver.length
                ? thisOver.map((b) => <BallChip key={b.seq} ball={b} />)
                : <span className="muted small">Awaiting delivery</span>}
            </div>
          </div>
          {cur.innings === 2 && first && (
            <div className="score-metric">
              <span className="eyebrow">1st innings</span>
              <strong>{first.runs}/{first.wickets}</strong>
            </div>
          )}
        </div>

        {need !== null && (
          <div className="chase-strip">
            <strong>{need} runs needed</strong>
            <span>from {ballsLeft} balls · Target {info.target}</span>
          </div>
        )}
      </div>

      <span className="sr-only" role="status" aria-live="polite">
        {balls.length && balls[balls.length - 1].wicket ? `Wicket! ${spoken}` : ''}
      </span>
    </section>
  );
}
