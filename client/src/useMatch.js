import { useCallback, useEffect, useRef, useState } from 'react';
import { api, m, matchId } from './api.js';

const FEED_LIMIT = 80;

/**
 * Loads the match, then keeps it live over a WebSocket.
 * Reconnect = open /ws?since=<lastSeq>: the server replays every missed ball in order, then goes live.
 */
export function useMatch() {
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [info, setInfo] = useState(null); // static-ish match info + prediction state
  const [balls, setBalls] = useState([]); // newest last
  const [scores, setScores] = useState({}); // innings -> score snapshot (current game)
  const [status, setStatus] = useState('connecting'); // connecting | live | reconnecting
  const [chat, setChat] = useState([]);
  const [leaderboard, setLeaderboard] = useState([]);
  const [overResult, setOverResult] = useState(null);

  const lastSeq = useRef(0);
  const game = useRef(null);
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
    if (game.current !== null && b.game !== game.current) setScores({});
    game.current = b.game;
    setScores((s) => ({ ...s, [b.innings]: b.score }));
    setBalls((list) => [...list, b].slice(-FEED_LIMIT));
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
    const proto = location.protocol === 'https:' ? 'wss' : 'ws';
    const ws = new WebSocket(`${proto}://${location.host}/ws?matchId=${matchId}&since=${lastSeq.current}`);
    wsRef.current = ws;
    ws.onopen = () => { retry.current = 0; setStatus('live'); };
    ws.onmessage = (ev) => {
      let msg;
      try { msg = JSON.parse(ev.data); } catch { return; }
      if (msg.type === 'ball') applyBall(msg);
      else if (msg.type === 'commentary') setBalls((l) => l.map((b) => (b.seq === msg.seq ? { ...b, commentary: msg.text } : b)));
      else if (msg.type === 'chat') setChat((l) => (l.some((x) => x.id === msg.message.id) ? l : [...l, msg.message].slice(-100)));
      else if (msg.type === 'leaderboard') setLeaderboard(msg.leaderboard);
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
      const [infoRes, ballsRes, chatRes, lbRes] = await Promise.all([
        api(m('')),
        api(m('/balls?tail=60')),
        api(m('/chat')),
        api(m('/leaderboard')),
      ]);
      setInfo(infoRes.match);
      const list = ballsRes.balls;
      const g = infoRes.match.game;
      game.current = g;
      lastSeq.current = list.length ? list[list.length - 1].seq : 0;
      setBalls(list);
      setScores(infoRes.match.scoreboard || {});
      setChat(chatRes.messages);
      setLeaderboard(lbRes.leaderboard);
      setLoading(false);
      connect();
    } catch (e) {
      setError(e.message);
      setLoading(false);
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
    window.addEventListener('online', wake);
    document.addEventListener('visibilitychange', () => { if (!document.hidden) wake(); });
    return () => {
      closed.current = true;
      clearTimeout(timer.current);
      wsRef.current?.close();
      window.removeEventListener('online', wake);
    };
  }, [load, connect]);

  return { loading, error, retry: load, info, balls, scores, status, chat, setChat, leaderboard, setLeaderboard, overResult, refreshInfo };
}
