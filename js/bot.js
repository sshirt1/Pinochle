// Computer player decisions.
import { suitOf, rankOf, pointsOf, teamOf, partnerOf, RA, R10 } from './cards.js';
import { legalCards, trickWinnerIndex } from './rules.js';
import { suggestBid, bestTrump } from './advisor.js';

export function botBid(hand, seat, dealer, bids) {
  const s = suggestBid(hand, seat, dealer, bids);
  return s.action === 'bid' ? { type: 'bid', amount: s.amount } : { type: 'pass' };
}

export function botTrump(hand) {
  return { type: 'trump', suit: bestTrump(hand) };
}

// ctx: { hand, seat, trick, trump, bidSeat, played:Set<cardId>, tricksLeft }
export function botPlay(ctx) {
  const { hand, seat, trick, trump, bidSeat, played } = ctx;
  const legal = legalCards(hand, trick, trump);
  if (legal.length === 1) return legal[0];

  const known = new Set([...played, ...hand, ...trick.map((t) => t.card)]);
  // Number of copies of (s,r) not yet seen anywhere.
  const unseen = (s, r) => {
    let n = 2;
    for (const c of known) if (suitOf(c) === s && rankOf(c) === r) n--;
    return n;
  };
  const isMaster = (c) => {
    const s = suitOf(c);
    for (let r = rankOf(c) + 1; r <= RA; r++) if (unseen(s, r) > 0) return false;
    return true;
  };
  const trumpOut = () => { let n = 0; for (let r = 0; r <= RA; r++) n += unseen(trump, r); return n; };
  const lenOf = (s) => hand.filter((c) => suitOf(c) === s).length;
  const lowest = (cards) => cards.slice().sort((a, b) => pointsOf(a) - pointsOf(b) || rankOf(a) - rankOf(b) || lenOf(suitOf(a)) - lenOf(suitOf(b)))[0];
  const myTeam = teamOf(seat);
  const weBid = teamOf(bidSeat) === myTeam;

  // ---------- leading
  if (trick.length === 0) {
    const trumps = legal.filter((c) => suitOf(c) === trump);
    const side = legal.filter((c) => suitOf(c) !== trump);
    if (weBid && trumps.length && trumpOut() > 0) {
      const masters = trumps.filter(isMaster).sort((a, b) => rankOf(b) - rankOf(a));
      if (masters.length) return masters[0];
    }
    const sideMasters = side.filter(isMaster).sort((a, b) => pointsOf(b) - pointsOf(a));
    if (sideMasters.length) return sideMasters[0];
    if (seat === bidSeat && trumps.length >= 3 && trumpOut() > 0) return lowest(trumps);
    if (side.length) {
      // lead low from the shortest side suit, avoid leading tens/kings
      const sorted = side.slice().sort((a, b) => pointsOf(a) - pointsOf(b) || lenOf(suitOf(a)) - lenOf(suitOf(b)) || rankOf(a) - rankOf(b));
      return sorted[0];
    }
    return lowest(legal);
  }

  // ---------- following
  const wi = trickWinnerIndex(trick, trump);
  const winnerSeat = trick[wi].seat;
  const partnerWinning = winnerSeat === partnerOf(seat);
  const last = trick.length === 3;
  const wouldWin = (c) => trickWinnerIndex([...trick, { seat, card: c }], trump) === trick.length;
  const winners = legal.filter(wouldWin);
  const losers = legal.filter((c) => !wouldWin(c));

  const schmear = (cards) => {
    // biggest points, but keep master aces/trump when possible
    const score = (c) => pointsOf(c) + (rankOf(c) === R10 ? 2 : 0) - (rankOf(c) === RA && isMaster(c) ? 8 : 0) - (suitOf(c) === trump ? 12 : 0);
    return cards.slice().sort((a, b) => score(b) - score(a))[0];
  };

  if (partnerWinning) {
    const partnerCard = trick[wi].card;
    const safe = last || isMaster(partnerCard) || (trick.length === 2 && suitOf(partnerCard) === trump && rankOf(partnerCard) >= R10);
    if (losers.length) return safe ? schmear(losers) : lowest(losers);
    // forced to overtake partner
    return lowest(winners);
  }
  if (winners.length) {
    if (last) {
      const nonTrump = winners.filter((c) => suitOf(c) !== trump);
      if (nonTrump.length) return schmear(nonTrump);
      return lowest(winners);
    }
    const masters = winners.filter(isMaster);
    if (masters.length) {
      // a sure winner; prefer non-trump, then lowest
      const nt = masters.filter((c) => suitOf(c) !== trump);
      return nt.length ? schmear(nt) : masters.sort((a, b) => rankOf(a) - rankOf(b))[0];
    }
    return winners.slice().sort((a, b) => rankOf(a) - rankOf(b))[0];
  }
  return lowest(legal);
}
