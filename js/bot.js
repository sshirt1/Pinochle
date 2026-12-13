// Computer player decisions.
//
// The card player keeps track of what a careful human would remember:
//   * every card played, and every card shown in meld (and who holds it),
//   * who is out of a suit (didn't follow) and out of trump (didn't trump when void),
//   * the "must beat" rule: if someone followed suit without beating, they hold nothing higher.
import { suitOf, rankOf, pointsOf, teamOf, partnerOf, RA, R10 } from './cards.js';
import { legalCards, trickWinnerIndex } from './rules.js';
import { suggestBid, bestTrump } from './advisor.js';
import { pimcChoose } from './pimc.js';

// How many imagined deals the look-ahead plays out per decision. In head-to-head tests,
// 200 scored ~2.5 card points a hand more than 40 and takes well under 0.1 s.
const DEFAULT_SAMPLES = 200;

export function botBid(hand, seat, dealer, bids, opts = {}) {
  const s = suggestBid(hand, seat, dealer, bids, opts);
  return s.action === 'bid' ? { type: 'bid', amount: s.amount } : { type: 'pass' };
}

export function botTrump(hand) {
  return { type: 'trump', suit: bestTrump(hand) };
}

// ------------------------------------------------------------------ knowledge
function buildKnowledge({ hand, seat, trick, trump, played, tricks = [], melds = null }) {
  const unseen = [0, 1, 2, 3].map(() => [2, 2, 2, 2, 2, 2]);
  const see = (c) => { unseen[suitOf(c)][rankOf(c)]--; };
  for (const c of played) see(c);
  for (const c of hand) see(c);
  for (const t of trick) see(t.card);

  const void_ = [0, 1, 2, 3].map(() => [false, false, false, false]);
  const maxRank = [0, 1, 2, 3].map(() => [RA, RA, RA, RA]);
  const learn = (tr) => {
    for (let i = 1; i < tr.length; i++) {
      const sofar = tr.slice(0, i);
      const led = suitOf(sofar[0].card);
      const win = sofar[trickWinnerIndex(sofar, trump)].card;
      const { seat: p, card } = tr[i];
      const cs = suitOf(card);
      const beat = trickWinnerIndex(tr.slice(0, i + 1), trump) === i;
      if (cs !== led) {
        void_[p][led] = true;
        if (cs !== trump) void_[p][trump] = true;
        else if (!beat && suitOf(win) === trump) maxRank[p][trump] = Math.min(maxRank[p][trump], rankOf(win));
      } else if (!beat && suitOf(win) === led) {
        maxRank[p][led] = Math.min(maxRank[p][led], rankOf(win));
      }
    }
  };
  for (const tr of tricks) learn(tr);
  learn(trick);

  // Meld cards still in someone's hand are known exactly.
  const known = [new Set(), new Set(), new Set(), new Set()];
  const playedSet = new Set([...played, ...trick.map((t) => t.card)]);
  if (melds) {
    melds.forEach((m, p) => {
      if (p === seat || !m) return;
      for (const c of m.cards || m.melds.flatMap((x) => x.cards)) if (!playedSet.has(c)) known[p].add(c);
    });
  }
  const knownHas = (p, s, r) => [...known[p]].some((c) => suitOf(c) === s && rankOf(c) === r);

  // Could player p hold a card of suit s, rank r?
  const mayHold = (p, s, r) => {
    if (p === seat) return hand.some((c) => suitOf(c) === s && rankOf(c) === r);
    if (knownHas(p, s, r)) return true;
    if (unseen[s][r] <= 0 || void_[p][s] || r > maxRank[p][s]) return false;
    // all unseen copies accounted for in other players' known meld?
    let knownElsewhere = 0;
    for (let q = 0; q < 4; q++) if (q !== p && q !== seat) for (const c of known[q]) if (suitOf(c) === s && rankOf(c) === r) knownElsewhere++;
    return unseen[s][r] - knownElsewhere > 0;
  };
  const mayHoldAbove = (p, s, r) => { for (let x = r + 1; x <= RA; x++) if (mayHold(p, s, x)) return true; return false; };
  const mayHaveSuit = (p, s) => { for (let x = 0; x <= RA; x++) if (mayHold(p, s, x)) return true; return false; };
  return { unseen, void_, maxRank, known, mayHold, mayHoldAbove, mayHaveSuit };
}

// ------------------------------------------------------------------ play
// ctx: { hand, seat, trick, trump, bidSeat, played:Set, tricks:[[{seat,card}]], melds }
export function botPlay(ctx) {
  const legal = legalCards(ctx.hand, ctx.trick, ctx.trump);
  if (legal.length === 1) return legal[0];
  const K = buildKnowledge({ ...ctx, played: [...ctx.played] });
  const h = heuristicPlay(ctx, legal, K);
  if (ctx.bid === undefined || ctx.samples === 0) return h;
  const { best, totals } = pimcChoose(ctx, K, { samples: ctx.samples || DEFAULT_SAMPLES });
  const n = ctx.samples || DEFAULT_SAMPLES;
  // only overrule the heuristic when the simulations clearly prefer another card
  if (!(totals.get(best) - totals.get(h) > n * (ctx.margin ?? 3))) return h;
  // The simulations see every hand, so they undervalue holding on to a winner. Never let them
  // throw a side-suit ace onto a trick that already has the same ace in it when the heuristic kept it.
  const wastedAce = suitOf(best) !== ctx.trump && rankOf(best) === RA
    && ctx.trick.some((t) => t.card !== best && suitOf(t.card) === suitOf(best) && rankOf(t.card) === RA);
  return wastedAce ? h : best;
}

function heuristicPlay(ctx, legal, K) {
  const { hand, seat, trick, trump, bidSeat } = ctx;

  const partner = partnerOf(seat);
  const opps = [(seat + 1) % 4, (seat + 3) % 4];
  const myTeam = teamOf(seat);
  const weBid = teamOf(bidSeat) === myTeam;
  const lenOf = (s) => hand.filter((c) => suitOf(c) === s).length;
  const isMaster = (c, among = opps) => among.every((p) => !K.mayHoldAbove(p, suitOf(c), rankOf(c)));
  const canRuff = (p, s) => s !== trump && !K.mayHaveSuit(p, s) && K.mayHaveSuit(p, trump);
  const oppsHaveTrump = opps.some((p) => K.mayHaveSuit(p, trump));

  // Would the card `card` played now by `who` still be winning after `later` players act?
  const holds = (tr, later) => {
    const wi = trickWinnerIndex(tr, trump);
    const w = tr[wi].card, ws = suitOf(w), wr = rankOf(w);
    const led = suitOf(tr[0].card);
    return later.every((p) => {
      if (teamOf(p) === teamOf(tr[wi].seat)) return true;
      if (K.mayHaveSuit(p, led)) {
        // they must follow; they beat it only if the winner is in the led suit and they hold higher
        return !(ws === led && K.mayHoldAbove(p, led, wr));
      }
      if (!K.mayHaveSuit(p, trump)) return true;
      return ws === trump ? !K.mayHoldAbove(p, trump, wr) : false;
    });
  };
  const laterSeats = [];
  for (let i = trick.length + 1; i < 4; i++) laterSeats.push((seat + i - trick.length) % 4);

  const lowest = (cards) => cards.slice().sort((a, b) => discardCost(a) - discardCost(b))[0];
  // Cost of throwing a card away: points lost, plus keep winners, plus prefer emptying short suits.
  function discardCost(c) {
    const s = suitOf(c);
    let cost = pointsOf(c) * 2;
    if (isMaster(c)) cost += 25;
    if (s === trump) cost += 30 + rankOf(c) * 3;
    cost += lenOf(s) * 1.5; // short suits first (to get void for ruffing)
    return cost;
  }
  // Give partner points when they're winning, but keep cards that will win a trick of their own
  // later: a top card in a side suit that the opponents can't trump yet ("don't put an ace on an ace").
  const keeper = (c) => suitOf(c) !== trump && isMaster(c) && !opps.some((p) => canRuff(p, suitOf(c)));
  const schmear = (cards) => {
    const score = (c) => pointsOf(c) * 2 + (rankOf(c) === R10 ? 4 : 0)
      - (rankOf(c) === RA && isMaster(c) ? 18 : 0) - (keeper(c) ? 30 : 0) - (suitOf(c) === trump ? 25 + rankOf(c) * 3 : 0);
    return cards.slice().sort((a, b) => score(b) - score(a))[0];
  };

  // ---------------- leading
  if (trick.length === 0) {
    const trumps = legal.filter((c) => suitOf(c) === trump);
    const side = legal.filter((c) => suitOf(c) !== trump);
    const safeSide = side.filter((c) => isMaster(c) && !opps.some((p) => canRuff(p, suitOf(c))));

    if (weBid && trumps.length && oppsHaveTrump) {
      const masters = trumps.filter((c) => isMaster(c)).sort((a, b) => rankOf(b) - rankOf(a));
      if (masters.length) return masters[0];
      // bidder keeps pulling trump with length
      if (seat === bidSeat && trumps.length >= 3) return trumps.slice().sort((a, b) => rankOf(a) - rankOf(b))[0];
    }
    if (safeSide.length) return safeSide.sort((a, b) => pointsOf(b) - pointsOf(a))[0];
    // give partner a ruff: lead low in a suit partner is out of (and can trump) and the next opponent isn't
    const ruffSuits = [0, 1, 2, 3].filter((s) => s !== trump && lenOf(s) && canRuff(partner, s) && !canRuff(opps[0], s));
    if (ruffSuits.length) return lowest(side.filter((c) => ruffSuits.includes(suitOf(c))));
    // a master that might get trumped is still usually worth cashing for the bidding side early
    const masters = side.filter((c) => isMaster(c));
    if (masters.length && (weBid || !oppsHaveTrump)) return masters.sort((a, b) => pointsOf(b) - pointsOf(a))[0];
    if (side.length) {
      // avoid suits opponents can ruff; lead low from short suits; don't lead tens/kings into aces
      const cost = (c) => discardCost(c) + (opps.some((p) => canRuff(p, suitOf(c))) ? 15 : 0)
        + (opps.some((p) => K.mayHoldAbove(p, suitOf(c), rankOf(c))) ? pointsOf(c) * 2 : 0)
        - (K.mayHaveSuit(partner, suitOf(c)) && !isMaster(lowestOfSuit(suitOf(c)), [partner]) ? 4 : 0);
      return side.slice().sort((a, b) => cost(a) - cost(b))[0];
    }
    return trumps.slice().sort((a, b) => rankOf(a) - rankOf(b))[0];
  }
  function lowestOfSuit(s) { return hand.filter((c) => suitOf(c) === s).sort((a, b) => rankOf(a) - rankOf(b))[0]; }

  // ---------------- following
  const wi = trickWinnerIndex(trick, trump);
  const partnerWinning = trick[wi].seat === partner;
  const withMe = (c) => [...trick, { seat, card: c }];
  const winners = legal.filter((c) => trickWinnerIndex(withMe(c), trump) === trick.length);
  const losers = legal.filter((c) => !winners.includes(c));
  const partnerSafe = partnerWinning && holds(trick, laterSeats);
  const partnerStillToPlay = laterSeats.includes(partner);

  if (partnerWinning) {
    if (losers.length) return partnerSafe ? schmear(losers) : lowest(losers);
    // forced to overtake partner: take it with something that holds, else cheapest
    const holding = winners.filter((c) => holds(withMe(c), laterSeats));
    return holding.length ? schmear(holding) : winners.slice().sort((a, b) => rankOf(a) - rankOf(b))[0];
  }
  if (winners.length) {
    const holding = winners.filter((c) => holds(withMe(c), laterSeats));
    if (holding.length) {
      const nonTrump = holding.filter((c) => suitOf(c) !== trump);
      if (nonTrump.length) return schmear(nonTrump);
      return holding.slice().sort((a, b) => rankOf(a) - rankOf(b))[0];
    }
    // can't guarantee: if the trick is cheap and partner plays after, duck when allowed
    if (losers.length && partnerStillToPlay) return lowest(losers);
    return winners.slice().sort((a, b) => rankOf(a) - rankOf(b) || pointsOf(a) - pointsOf(b))[0];
  }
  // can't win. If partner plays later and might take it, give a little less freely
  if (partnerStillToPlay) {
    const ledSuit = suitOf(trick[0].card);
    const partnerCouldWin = K.mayHoldAbove(partner, suitOf(trick[wi].card), rankOf(trick[wi].card)) || canRuff(partner, ledSuit);
    if (partnerCouldWin && laterSeats.indexOf(partner) === laterSeats.length - 1) {
      // partner is last and probably wins: a modest count card is reasonable, but keep it cheap
      return lowest(legal);
    }
  }
  return lowest(legal);
}
