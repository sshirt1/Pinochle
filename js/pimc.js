// "Imagine the other hands" search for the computer player.
// For each card we might play, we deal the unseen cards to the other players many times
// (respecting everything we know: voids, the must-beat rule, cards shown in meld),
// play the rest of the hand out quickly, and pick the card that scores best on average.
import { suitOf, rankOf, pointsOf, teamOf, partnerOf, RA } from './cards.js';
import { legalCards, trickWinnerIndex, trickPoints } from './rules.js';

// Quick play policy used inside the simulations.
function fastPlay(hand, trick, trump, seat) {
  const legal = legalCards(hand, trick, trump);
  if (legal.length === 1) return legal[0];
  if (trick.length === 0) {
    const aces = legal.filter((c) => rankOf(c) === RA && suitOf(c) !== trump);
    if (aces.length) return aces[0];
    return legal.reduce((a, b) => (pointsOf(b) < pointsOf(a) || (pointsOf(b) === pointsOf(a) && rankOf(b) < rankOf(a)) ? b : a));
  }
  const wi = trickWinnerIndex(trick, trump);
  const partnerWinning = trick[wi].seat === partnerOf(seat);
  const wins = (c) => trickWinnerIndex([...trick, { seat, card: c }], trump) === trick.length;
  const losers = legal.filter((c) => !wins(c));
  if (partnerWinning && losers.length) {
    return losers.reduce((a, b) => {
      // count onto partner's trick, but hold on to side aces (they win tricks of their own later)
      const v = (c) => pointsOf(c) - (suitOf(c) === trump ? 20 : 0) - (rankOf(c) === RA ? 14 : 0);
      const sa = v(a), sb = v(b);
      return sb > sa ? b : a;
    });
  }
  const winners = legal.filter(wins);
  if (winners.length) {
    if (trick.length === 3) return winners.reduce((a, b) => (pointsOf(b) - (suitOf(b) === trump ? 15 : 0) > pointsOf(a) - (suitOf(a) === trump ? 15 : 0) ? b : a));
    return winners.reduce((a, b) => (rankOf(b) > rankOf(a) ? b : a)); // play to hold
  }
  return legal.reduce((a, b) => (pointsOf(b) * 3 + (suitOf(b) === trump ? 30 : 0) + rankOf(b) < pointsOf(a) * 3 + (suitOf(a) === trump ? 30 : 0) + rankOf(a) ? b : a));
}

function shuffleInPlace(a, rng) {
  for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rng() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
  return a;
}

// K: knowledge from bot.js (void_, maxRank, known); sizes: cards each seat still holds.
function sampleHands({ seat, hand, unseenCards, sizes, K, rng }) {
  for (let attempt = 0; attempt < 30; attempt++) {
    const hands = [[], [], [], []];
    hands[seat] = hand.slice();
    const pool = [];
    const knownIds = new Set();
    for (let p = 0; p < 4; p++) {
      if (p === seat) continue;
      for (const c of K.known[p]) if (unseenCards.includes(c) && !knownIds.has(c)) { hands[p].push(c); knownIds.add(c); }
    }
    for (const c of unseenCards) if (!knownIds.has(c)) pool.push(c);
    const ok = (p, c) => !K.void_[p][suitOf(c)] && rankOf(c) <= K.maxRank[p][suitOf(c)];
    // most constrained cards first
    const choices = (c) => [0, 1, 2, 3].filter((p) => p !== seat && ok(p, c));
    pool.sort(() => rng() - 0.5);
    pool.sort((a, b) => choices(a).length - choices(b).length);
    let failed = false;
    for (const c of pool) {
      const opts = choices(c).filter((p) => hands[p].length < sizes[p]);
      if (!opts.length) { failed = true; break; }
      hands[opts[Math.floor(rng() * opts.length)]].push(c);
    }
    if (!failed && [0, 1, 2, 3].every((p) => hands[p].length === sizes[p])) return hands;
  }
  // fall back: ignore inferences, just respect sizes
  const pool = shuffleInPlace(unseenCards.slice(), rng);
  const hands = [[], [], [], []];
  hands[seat] = hand.slice();
  for (let p = 0; p < 4; p++) if (p !== seat) hands[p] = pool.splice(0, sizes[p]);
  return hands;
}

function playOut(hands, trick, trump, leaderTurn, pts, tricksWon) {
  let tr = trick.slice();
  let turn = leaderTurn;
  while (true) {
    while (tr.length < 4) {
      const h = hands[turn];
      const c = fastPlay(h, tr, trump, turn);
      h.splice(h.indexOf(c), 1);
      tr.push({ seat: turn, card: c });
      turn = (turn + 1) % 4;
    }
    const w = tr[trickWinnerIndex(tr, trump)].seat;
    pts[teamOf(w)] += trickPoints(tr);
    tricksWon[teamOf(w)]++;
    tr = [];
    turn = w;
    if (hands[w].length === 0) { pts[teamOf(w)] += 10; return; }
  }
}

// ctx: { hand, seat, trick, trump, bidSeat, bid, meldTeam:[2], cardPts:[2], teamTricks:[2], tricks }
export function pimcChoose(ctx, K, { samples = 30, rng = Math.random } = {}) {
  const { hand, seat, trick, trump } = ctx;
  const legal = legalCards(hand, trick, trump);
  if (legal.length === 1) return legal[0];
  const seen = new Set([...ctx.played, ...hand, ...trick.map((t) => t.card)]);
  const unseenCards = [];
  for (let c = 0; c < 48; c++) if (!seen.has(c)) unseenCards.push(c);
  const played = trick.map((t) => t.seat);
  const sizes = [0, 1, 2, 3].map((p) => (p === seat ? hand.length : hand.length - (played.includes(p) ? 1 : 0)));
  const bidTeam = teamOf(ctx.bidSeat);
  const myTeam = teamOf(seat);
  const totals = new Map(legal.map((c) => [c, 0]));
  for (let i = 0; i < samples; i++) {
    const world = sampleHands({ seat, hand, unseenCards, sizes, K, rng });
    for (const c of legal) {
      const hands = world.map((h) => h.slice());
      hands[seat].splice(hands[seat].indexOf(c), 1);
      const pts = ctx.cardPts.slice();
      const tw = ctx.teamTricks.slice();
      playOut(hands, [...trick, { seat, card: c }], trump, (seat + 1) % 4, pts, tw);
      // final round score for each team, as the game scores it
      const meld = [0, 1].map((t) => (tw[t] ? ctx.meldTeam[t] : 0));
      const made = meld[bidTeam] + pts[bidTeam] >= ctx.bid;
      const score = [0, 1].map((t) => (t === bidTeam && !made ? 0 : meld[t] + pts[t]));
      totals.set(c, totals.get(c) + score[myTeam] - score[1 - myTeam]);
    }
  }
  let best = legal[0];
  for (const c of legal) if (totals.get(c) > totals.get(best)) best = c;
  return { best, totals };
}
