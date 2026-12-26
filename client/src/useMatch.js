import { useCallback, useEffect, useRef, useState } from 'react';
import { api, m, matchId } from './api.js';

const FEED_LIMIT = 80;
const SNAPSHOT_KEY = 'kb_offline_snapshot';

function saveSnapshot(data) {
  try { localStorage.setItem(SNAPSHOT_KEY, JSON.stringify({ ...data, savedAt: Date.now() })); } catch { /* ignore */ }
}
function loadSnapshot() {
  try { return JSON.parse(localStorage.getItem(SNAPSHOT_KEY) || 'null'); } catch { return null; }
}

/**
 * Loads the match, then keeps it live over a WebSocket.
 * Reconnect = open /ws?since=<lastSeq>: the server replays every missed ball in order, then goes live.
 */
export function useMatch() {
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [info, setInfo] = useState(null); // static-ish match info + prediction state
  const [balls, setBalls] = useState([]); // newest last
  const [scorecardBalls, setScorecardBalls] = useState([]);
  const [scores, setScores] = useState({}); // innings -> score snapshot (current game)
  const [status, setStatus] = useState('connecting'); // connecting | live | reconnecting
  const [chat, setChat] = useState([]);
  const [leaderboard, setLeaderboard] = useState([]);
  const [summaries, setSummaries] = useState([]);
  const [overResult, setOverResult] = useState(null);
  const [offline, setOffline] = useState(false);
  const [wicketToast, setWicketToast] = useState(null);

  const lastSeq = useRef(0);
  const game = useRef(null);
  const innings = useRef(null);
  const wsRef = useRef(null);
  const retry = useRef(0);
  const timer = useRef(null);
  const closed = useRef(false);

  const refreshInfo = useCallback(async () => {
    const r = await api(m(''));
    setInfo(r.match);
    return r.match;
  }, []);

  const applyBall = useCallback((b) => {
    if (b.seq <= lastSeq.current) return;
    lastSeq.current = b.seq;
    const isNewGame = game.current !== null && b.game !== game.current;
    const isNewInnings = !isNewGame && innings.current !== null && b.innings !== innings.current;
    game.current = b.game;
    innings.current = b.innings;
    setOffline(false);
    if (isNewGame) {
      setScores({ [b.innings]: b.score });
      setBalls([b]);
      setScorecardBalls([b]);
      setChat([]);
      setLeaderboard([]);
      setSummaries([]);
      setOverResult(null);
    } else if (isNewInnings) {
      setScores((s) => ({ ...s, [b.innings]: b.score }));
      setBalls([b]);
      setScorecardBalls((list) => [...list, b].slice(-1000));
      api(m('/summaries'))
        .then((res) => setSummaries(res.summaries || []))
        .catch(() => {});
    } else {
      setScores((s) => ({ ...s, [b.innings]: b.score }));
      setBalls((list) => [...list, b].slice(-FEED_LIMIT));
      setScorecardBalls((list) => [...list, b].slice(-1000));
    }
    if (b.wicket) {
      setWicketToast({
        seq: b.seq,
        title: `WICKET! ${b.batter} (${b.dismissal || 'out'})`,
        body: `${b.battingTeam} ${b.score.runs}/${b.score.wickets} (${b.score.overs} ov) · Bowler: ${b.bowler}`,
      });
    }
    const prediction = b.inningsEnd
      ? { game: b.matchEnd ? b.game + 1 : b.game, innings: b.matchEnd ? 1 : b.innings + 1, nextOver: 0, lastSeq: b.seq }
      : { game: b.game, innings: b.innings, nextOver: b.over + 1, lastSeq: b.seq };
    setInfo((i) => i && {
      ...i,
      game: b.game,
      target: b.target,
      current: { innings: b.innings, over: b.over, label: b.label, batter: b.batter, bowler: b.bowler, battingTeam: b.battingTeam, bowlingTeam: b.bowlingTeam },
      prediction,
    });
  }, []);

  const connect = useCallback(() => {
    if (closed.current) return;
    if (wsRef.current && wsRef.current.readyState !== WebSocket.CLOSED) {
      wsRef.current.onclose = null;
      wsRef.current.close();
    }
    const proto = location.protocol === 'https:' ? 'wss' : 'ws';
    const wsBase = (import.meta.env.VITE_WS_URL || `${proto}://${location.host}`).replace(/\/+$/, '');
    const ws = new WebSocket(`${wsBase}/ws?matchId=${matchId}&since=${lastSeq.current}`);
    wsRef.current = ws;
    ws.onopen = () => { retry.current = 0; setStatus('live'); };
    ws.onmessage = (ev) => {
      let msg;
      try { msg = JSON.parse(ev.data); } catch { return; }
      if (msg.type === 'ball') applyBall(msg);
      else if (msg.type === 'commentary') setBalls((l) => l.map((b) => (b.seq === msg.seq ? { ...b, commentary: msg.text } : b)));
      else if (msg.type === 'chat') setChat((l) => (l.some((x) => x.id === msg.message.id) ? l : [...l, msg.message].slice(-100)));
      else if (msg.type === 'leaderboard') setLeaderboard(msg.leaderboard);
      else if (msg.type === 'innings_summary') {
        setSummaries((l) => (l.some((x) => x.id === msg.summary.id) ? l : [msg.summary, ...l].slice(0, 10)));
      }
      else if (msg.type === 'match_reset') {
        setChat([]);
        setLeaderboard([]);
        setSummaries([]);
        setOverResult(null);
      }
      else if (msg.type === 'over_result') {
        setOverResult(msg);
        refreshInfo().catch(() => {});
      }
    };
    ws.onclose = () => {
      if (closed.current) return;
      setStatus('reconnecting');
      const delay = Math.min(5000, 400 * 2 ** retry.current++) + Math.random() * 300;
      timer.current = setTimeout(connect, delay);
    };
    ws.onerror = () => ws.close();
  }, [applyBall, refreshInfo]);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [infoRes, ballsRes, chatRes, lbRes, sumRes] = await Promise.all([
        api(m('')),
        api(m('/balls?tail=1000')),
        api(m('/chat')),
        api(m('/leaderboard')),
        api(m('/summaries')).catch(() => ({ summaries: [] })),
      ]);
      setInfo(infoRes.match);
      const rawList = ballsRes.balls;
      const g = infoRes.match.game;
      const list = Number.isInteger(g) && g >= 1 ? rawList.filter((b) => b.game === g) : rawList;
      const curInnings = list.length ? list[list.length - 1].innings : (infoRes.match.current?.innings ?? null);
      const feedList = curInnings ? list.filter((b) => b.innings === curInnings) : list;
      game.current = g;
      innings.current = curInnings;
      lastSeq.current = rawList.length ? rawList[rawList.length - 1].seq : 0;
      setBalls(feedList.slice(-FEED_LIMIT));
      setScorecardBalls(list);
      setScores(infoRes.match.scoreboard || {});
      setChat(chatRes.messages);
      setLeaderboard(lbRes.leaderboard);
      setSummaries(sumRes.summaries || []);
      setOffline(false);
      saveSnapshot({
        info: infoRes.match,
        scores: infoRes.match.scoreboard || {},
        scorecardBalls: list.slice(-500),
        summaries: sumRes.summaries || [],
      });
      setLoading(false);
      connect();
    } catch (e) {
      const snap = loadSnapshot();
      if (snap?.info) {
        const cachedBalls = snap.scorecardBalls || [];
        const cachedInnings = cachedBalls.length ? cachedBalls[cachedBalls.length - 1].innings : (snap.info.current?.innings ?? null);
        const cachedFeed = cachedInnings ? cachedBalls.filter((b) => b.innings === cachedInnings) : cachedBalls;
        setInfo(snap.info);
        setScores(snap.scores || {});
        setBalls(cachedFeed.slice(-FEED_LIMIT));
        setScorecardBalls(cachedBalls);
        setSummaries(snap.summaries || []);
        game.current = snap.info.game;
        innings.current = cachedInnings;
        lastSeq.current = cachedBalls.length ? cachedBalls[cachedBalls.length - 1].seq : 0;
        setOffline(true);
        setStatus('reconnecting');
        setLoading(false);
      } else {
        setError(e.message);
        setLoading(false);
      }
    }
  }, [connect]);

  useEffect(() => {
    closed.current = false;
    load();
    const wake = () => {
      const ws = wsRef.current;
      if (!ws || ws.readyState === WebSocket.CLOSED) {
        clearTimeout(timer.current);
        retry.current = 0;
        connect();
      }
    };
    const onVisibilityChange = () => { if (!document.hidden) wake(); };
    window.addEventListener('online', wake);
    document.addEventListener('visibilitychange', onVisibilityChange);
    return () => {
      closed.current = true;
      clearTimeout(timer.current);
      wsRef.current?.close();
      window.removeEventListener('online', wake);
      document.removeEventListener('visibilitychange', onVisibilityChange);
    };
  }, [load, connect]);

  useEffect(() => {
    if (!info || offline || !scorecardBalls.length) return;
    saveSnapshot({
      info,
      scores,
      scorecardBalls: scorecardBalls.slice(-500),
      summaries,
    });
  }, [info, scores, scorecardBalls, summaries, offline]);

  return {
    loading, error, retry: load, info, balls, scorecardBalls, scores,
    status, offline, chat, setChat, leaderboard, setLeaderboard,
    summaries, overResult, wicketToast, dismissWicketToast: () => setWicketToast(null),
    refreshInfo,
  };
}
