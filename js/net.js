// Online play over WebRTC (PeerJS). No server of our own: the host's browser runs the
// game and every other player connects to it directly. PeerJS's free cloud broker is
// used only to introduce the browsers to each other.
/* global Peer */

const PREFIX = 'pinochle-clab-';

export function randomCode() {
  const A = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let s = '';
  for (let i = 0; i < 5; i++) s += A[Math.floor(Math.random() * A.length)];
  return s;
}

function peerOptions() {
  const q = new URLSearchParams(location.search);
  const o = { debug: 1 };
  if (q.get('peerHost')) {
    o.host = q.get('peerHost');
    o.port = Number(q.get('peerPort') || 9000);
    o.path = q.get('peerPath') || '/';
    o.secure = q.get('peerSecure') === '1';
  }
  return o;
}

export function createPeer(id) {
  return new Promise((resolve, reject) => {
    const peer = id ? new Peer(id, peerOptions()) : new Peer(peerOptions());
    const t = setTimeout(() => reject(new Error('Could not reach the matchmaking server. Check your connection and try again.')), 15000);
    peer.on('open', () => { clearTimeout(t); resolve(peer); });
    peer.on('error', (e) => { clearTimeout(t); reject(e); });
  });
}

// ---------------------------------------------------------------- host side
export class NetHost {
  constructor(peer, code, handlers) {
    this.peer = peer;
    this.code = code;
    this.h = handlers; // { onJoin(conn, msg) -> seat|{error}, onMessage(seat, msg, conn), onLeave(seat) }
    this.conns = new Map(); // conn -> seat
    peer.on('connection', (conn) => this.accept(conn));
    peer.on('disconnected', () => { try { peer.reconnect(); } catch (e) { /* ignore */ } });
  }
  accept(conn) {
    conn.on('data', (msg) => {
      if (!msg || typeof msg !== 'object') return;
      if (msg.t === 'join') {
        const r = this.h.onJoin(conn, msg);
        if (r && r.error) { conn.send({ t: 'error', error: r.error, fatal: true }); setTimeout(() => conn.close(), 500); return; }
        this.conns.set(conn, r.seat);
        conn.send({ t: 'welcome', seat: r.seat, code: this.code });
        this.h.onJoined?.(r.seat);
        return;
      }
      if (!this.conns.has(conn)) return;
      this.h.onMessage(this.conns.get(conn), msg, conn);
    });
    conn.on('close', () => {
      if (!this.conns.has(conn)) return;
      const seat = this.conns.get(conn);
      this.conns.delete(conn);
      this.h.onLeave(seat, conn);
    });
    conn.on('error', () => {});
  }
  setSeat(conn, seat) { this.conns.set(conn, seat); }
  send(seat, msg) { for (const [c, s] of this.conns) if (s === seat && c.open) c.send(msg); }
  sendConn(conn, msg) { if (conn.open) conn.send(msg); }
  broadcast(fnOrMsg) {
    for (const [c, s] of this.conns) if (c.open) c.send(typeof fnOrMsg === 'function' ? fnOrMsg(s) : fnOrMsg);
  }
  close() { for (const c of this.conns.keys()) c.close(); this.peer.destroy(); }
}

// ---------------------------------------------------------------- client side
export class NetClient {
  constructor(peer, code, { name, token, userId, watch = false, onMessage, onClose }) {
    this.peer = peer;
    this.code = code;
    this.onMessage = onMessage;
    this.onClose = onClose;
    this.name = name; this.token = token; this.userId = userId; this.watch = watch;
  }
  connect() {
    return new Promise((resolve, reject) => {
      const conn = this.peer.connect(PREFIX + this.code, { reliable: true });
      this.conn = conn;
      const t = setTimeout(() => reject(new Error(`Couldn't find game ${this.code}. Check the code — the host must keep their page open.`)), 15000);
      this.peer.on('error', (e) => {
        if (e.type === 'peer-unavailable') { clearTimeout(t); reject(new Error(`No game found with code ${this.code}.`)); }
      });
      conn.on('open', () => {
        clearTimeout(t);
        conn.send({ t: 'join', name: this.name, token: this.token, userId: this.userId, watch: this.watch });
        resolve();
      });
      conn.on('data', (msg) => this.onMessage(msg));
      conn.on('close', () => this.onClose?.());
      conn.on('error', () => {});
    });
  }
  send(msg) { if (this.conn?.open) this.conn.send(msg); }
  close() { this.conn?.close(); this.peer.destroy(); }
}

export const hostPeerId = (code) => PREFIX + code;
