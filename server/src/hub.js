import { WebSocketServer } from 'ws';

/**
 * WebSocket hub. One room per match.
 *
 * Reconnect protocol: client connects with ?since=<last seq it has>. The server
 *  1. subscribes the client in "queue" mode (live messages are buffered, not sent),
 *  2. reads every ball with seq > since from storage and sends them in order,
 *  3. drains the buffer, skipping seqs already sent,
 *  4. only then switches the client to live mode.
 * Balls are persisted BEFORE they are broadcast, so a ball can never be in neither the
 * stored replay nor the live buffer. If a live ball ever arrives with a gap
 * (seq > lastSent + 1) the client drops back to catch-up mode and refetches.
 */
export function createHub({ store, matchExists, log = console }) {
  const rooms = new Map(); // matchId -> Set<client>
  const wss = new WebSocketServer({ noServer: true, maxPayload: 4096 });

  function send(c, msg) {
    if (c.ws.readyState !== 1) return;
    if (c.ws.bufferedAmount > 1_000_000) {
      c.ws.terminate(); // slow consumer: drop rather than grow memory
      return;
    }
    c.ws.send(typeof msg === 'string' ? msg : JSON.stringify(msg));
  }

  async function catchUp(c) {
    if (c.catching) return;
    c.catching = true;
    c.ready = false;
    try {
      for (;;) {
        const missed = await store.getBalls(c.matchId, { since: c.lastSent });
        for (const b of missed) {
          if (c.ws.readyState !== 1) return;
          send(c, { type: 'ball', ...b });
          c.lastSent = b.seq;
        }
        const queue = c.queue;
        c.queue = [];
        let gapAt = -1;
        for (let i = 0; i < queue.length; i++) {
          const m = queue[i];
          if (m.type === 'ball') {
            if (m.seq <= c.lastSent) continue;
            if (m.seq > c.lastSent + 1) {
              gapAt = i;
              break;
            }
            send(c, m);
            c.lastSent = m.seq;
          } else {
            send(c, m);
          }
        }
        if (gapAt === -1) {
          c.ready = true; // no await between the final drain and this line
          return;
        }
        c.queue = queue.slice(gapAt).concat(c.queue);
      }
    } catch (e) {
      log.error?.('catchUp failed', e);
      c.ws.close(1011, 'replay failed');
    } finally {
      c.catching = false;
    }
  }

  function deliver(c, msg, raw) {
    if (!c.ready) {
      c.queue.push(msg);
      return;
    }
    if (msg.type === 'ball') {
      if (msg.seq <= c.lastSent) return;
      if (msg.seq > c.lastSent + 1) {
        c.queue.push(msg);
        catchUp(c);
        return;
      }
      c.lastSent = msg.seq;
    }
    send(c, raw);
  }

  function broadcast(matchId, msg) {
    const room = rooms.get(matchId);
    if (!room || room.size === 0) return;
    const raw = JSON.stringify(msg); // serialised once, shared by every client
    for (const c of room) deliver(c, msg, raw);
  }

  async function onConnect(ws, matchId, since) {
    const c = { ws, matchId, ready: false, catching: false, lastSent: 0, queue: [], alive: true };
    if (!rooms.has(matchId)) rooms.set(matchId, new Set());
    rooms.get(matchId).add(c); // subscribe first: nothing broadcast from now on is lost
    ws.on('pong', () => { c.alive = true; });
    ws.on('message', () => {}); // clients do not send anything we act on
    ws.on('error', () => {});
    ws.on('close', () => {
      const room = rooms.get(matchId);
      room?.delete(c);
      if (room && room.size === 0) rooms.delete(matchId);
    });
    try {
      if (since === null) {
        const last = await store.getLastBall(matchId);
        c.lastSent = last ? last.seq : 0; // live only: start after what exists now
      } else {
        c.lastSent = since;
      }
    } catch (e) {
      ws.close(1011, 'init failed');
      return;
    }
    await catchUp(c);
  }

  function handleUpgrade(req, socket, head) {
    let url;
    try {
      url = new URL(req.url, 'http://x');
    } catch {
      socket.destroy();
      return;
    }
    if (url.pathname !== '/ws') {
      socket.destroy();
      return;
    }
    const matchId = url.searchParams.get('matchId') || '';
    const sinceRaw = url.searchParams.get('since');
    wss.handleUpgrade(req, socket, head, (ws) => {
      if (!matchExists(matchId)) return ws.close(4404, 'unknown match');
      let since = null;
      if (sinceRaw !== null && sinceRaw !== '') {
        since = Number(sinceRaw);
        if (!Number.isInteger(since) || since < 0) return ws.close(4400, 'bad since');
      }
      onConnect(ws, matchId, since);
    });
  }

  const heartbeat = setInterval(() => {
    for (const room of rooms.values()) {
      for (const c of room) {
        if (!c.alive) { c.ws.terminate(); continue; }
        c.alive = false;
        try { c.ws.ping(); } catch { /* ignore */ }
      }
    }
  }, 20_000);
  heartbeat.unref();

  return {
    handleUpgrade,
    broadcast,
    clientCount: (matchId) => rooms.get(matchId)?.size ?? 0,
    close() {
      clearInterval(heartbeat);
      for (const room of rooms.values()) for (const c of room) c.ws.terminate();
      wss.close();
    },
  };
}
