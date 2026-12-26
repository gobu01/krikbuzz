import { useEffect, useState } from 'react';
import { Empty } from './Shared.jsx';

function scorecardStats(balls) {
  const batting = new Map();
  const bowling = new Map();
  const fall = [];

  for (const ball of balls) {
    const batter = batting.get(ball.batter) || {
      name: ball.batter, runs: 0, balls: 0, fours: 0, sixes: 0, out: false, dismissal: 'not out',
    };
    batter.runs += ball.batRuns || 0;
    if (ball.extra !== 'wd') batter.balls += 1;
    if (ball.batRuns === 4) batter.fours += 1;
    if (ball.batRuns === 6) batter.sixes += 1;
    if (ball.wicket) {
      batter.out = true;
      batter.dismissal = ball.dismissal || 'out';
      fall.push({
        seq: ball.seq,
        score: `${ball.score.runs}/${ball.score.wickets}`,
        batter: ball.batter,
        dismissal: batter.dismissal,
        label: ball.label,
      });
    }
    batting.set(ball.batter, batter);

    const bowler = bowling.get(ball.bowler) || {
      name: ball.bowler, legalBalls: 0, runs: 0, wickets: 0,
    };
    if (ball.legal) bowler.legalBalls += 1;
    if (ball.extra !== 'b' && ball.extra !== 'lb') bowler.runs += ball.runs;
    if (ball.wicket && ball.dismissal !== 'run out') bowler.wickets += 1;
    bowling.set(ball.bowler, bowler);
  }

  return { batters: [...batting.values()], bowlers: [...bowling.values()], fall };
}

export default function Scorecard({ balls, info, scores, summaries = [], offline = false }) {
  const [innings, setInnings] = useState(info?.current?.innings ?? 1);
  const gameBalls = balls.filter((b) => b.game === info?.game);
  const inningsIds = [...new Set([
    ...Object.keys(scores).map(Number),
    ...gameBalls.map((b) => b.innings),
  ])].sort((a, b) => a - b);
  const selectedInnings = inningsIds.includes(innings)
    ? innings
    : (info?.current?.innings ?? inningsIds[0] ?? 1);
  const inningsBalls = gameBalls.filter((b) => b.innings === selectedInnings);
  const { batters, bowlers, fall } = scorecardStats(inningsBalls);
  const score = scores[selectedInnings];

  const maxOvers = info?.oversPerInnings || 20;
  const validSummaries = summaries.filter(
    (s) => Number.isInteger(s.game) && s.game >= 1 && Array.isArray(s.highlights) && s.highlights.length > 0 && Number(s.overs) <= maxOvers,
  );
  const currentGameSummaries = validSummaries.filter((s) => s.game === info?.game);
  const latestSummary =
    currentGameSummaries.find((s) => s.innings === selectedInnings)
    || currentGameSummaries[0]
    || null;

  useEffect(() => {
    if (info?.current?.innings) setInnings(info.current.innings);
  }, [info?.current?.innings]);

  if (!gameBalls.length) {
    return (
      <div className="section-card">
        <Empty text="The scorecard will be available once deliveries have been recorded." />
      </div>
    );
  }

  return (
    <div className="scorecard-view">
      {offline && (
        <div className="offline-banner" role="status">
          <strong>Offline scorecard</strong> — showing your last saved match snapshot.
        </div>
      )}

      {latestSummary && (
        <section className="data-section summary-section" aria-label="Innings summaries">
          <div className="data-section-head">
            <h3>Innings summary · 3 highlights</h3>
            <span>{latestSummary.source === 'ai' ? 'AI summary' : 'Match data'}</span>
          </div>
          <div className="summary-body">
            <p className="summary-lead">
              <strong>{latestSummary.team} ({latestSummary.score}, {latestSummary.overs} ov)</strong> — {latestSummary.summary}
            </p>
            <ul className="summary-highlights">
              {latestSummary.highlights.map((h, i) => (
                <li key={i}>{h}</li>
              ))}
            </ul>
          </div>
        </section>
      )}

      <header className="page-heading scorecard-heading">
        <div>
          <span className="eyebrow">Match statistics · Innings {selectedInnings}</span>
          <h2>{info?.title || 'Match scorecard'}</h2>
          <p className="muted">
            {inningsBalls[0]?.battingTeam || 'Batting side'} · {score?.overs || '0.0'} overs
          </p>
        </div>
        <div className="innings-switch" role="group" aria-label="Select innings">
          {inningsIds.map((id) => (
            <button
              key={id}
              type="button"
              className={id === selectedInnings ? 'on' : ''}
              aria-pressed={id === selectedInnings}
              onClick={() => setInnings(id)}
            >
              Innings {id}
            </button>
          ))}
        </div>
      </header>

      <section className="data-section">
        <div className="data-section-head">
          <h3>Batting</h3>
          <span>R · B · 4s · 6s · SR</span>
        </div>
        {batters.length ? (
          <div className="table-scroll">
            <table className="scorecard-table batting-table">
              <thead>
                <tr>
                  <th scope="col">Batter</th>
                  <th scope="col">Dismissal</th>
                  <th scope="col" className="num">R</th>
                  <th scope="col" className="num">B</th>
                  <th scope="col" className="num">4s</th>
                  <th scope="col" className="num">6s</th>
                  <th scope="col" className="num">SR</th>
                </tr>
              </thead>
              <tbody>
                {batters.map((batter) => (
                  <tr key={batter.name}>
                    <th scope="row">{batter.name}</th>
                    <td className="muted">{batter.out ? batter.dismissal : 'not out'}</td>
                    <td className="num">{batter.runs}</td>
                    <td className="num">{batter.balls}</td>
                    <td className="num">{batter.fours}</td>
                    <td className="num">{batter.sixes}</td>
                    <td className="num">
                      {batter.balls ? (batter.runs * 100 / batter.balls).toFixed(1) : '0.0'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <Empty text="No batting data for this innings yet." />
        )}
      </section>

      <section className="data-section">
        <div className="data-section-head">
          <h3>Bowling</h3>
          <span>O · R · W · ECON</span>
        </div>
        {bowlers.length ? (
          <div className="table-scroll">
            <table className="scorecard-table bowling-table">
              <thead>
                <tr>
                  <th scope="col">Bowler</th>
                  <th scope="col" className="num">O</th>
                  <th scope="col" className="num">R</th>
                  <th scope="col" className="num">W</th>
                  <th scope="col" className="num">ECON</th>
                </tr>
              </thead>
              <tbody>
                {bowlers.map((bowler) => (
                  <tr key={bowler.name}>
                    <th scope="row">{bowler.name}</th>
                    <td className="num">{Math.floor(bowler.legalBalls / 6)}.{bowler.legalBalls % 6}</td>
                    <td className="num">{bowler.runs}</td>
                    <td className="num">{bowler.wickets}</td>
                    <td className="num">
                      {bowler.legalBalls ? (bowler.runs * 6 / bowler.legalBalls).toFixed(2) : '0.00'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <Empty text="No bowling data for this innings yet." />
        )}
      </section>

      {fall.length > 0 && (
        <section className="data-section fall-section">
          <div className="data-section-head">
            <h3>Fall of wickets</h3>
            <span>{fall.length} wickets</span>
          </div>
          <ol className="fall-list">
            {fall.map((w) => (
              <li key={w.seq}>
                <strong>{w.score}</strong>
                <span>{w.batter} · {w.dismissal}</span>
                <span className="mono">{w.label} ov</span>
              </li>
            ))}
          </ol>
        </section>
      )}
    </div>
  );
}
