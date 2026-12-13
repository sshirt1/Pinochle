// Meld calculation, following the family rules document.
//
// Category A (cards can't be reused within the category):
//   Pack (A-10-K-Q-J of trump) 150, Round house (K+Q in every suit) 240,
//   Marriage (K+Q same suit) 20, Royal marriage (K+Q of trump) 40
// Category B: Pinochle (Q♠ + J♦) 40, Double pinochle 140
// Category C: Aces around 100, Kings around 80, Queens around 60, Jacks around 40,
//   Deece (9 of trump) 10 each
// Cards CAN be shared between categories (e.g. Q♠ used in queens around and a pinochle).
//
// When trump is null (during bidding), marriages are valued as plain 20 and no
// pack/deece is counted — exactly how the bidding conventions say to count.

import { countHand, suitOf, rankOf, makeCard, SUIT_NAMES, SUIT_SYMBOLS,
  RA, R10, RK, RQ, RJ, R9, SPADES, DIAMONDS } from './cards.js';

export const MELD_VALUES = {
  pack: 150, roundHouse: 240, marriage: 20, royalMarriage: 40,
  pinochle: 40, doublePinochle: 140,
  aces: 100, kings: 80, queens: 60, jacks: 40, deece: 10,
};

// Pick concrete card ids from the hand for display purposes.
function picker(hand) {
  const used = new Map(); // category -> Set of card ids used
  return (cat, s, r) => {
    if (!used.has(cat)) used.set(cat, new Set());
    const u = used.get(cat);
    for (const c of hand) {
      if (suitOf(c) === s && rankOf(c) === r && !u.has(c)) { u.add(c); return c; }
    }
    return makeCard(s, r); // should not happen
  };
}

export function calcMeld(hand, trump = null) {
  const c = countHand(hand);
  const melds = [];
  const pick = picker(hand);

  // ---- Category A: search packs / round houses / marriages for the best total
  let best = { value: -1 };
  const maxPacks = trump === null ? 0 : Math.min(c[trump][RA], c[trump][R10], c[trump][RK], c[trump][RQ], c[trump][RJ]);
  for (let p = 0; p <= maxPacks; p++) {
    const kq = [0, 1, 2, 3].map((s) => {
      const used = s === trump ? p : 0;
      return Math.min(c[s][RK] - used, c[s][RQ] - used);
    });
    const maxRH = Math.min(...kq);
    for (let rh = 0; rh <= maxRH; rh++) {
      let value = p * MELD_VALUES.pack + rh * MELD_VALUES.roundHouse;
      const marriages = kq.map((n) => n - rh);
      marriages.forEach((n, s) => {
        value += n * (s === trump ? MELD_VALUES.royalMarriage : MELD_VALUES.marriage);
      });
      if (value > best.value) best = { value, p, rh, marriages };
    }
  }
  for (let i = 0; i < best.p; i++) {
    melds.push({ key: 'pack', cat: 'A', name: `Pack (${SUIT_NAMES[trump]})`, points: MELD_VALUES.pack,
      cards: [RA, R10, RK, RQ, RJ].map((r) => pick('A', trump, r)) });
  }
  for (let i = 0; i < best.rh; i++) {
    melds.push({ key: 'roundHouse', cat: 'A', name: 'Round house', points: MELD_VALUES.roundHouse,
      cards: [0, 1, 2, 3].flatMap((s) => [pick('A', s, RK), pick('A', s, RQ)]) });
  }
  best.marriages.forEach((n, s) => {
    for (let i = 0; i < n; i++) {
      const royal = s === trump;
      melds.push({ key: royal ? 'royalMarriage' : 'marriage', cat: 'A',
        name: `${royal ? 'Royal marriage' : 'Marriage'} ${SUIT_SYMBOLS[s]}`,
        points: royal ? MELD_VALUES.royalMarriage : MELD_VALUES.marriage,
        cards: [pick('A', s, RK), pick('A', s, RQ)] });
    }
  });

  // ---- Category B: pinochle
  const pin = Math.min(c[SPADES][RQ], c[DIAMONDS][RJ]);
  if (pin === 2) {
    melds.push({ key: 'doublePinochle', cat: 'B', name: 'Double pinochle', points: MELD_VALUES.doublePinochle,
      cards: [pick('B', SPADES, RQ), pick('B', SPADES, RQ), pick('B', DIAMONDS, RJ), pick('B', DIAMONDS, RJ)] });
  } else if (pin === 1) {
    melds.push({ key: 'pinochle', cat: 'B', name: 'Pinochle', points: MELD_VALUES.pinochle,
      cards: [pick('B', SPADES, RQ), pick('B', DIAMONDS, RJ)] });
  }

  // ---- Category C: around sets + deeces
  const arounds = [[RA, 'aces', 'Aces around'], [RK, 'kings', 'Kings around'], [RQ, 'queens', 'Queens around'], [RJ, 'jacks', 'Jacks around']];
  for (const [r, key, name] of arounds) {
    const n = Math.min(c[0][r], c[1][r], c[2][r], c[3][r]);
    for (let i = 0; i < n; i++) {
      melds.push({ key, cat: 'C', name: n === 2 ? `${name} (×2)` : name, points: MELD_VALUES[key],
        cards: [0, 1, 2, 3].map((s) => pick('C' + key, s, r)) });
    }
  }
  if (trump !== null) {
    for (let i = 0; i < c[trump][R9]; i++) {
      melds.push({ key: 'deece', cat: 'C', name: `Deece (9${SUIT_SYMBOLS[trump]})`, points: MELD_VALUES.deece,
        cards: [pick('D', trump, R9)] });
    }
  }

  const total = melds.reduce((a, m) => a + m.points, 0);
  const cards = [...new Set(melds.flatMap((m) => m.cards))];
  return { total, melds, cards };
}

export function countAces(hand) {
  return hand.filter((c) => rankOf(c) === RA).length;
}

// "Contributable points" from the bidding conventions: meld (marriages as plain 20) + 20 per ace.
export function contribution(hand) {
  const m = calcMeld(hand, null);
  const aces = countAces(hand);
  return { meld: m.total, aces, value: m.total + aces * 20, melds: m.melds };
}
