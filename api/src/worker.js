// Clabyosh Pinochle accounts & stats API — a Cloudflare Worker backed by D1.
//
// POST /api/register   {name, pin}            -> {token, user}
// POST /api/login      {name, pin}            -> {token, user}
// POST /api/logout                             (Bearer)
// GET  /api/me                                 (Bearer) -> {user}
// POST /api/games      {game}                  (Bearer; reporter must be a player) -> {ok}
// GET  /api/stats/:id                          -> per-player stats, partners, opponents, recent games
// GET  /api/leaderboard                        -> everyone's summary

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Authorization, Content-Type',
  'Access-Control-Max-Age': '86400',
};
const json = (data, status = 200) => new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json', ...CORS } });
const fail = (error, status = 400) => json({ error }, status);
const now = () => Date.now();

const enc = new TextEncoder();
const hex = (buf) => [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
function randomHex(n) { const a = new Uint8Array(n); crypto.getRandomValues(a); return hex(a); }
async function hashPin(pin, salt) {
  const key = await crypto.subtle.importKey('raw', enc.encode(pin), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: enc.encode(salt), iterations: 20000 }, key, 256);
  return hex(bits);
}
function safeEqual(a, b) {
  if (a.length !== b.length) return false;
  let r = 0;
  for (let i = 0; i < a.length; i++) r |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return r === 0;
}

async function body(req) { try { return await req.json(); } catch { return {}; } }

async function authUser(req, env) {
  const m = (req.headers.get('Authorization') || '').match(/^Bearer\s+([a-f0-9]{40,})$/i);
  if (!m) return null;
  return env.DB.prepare('SELECT u.id, u.name FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token = ?').bind(m[1]).first();
}

async function newSession(env, userId) {
  const token = randomHex(24);
  await env.DB.prepare('INSERT INTO sessions (token, user_id, created_at) VALUES (?, ?, ?)').bind(token, userId, now()).run();
  return token;
}

function cleanName(n) { return String(n || '').trim().replace(/\s+/g, ' '); }

async function register(req, env) {
  const { name: raw, pin } = await body(req);
  const name = cleanName(raw);
  if (name.length < 2 || name.length > 20 || /[<>]/.test(name)) return fail('Name must be 2–20 characters.');
  if (typeof pin !== 'string' || pin.length < 4 || pin.length > 64) return fail('PIN/password must be at least 4 characters.');
  const exists = await env.DB.prepare('SELECT id FROM users WHERE name = ?').bind(name).first();
  if (exists) return fail('That name is taken. Sign in instead, or pick another name.', 409);
  const salt = randomHex(16);
  const pin_hash = await hashPin(pin, salt);
  const r = await env.DB.prepare('INSERT INTO users (name, pin_hash, salt, created_at) VALUES (?, ?, ?, ?)').bind(name, pin_hash, salt, now()).run();
  const id = r.meta.last_row_id;
  return json({ token: await newSession(env, id), user: { id, name } });
}

async function login(req, env) {
  const { name: raw, pin } = await body(req);
  const name = cleanName(raw);
  const u = await env.DB.prepare('SELECT id, name, pin_hash, salt FROM users WHERE name = ?').bind(name).first();
  if (!u || typeof pin !== 'string') return fail('Name or PIN is wrong.', 401);
  const h = await hashPin(pin, u.salt);
  if (!safeEqual(h, u.pin_hash)) return fail('Name or PIN is wrong.', 401);
  return json({ token: await newSession(env, u.id), user: { id: u.id, name: u.name } });
}

const int = (x, lo = -1e6, hi = 1e6) => { const n = Math.round(Number(x)); return Number.isFinite(n) ? Math.max(lo, Math.min(hi, n)) : 0; };

async function reportGame(req, env, me) {
  const g = (await body(req)).game || {};
  if (typeof g.id !== 'string' || !/^[A-Za-z0-9-]{8,64}$/.test(g.id)) return fail('Bad game id.');
  if (!Array.isArray(g.players) || g.players.length !== 4) return fail('Need four players.');
  if (!Array.isArray(g.rounds) || g.rounds.length < 1 || g.rounds.length > 200) return fail('Bad rounds.');
  const players = g.players.map((p, seat) => ({
    seat, team: seat % 2, user_id: p.userId ? int(p.userId, 1) : null,
    name: String(p.name || (p.isBot ? 'Computer' : 'Guest')).slice(0, 24), is_bot: p.isBot ? 1 : 0,
  }));
  if (!players.some((p) => p.user_id === me.id)) return fail('You can only report games you played in.', 403);
  // every claimed account must exist
  const ids = [...new Set(players.map((p) => p.user_id).filter(Boolean))];
  for (const id of ids) {
    if (!(await env.DB.prepare('SELECT id FROM users WHERE id = ?').bind(id).first())) return fail('Unknown player account.');
  }
  const existing = await env.DB.prepare('SELECT id FROM games WHERE id = ?').bind(g.id).first();
  if (existing) return json({ ok: true, duplicate: true });
  const winner = int(g.winnerTeam, 0, 1);
  const stmts = [env.DB.prepare(`INSERT INTO games (id, mode, target, winner_team, score0, score1, per_player, rounds, started_at, ended_at, reported_by)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`).bind(g.id, g.mode === 'solo' ? 'solo' : 'online', int(g.target, 100, 100000), winner,
    int(g.scores?.[0]), int(g.scores?.[1]), Math.max(0, Math.min(100, Number(g.perPlayer) || 0)), g.rounds.length,
    int(g.startedAt, 0, 1e14) || null, now(), me.id)];
  for (const p of players) {
    stmts.push(env.DB.prepare('INSERT INTO game_players (game_id, seat, team, user_id, name, is_bot) VALUES (?, ?, ?, ?, ?, ?)')
      .bind(g.id, p.seat, p.team, p.user_id, p.name, p.is_bot));
  }
  g.rounds.forEach((r, i) => {
    stmts.push(env.DB.prepare(`INSERT INTO rounds (game_id, round_no, dealer, bidder_seat, bid, trump, made, forced, meld0, meld1, cards0, cards1, gained0, gained1)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`).bind(g.id, i + 1, int(r.dealer, 0, 3), int(r.bidder, 0, 3), int(r.bid, 0, 2000), int(r.trump, 0, 3),
      r.made ? 1 : 0, r.forced ? 1 : 0, int(r.meld?.[0]), int(r.meld?.[1]), int(r.cardPts?.[0]), int(r.cardPts?.[1]), int(r.gained?.[0]), int(r.gained?.[1])));
  });
  await env.DB.batch(stmts);
  return json({ ok: true });
}

const pct = (a, b) => (b ? Math.round((1000 * a) / b) / 10 : null);

async function summaryFor(env, userId) {
  const g = await env.DB.prepare(`SELECT COUNT(*) AS games,
      SUM(CASE WHEN gp.team = g.winner_team THEN 1 ELSE 0 END) AS wins,
      SUM(CASE WHEN gp.team = g.winner_team THEN g.per_player ELSE -g.per_player END) AS money,
      MAX(g.ended_at) AS last_played,
      SUM(CASE WHEN g.mode = 'online' THEN 1 ELSE 0 END) AS online_games,
      SUM(CASE WHEN g.mode = 'online' AND gp.team = g.winner_team THEN 1 ELSE 0 END) AS online_wins
    FROM game_players gp JOIN games g ON g.id = gp.game_id WHERE gp.user_id = ?`).bind(userId).first();
  const b = await env.DB.prepare(`SELECT COUNT(*) AS bids, SUM(r.made) AS made, AVG(r.bid) AS avg_bid, MAX(CASE WHEN r.made = 1 THEN r.bid END) AS best_bid,
      SUM(r.forced) AS forced, SUM(CASE WHEN r.bid >= 350 AND r.made = 1 THEN 1 ELSE 0 END) AS big_made
    FROM rounds r JOIN game_players gp ON gp.game_id = r.game_id AND gp.seat = r.bidder_seat WHERE gp.user_id = ?`).bind(userId).first();
  const m = await env.DB.prepare(`SELECT COUNT(*) AS hands, AVG(CASE WHEN gp.team = 0 THEN r.meld0 ELSE r.meld1 END) AS team_meld,
      SUM(CASE WHEN (gp.team = 0 AND r.bidder_seat % 2 = 1 OR gp.team = 1 AND r.bidder_seat % 2 = 0) AND r.made = 0 THEN 1 ELSE 0 END) AS set_them
    FROM rounds r JOIN game_players gp ON gp.game_id = r.game_id WHERE gp.user_id = ?`).bind(userId).first();
  return {
    games: g.games || 0, wins: g.wins || 0, losses: (g.games || 0) - (g.wins || 0), winPct: pct(g.wins || 0, g.games || 0),
    money: Math.round((g.money || 0) * 100) / 100, lastPlayed: g.last_played || null,
    onlineGames: g.online_games || 0, onlineWins: g.online_wins || 0, soloGames: (g.games || 0) - (g.online_games || 0),
    bids: b.bids || 0, bidsMade: b.made || 0, bidMakePct: pct(b.made || 0, b.bids || 0), avgBid: b.avg_bid ? Math.round(b.avg_bid) : null,
    bestBid: b.best_bid || null, forced170: b.forced || 0, bigBidsMade: b.big_made || 0,
    hands: m.hands || 0, avgTeamMeld: m.team_meld ? Math.round(m.team_meld) : null, opponentsSetBait: m.set_them || 0,
  };
}

async function stats(env, userId) {
  const user = await env.DB.prepare('SELECT id, name, created_at FROM users WHERE id = ?').bind(userId).first();
  if (!user) return fail('No such player.', 404);
  const summary = await summaryFor(env, userId);
  const partners = (await env.DB.prepare(`SELECT p2.user_id AS user_id, CASE WHEN p2.user_id IS NULL THEN (CASE WHEN p2.is_bot = 1 THEN 'Computer partner' ELSE 'Guest' END) ELSE u.name END AS name,
      COUNT(*) AS games, SUM(CASE WHEN me.team = g.winner_team THEN 1 ELSE 0 END) AS wins
    FROM game_players me JOIN game_players p2 ON p2.game_id = me.game_id AND p2.team = me.team AND p2.seat <> me.seat
    JOIN games g ON g.id = me.game_id LEFT JOIN users u ON u.id = p2.user_id
    WHERE me.user_id = ? GROUP BY p2.user_id, CASE WHEN p2.user_id IS NULL THEN p2.is_bot END ORDER BY games DESC`).bind(userId).all()).results;
  const opponents = (await env.DB.prepare(`SELECT o.user_id AS user_id, u.name AS name, COUNT(DISTINCT me.game_id) AS games,
      COUNT(DISTINCT CASE WHEN me.team = g.winner_team THEN me.game_id END) AS wins
    FROM game_players me JOIN game_players o ON o.game_id = me.game_id AND o.team <> me.team AND o.user_id IS NOT NULL
    JOIN games g ON g.id = me.game_id JOIN users u ON u.id = o.user_id
    WHERE me.user_id = ? GROUP BY o.user_id ORDER BY games DESC`).bind(userId).all()).results;
  const recent = (await env.DB.prepare(`SELECT g.id, g.mode, g.ended_at, g.score0, g.score1, g.winner_team, g.per_player, g.rounds, me.team
    FROM game_players me JOIN games g ON g.id = me.game_id WHERE me.user_id = ? ORDER BY g.ended_at DESC LIMIT 15`).bind(userId).all()).results;
  for (const r of recent) {
    const ps = (await env.DB.prepare('SELECT seat, team, name, user_id, is_bot FROM game_players WHERE game_id = ? ORDER BY seat').bind(r.id).all()).results;
    r.partner = ps.find((p) => p.team === r.team && p.user_id !== userId)?.name || '';
    r.opponents = ps.filter((p) => p.team !== r.team).map((p) => p.name);
    r.won = r.team === r.winner_team;
    r.us = r.team === 0 ? r.score0 : r.score1;
    r.them = r.team === 0 ? r.score1 : r.score0;
  }
  // win% over time: one point per game, cumulative
  const timeline = (await env.DB.prepare(`SELECT g.ended_at AS t, CASE WHEN me.team = g.winner_team THEN 1 ELSE 0 END AS w
    FROM game_players me JOIN games g ON g.id = me.game_id WHERE me.user_id = ? ORDER BY g.ended_at`).bind(userId).all()).results;
  const fix = (rows) => rows.map((r) => ({ ...r, losses: r.games - r.wins, winPct: pct(r.wins, r.games) }));
  return json({ user, summary, partners: fix(partners), opponents: fix(opponents), recent, timeline });
}

async function leaderboard(env) {
  const users = (await env.DB.prepare('SELECT id, name FROM users ORDER BY name').all()).results;
  const rows = [];
  for (const u of users) rows.push({ ...u, ...(await summaryFor(env, u.id)) });
  rows.sort((a, b) => (b.wins - a.wins) || ((b.winPct || 0) - (a.winPct || 0)));
  return json({ players: rows });
}

export default {
  async fetch(req, env) {
    if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS });
    const url = new URL(req.url);
    const p = url.pathname.replace(/\/+$/, '');
    try {
      if (p === '' || p === '/api') return json({ ok: true, service: 'pinochle-api' });
      if (p === '/api/register' && req.method === 'POST') return register(req, env);
      if (p === '/api/login' && req.method === 'POST') return login(req, env);
      if (p === '/api/leaderboard' && req.method === 'GET') return leaderboard(env);
      const sm = p.match(/^\/api\/stats\/(\d+)$/);
      if (sm && req.method === 'GET') return stats(env, Number(sm[1]));
      const me = await authUser(req, env);
      if (p === '/api/me' && req.method === 'GET') return me ? json({ user: me }) : fail('Not signed in.', 401);
      if (!me) return fail('Not signed in.', 401);
      if (p === '/api/logout' && req.method === 'POST') {
        await env.DB.prepare('DELETE FROM sessions WHERE token = ?').bind(req.headers.get('Authorization').split(/\s+/)[1]).run();
        return json({ ok: true });
      }
      if (p === '/api/games' && req.method === 'POST') return reportGame(req, env, me);
      return fail('Not found.', 404);
    } catch (e) {
      return fail('Server error: ' + (e.message || e), 500);
    }
  },
};
