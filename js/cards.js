// Card model for a 48-card pinochle deck (A, 10, K, Q, J, 9 — two of each, four suits).
// Card id = suit*12 + rank*2 + copy.  rank index is trick strength: 0=9 ... 5=A.

export const SUITS = ['S', 'H', 'C', 'D'];
export const SUIT_NAMES = ['Spades', 'Hearts', 'Clubs', 'Diamonds'];
export const SUIT_SYMBOLS = ['♠', '♥', '♣', '♦'];
export const RANKS = ['9', 'J', 'Q', 'K', '10', 'A'];
export const RANK_NAMES = ['Nine', 'Jack', 'Queen', 'King', 'Ten', 'Ace'];
export const R9 = 0, RJ = 1, RQ = 2, RK = 3, R10 = 4, RA = 5;
export const SPADES = 0, HEARTS = 1, CLUBS = 2, DIAMONDS = 3;
// Counting points per rank: 9=0, J=2, Q=3, K=4, 10=10, A=11
export const CARD_POINTS = [0, 2, 3, 4, 10, 11];
export const LAST_TRICK_BONUS = 10;

export const suitOf = (c) => Math.floor(c / 12);
export const rankOf = (c) => Math.floor((c % 12) / 2);
export const pointsOf = (c) => CARD_POINTS[rankOf(c)];
export const makeCard = (s, r, copy = 0) => s * 12 + r * 2 + copy;
export const isRed = (s) => s === HEARTS || s === DIAMONDS;

export function cardLabel(c) {
  return RANKS[rankOf(c)] + SUIT_SYMBOLS[suitOf(c)];
}
export function cardName(c) {
  return `${RANK_NAMES[rankOf(c)]} of ${SUIT_NAMES[suitOf(c)]}`;
}

export function newDeck() {
  return Array.from({ length: 48 }, (_, i) => i);
}

export function shuffle(arr, rng = Math.random) {
  const a = arr.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

// Deal three at a time, starting left of the dealer.
export function deal(dealer, rng = Math.random) {
  const deck = shuffle(newDeck(), rng);
  const hands = [[], [], [], []];
  let k = 0;
  for (let round = 0; round < 4; round++) {
    for (let i = 1; i <= 4; i++) {
      const seat = (dealer + i) % 4;
      for (let j = 0; j < 3; j++) hands[seat].push(deck[k++]);
    }
  }
  return hands;
}

// counts[suit][rank]
export function countHand(hand) {
  const c = [0, 1, 2, 3].map(() => [0, 0, 0, 0, 0, 0]);
  for (const card of hand) c[suitOf(card)][rankOf(card)]++;
  return c;
}

// Sort for display: trump first (if known), alternating colors, high to low.
export function sortHand(hand, trump = null) {
  const baseOrder = [SPADES, HEARTS, CLUBS, DIAMONDS];
  let order = baseOrder;
  if (trump !== null && trump !== undefined) {
    // put trump first, keep colors alternating where possible
    const rest = baseOrder.filter((s) => s !== trump);
    const red = rest.filter(isRed), black = rest.filter((s) => !isRed(s));
    const alt = [];
    let useRed = !isRed(trump);
    while (red.length || black.length) {
      if (useRed && red.length) alt.push(red.shift());
      else if (!useRed && black.length) alt.push(black.shift());
      else alt.push((red.length ? red : black).shift());
      useRed = !useRed;
    }
    order = [trump, ...alt];
  }
  const pos = (s) => order.indexOf(s);
  return hand.slice().sort((a, b) => pos(suitOf(a)) - pos(suitOf(b)) || rankOf(b) - rankOf(a) || a - b);
}

export const teamOf = (seat) => seat % 2;
export const partnerOf = (seat) => (seat + 2) % 4;
