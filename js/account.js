// Player accounts and lifetime stats (talks to the Worker in api/).
import { API_BASE } from './config.js';

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const KEY = 'pinochle.account';

export const account = {
  user: null, token: null,
  load() {
    try { const a = JSON.parse(localStorage.getItem(KEY) || 'null'); if (a) { this.user = a.user; this.token = a.token; } } catch { /* */ }
  },
  save() { try { localStorage.setItem(KEY, JSON.stringify({ user: this.user, token: this.token })); } catch { /* */ } },
  clear() { this.user = null; this.token = null; try { localStorage.removeItem(KEY); } catch { /* */ } },
  get enabled() { return !API_BASE.startsWith('REPLACE'); },
};
account.load();

async function call(path, { method = 'GET', body, auth = false } = {}) {
  const headers = { 'Content-Type': 'application/json' };
  if (auth && account.token) headers.Authorization = 'Bearer ' + account.token;
  let res;
  try {
    res = await fetch(API_BASE + path, { method, headers, body: body ? JSON.stringify(body) : undefined });
  } catch {
    throw new Error('Could not reach the stats server. Check your connection.');
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `Server error (${res.status})`);
  return data;
}

export async function signIn(name, pin, create) {
  const d = await call(create ? '/api/register' : '/api/login', { method: 'POST', body: { name, pin } });
  account.user = d.user; account.token = d.token; account.save();
  return d.user;
}
export async function signOut() {
  try { await call('/api/logout', { method: 'POST', auth: true }); } catch { /* */ }
  account.clear();
}
export async function verify() {
  if (!account.token || !account.enabled) return;
  try { const d = await call('/api/me', { auth: true }); account.user = d.user; account.save(); } catch (e) {
    if (/Not signed in/.test(e.message)) account.clear();
  }
}

// Report a finished game once (any signed-in player at the table may report; the server ignores duplicates).
export async function reportGame(v, mode) {
  if (!account.enabled || !account.user || !v.gameOver || !v.gameId) return;
  if (!v.seats.some((s) => s.userId === account.user.id)) return;
  const doneKey = 'pinochle.reported';
  let done = [];
  try { done = JSON.parse(localStorage.getItem(doneKey) || '[]'); } catch { /* */ }
  if (done.includes(v.gameId)) return;
  const game = {
    id: v.gameId, mode, target: v.settings.target, startedAt: v.startedAt,
    winnerTeam: v.gameOver.winner, scores: v.scores, perPlayer: v.gameOver.perPlayer,
    players: v.seats.map((s) => ({ userId: s.userId || null, name: s.name.replace(' 🤖', ''), isBot: s.type === 'bot' })),
    rounds: v.history.map((r) => ({ dealer: r.dealer, bidder: r.bidder, bid: r.bid, trump: r.trump, made: r.made, forced: r.forced, meld: r.meldCounted || r.meld, cardPts: r.cardPts, gained: r.gained })),
  };
  try {
    await call('/api/games', { method: 'POST', auth: true, body: { game } });
    done.push(v.gameId);
    try { localStorage.setItem(doneKey, JSON.stringify(done.slice(-50))); } catch { /* */ }
    return true;
  } catch (e) { console.warn('report failed', e); return false; }
}

// ---------------------------------------------------------------- stats UI
const money = (m) => `${m < 0 ? '−' : ''}$${Math.abs(m).toFixed(2)}`;
const pctTxt = (p) => (p === null || p === undefined ? '—' : `${p}%`);
const ago = (t) => {
  if (!t) return '';
  const d = new Date(t);
  return d.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
};

function recordBar(wins, games) {
  const p = games ? Math.round((100 * wins) / games) : 0;
  return `<div class="rbar" title="${wins}-${games - wins}"><span style="width:${p}%"></span></div>`;
}

export async function renderStats(el, userId) {
  el.innerHTML = '<p class="muted">Loading…</p>';
  try {
    const [d, lb] = await Promise.all([userId ? call(`/api/stats/${userId}`) : null, call('/api/leaderboard')]);
    let html = '';
    if (d) {
      const s = d.summary;
      const mine = account.user && account.user.id === d.user.id;
      html += `<h3>${esc(d.user.name)}${mine ? ' (you)' : ''}</h3>`;
      if (!s.games) html += '<p class="muted">No finished games yet. Games are recorded when they end with a winner.</p>';
      html += `<div class="statgrid">
        <div class="stat"><b>${s.wins}–${s.losses}</b><span>record (${pctTxt(s.winPct)})</span></div>
        <div class="stat"><b>${s.onlineWins}–${s.onlineGames - s.onlineWins}</b><span>with real people</span></div>
        <div class="stat"><b>${money(s.money)}</b><span>money</span></div>
        <div class="stat"><b>${pctTxt(s.bidMakePct)}</b><span>bids made (${s.bidsMade}/${s.bids})</span></div>
        <div class="stat"><b>${s.avgBid ?? '—'}</b><span>average winning bid</span></div>
        <div class="stat"><b>${s.bestBid ?? '—'}</b><span>biggest bid made</span></div>
        <div class="stat"><b>${s.opponentsSetBait}</b><span>times set opponents bait</span></div>
        <div class="stat"><b>${s.forced170}</b><span>stuck at 170 as dealer</span></div>
      </div>`;
      if (d.timeline.length > 1) {
        let w = 0;
        const pts = d.timeline.map((t, i) => { w += t.w; return Math.round((100 * w) / (i + 1)); });
        html += '<h4>Win % over time</h4><div class="spark">' + pts.map((p, i) => `<span title="Game ${i + 1}: ${p}%" style="height:${Math.max(4, p)}%" class="${d.timeline[i].w ? 'w' : 'l'}"></span>`).join('') + '</div>';
      }
      if (d.partners.length) {
        html += '<h4>Record with each partner</h4><table class="scoretable"><tr><th style="text-align:left">Partner</th><th>W–L</th><th>Win %</th><th></th></tr>';
        html += d.partners.map((p) => `<tr><td style="text-align:left">${p.user_id ? `<a href="#" data-player="${p.user_id}">${esc(p.name)}</a>` : esc(p.name)}</td><td>${p.wins}–${p.losses}</td><td>${pctTxt(p.winPct)}</td><td>${recordBar(p.wins, p.games)}</td></tr>`).join('');
        html += '</table>';
      }
      if (d.opponents.length) {
        html += '<h4>Record against each person</h4><table class="scoretable"><tr><th style="text-align:left">Opponent</th><th>W–L</th><th>Win %</th><th></th></tr>';
        html += d.opponents.map((p) => `<tr><td style="text-align:left"><a href="#" data-player="${p.user_id}">${esc(p.name)}</a></td><td>${p.wins}–${p.losses}</td><td>${pctTxt(p.winPct)}</td><td>${recordBar(p.wins, p.games)}</td></tr>`).join('');
        html += '</table>';
      }
      if (d.recent.length) {
        html += '<h4>Recent games</h4><table class="scoretable"><tr><th style="text-align:left">Date</th><th style="text-align:left">Partner</th><th>Score</th><th></th></tr>';
        html += d.recent.map((r) => `<tr><td style="text-align:left">${ago(r.ended_at)}${r.mode === 'solo' ? ' <small class="muted">solo</small>' : ''}</td><td style="text-align:left">${esc(r.partner)}<br><small class="muted">vs ${r.opponents.map(esc).join(' & ')}</small></td><td>${r.us}–${r.them}</td><td class="${r.won ? 'made' : 'bait'}">${r.won ? 'W' : 'L'}</td></tr>`).join('');
        html += '</table>';
      }
    }
    html += '<h4>Everyone</h4><table class="scoretable"><tr><th style="text-align:left">Player</th><th>W–L</th><th>Win %</th><th>Bids made</th><th>Money</th></tr>';
    html += lb.players.map((p) => `<tr><td style="text-align:left"><a href="#" data-player="${p.id}">${esc(p.name)}</a></td><td>${p.wins}–${p.losses}</td><td>${pctTxt(p.winPct)}</td><td>${pctTxt(p.bidMakePct)}</td><td>${money(p.money)}</td></tr>`).join('') || '<tr><td colspan="5" class="muted">No players yet.</td></tr>';
    html += '</table>';
    el.innerHTML = html;
    el.querySelectorAll('[data-player]').forEach((a) => (a.onclick = (e) => { e.preventDefault(); renderStats(el, Number(a.dataset.player)); }));
  } catch (e) {
    el.innerHTML = `<p class="msg">${esc(e.message)}</p>`;
  }
}
