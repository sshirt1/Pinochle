// Trick-taking and bidding rules.
import { suitOf, rankOf, pointsOf, teamOf, LAST_TRICK_BONUS } from './cards.js';

export const MIN_BID = 150;
export const BID_STEP = 10;
export const FORCED_DEALER_BID = 170;
// Scores are kept the family way, in tens: each hand's points are divided by 10 and rounded
// to the nearest ten (357 → 36). A game is played to 100, and a match is two games.
export const SCORE_DIVISOR = 10;
export const GAME_TARGET = 100;

// trick: array of {seat, card} in play order.
export function trickWinnerIndex(trick, trump) {
  let w = 0;
  for (let i = 1; i < trick.length; i++) {
    const a = trick[w].card, b = trick[i].card;
    const sa = suitOf(a), sb = suitOf(b);
    if (sb === sa && rankOf(b) > rankOf(a)) w = i; // identical cards: first played wins
    else if (sb === trump && sa !== trump) w = i;
  }
  return w;
}

// The house rules:
//  * Must follow suit.
//  * Must play a card that would win the trick if you can.
//  * If out of the led suit you MUST trump (and over-trump if you can), even if your trump loses.
//  * Otherwise anything.
export function legalCards(hand, trick, trump) {
  if (trick.length === 0) return hand.slice();
  const led = suitOf(trick[0].card);
  const win = trick[trickWinnerIndex(trick, trump)].card;
  const ws = suitOf(win), wr = rankOf(win);
  const inLed = hand.filter((c) => suitOf(c) === led);
  if (inLed.length) {
    if (ws === led) {
      const beat = inLed.filter((c) => rankOf(c) > wr);
      return beat.length ? beat : inLed;
    }
    return inLed; // already trumped: can't win by following, play any of the led suit
  }
  const trumps = hand.filter((c) => suitOf(c) === trump);
  if (trumps.length) {
    if (ws === trump) {
      const over = trumps.filter((c) => rankOf(c) > wr);
      return over.length ? over : trumps;
    }
    return trumps;
  }
  return hand.slice();
}

export function trickPoints(trick) {
  return trick.reduce((a, t) => a + pointsOf(t.card), 0);
}

// Valid bid amounts for a player given the auction so far.
export function minNextBid(highBid) {
  return highBid ? highBid + BID_STEP : MIN_BID;
}

// Round scoring. meld[team], cardPts[team] include the last-trick bonus.
// A team must win at least one trick to keep its meld (tricks[team] = tricks won).
export const toTens = (pts) => Math.round(pts / SCORE_DIVISOR);

export function scoreRound({ bidTeam, bid, meld, cardPts, tricks = [1, 1] }) {
  meld = meld.map((m, t) => (tricks[t] > 0 ? m : 0));
  const made = meld[bidTeam] + cardPts[bidTeam] >= bid;
  const gained = [0, 0];
  for (const t of [0, 1]) {
    if (t === bidTeam && !made) gained[t] = 0;
    else gained[t] = meld[t] + cardPts[t];
  }
  const raw = gained.slice();
  // Scores are kept in tens, rounded to the nearest ten (357 → 36). Making the bid is decided
  // on the exact count above, so rounding up never turns a miss into a make.
  return { made, raw, gained: raw.map(toTens), meldCounted: meld };
}

// Bidding team counts first ("Bidders Out").
export function checkWinner(scores, bidTeam, target = GAME_TARGET) {
  if (scores[bidTeam] >= target) return bidTeam;
  const other = 1 - bidTeam;
  if (scores[other] >= target) return other;
  return null;
}

// A match is two games to 100. Money only changes hands when one team wins both games;
// a 1–1 split is a wash.
export const SERIES_GAMES = 2;
export function seriesOutcome(results) {
  if (results.length < SERIES_GAMES) return null;
  const sweep = results.every((r) => r.winner === results[0].winner);
  return { sweep, winner: sweep ? results[0].winner : null, perPlayer: sweep ? results.reduce((a, r) => a + r.perPlayer, 0) : 0 };
}

// Money: base $1.50 each; bonuses only collected by the team that wins the game.
export function bidBonus(bid) {
  if (bid < 350) return 0;
  return 0.5 * (1 + Math.floor((bid - 350) / 50));
}

export { teamOf, LAST_TRICK_BONUS };
