// Hand evaluation and bid suggestions using the family's bidding conventions.
//
// Bidding goes around ONCE, starting left of the dealer:
//   position 0 = left of dealer   -> signals to partner (position 2)
//   position 1 = dealer's partner -> signals to dealer; may make a 170 "saving bid"
//   position 2 = right of dealer  -> bids to win, using partner's signal
//   position 3 = dealer           -> bids last; forced to take it at 170 if all pass
import { countHand, suitOf, rankOf, SUIT_NAMES, SUIT_SYMBOLS, RA, R10, RK, RQ, RJ, partnerOf } from './cards.js';
import { calcMeld, contribution } from './meld.js';
import { MIN_BID, FORCED_DEALER_BID } from './rules.js';

const floor10 = (x) => Math.floor(x / 10) * 10;
const fmtSuit = (s) => `${SUIT_SYMBOLS[s]} ${SUIT_NAMES[s]}`;

// Estimate how many points (meld + cards) your team takes if suit s is trump,
// counting your hand only (partner assumed average / "worth nothing extra").
export function evaluateSuit(hand, s) {
  const c = countHand(hand);
  const len = c[s].reduce((a, b) => a + b, 0);
  const trumpAces = c[s][RA], trumpTens = c[s][R10];
  let sideAces = 0, voids = 0;
  for (let t = 0; t < 4; t++) {
    if (t === s) continue;
    sideAces += c[t][RA];
    if (c[t].every((n) => n === 0)) voids++;
  }
  const meld = calcMeld(hand, s).total;
  // Card points your team takes with s as trump (partner assumed average, partner's aces not
  // included). Coefficients fitted from thousands of simulated hands played by the computer players.
  let sideTens = 0, singles = 0;
  for (let t = 0; t < 4; t++) {
    if (t === s) continue;
    sideTens += c[t][R10];
    if (c[t].reduce((a, b) => a + b, 0) === 1) singles++;
  }
  let tricks = -9 + 13.3 * len + 20.7 * trumpAces + 7.8 * trumpTens + 2.3 * c[s][RK]
    + 19 * sideAces + 2.7 * sideTens + 15.5 * voids + 4.3 * singles;
  tricks = Math.round(Math.max(20, Math.min(240, tricks)));
  return { suit: s, len, trumpAces, trumpTens, sideAces, meld, tricks, total: meld + tricks };
}

export function evaluateHand(hand) {
  const suits = [0, 1, 2, 3].map((s) => evaluateSuit(hand, s));
  const best = suits.reduce((a, b) => (b.total > a.total ? b : a));
  const c = countHand(hand);
  const strongSuits = [0, 1, 2, 3].filter((s) => c[s].reduce((a, b) => a + b, 0) >= 5 && c[s][RA] > 0);
  const contrib = contribution(hand);
  const acesAround = [0, 1, 2, 3].every((s) => c[s][RA] > 0);
  const packSuits = [0, 1, 2, 3].filter((s) => [RA, R10, RK, RQ, RJ].every((r) => c[s][r] > 0));
  return { suits, best, strongSuits, biddable: strongSuits.length > 0, contrib, acesAround, packSuits };
}

export function bidPosition(seat, dealer) {
  return (seat - dealer + 3) % 4; // left of dealer = 0 ... dealer = 3
}

// What does a partner's bid (as one of the first two bidders) tell us?
export function readPartnerBid(amount, { partnerPos, firstBidderPassed, priorHigh }) {
  if (amount === null || amount === undefined) {
    return { type: 'pass', contrib: 20, text: 'Partner passed — they have under 80 in meld + aces, so count on them for very little (~20).' };
  }
  if (partnerPos >= 2) {
    return { type: 'bid', contrib: 20, text: `Partner bid ${amount} (not a signal — they bid to win).` };
  }
  const forced = priorHigh && priorHigh >= amount - 20 && partnerPos === 1;
  const note = forced ? ` (They had to bid over ${priorHigh}, so this may be their signal plus 20.)` : '';
  const T = {
    150: ['partner', 90, 'opener: about 80–100 points of meld + aces for you'],
    160: ['partner', 130, 'about 120–140 points of meld + aces for you'],
    170: ['selfish', 30, partnerPos === 1 && firstBidderPassed
      ? 'a 170 saving bid — a borderline hand, protecting you from being stuck at 170'
      : 'selfish 170: a playable hand, but little (under 60) to contribute to you'],
    180: ['partner', 170, 'about 160–180 points of meld + aces for you'],
    190: ['selfish', 30, 'selfish 190: a good trump hand, less than 60 to contribute to you'],
    200: ['partner', 210, 'about 200–220 points of meld + aces for you'],
    210: ['option', 60, 'option bid: a strong bidding hand AND at least 60 for you'],
    220: ['partner', 180, 'aces around (an ace in every suit) — about 180 for you'],
    230: ['selfish', 40, 'selfish 230: a very strong trump hand, under 60 to contribute'],
    240: ['partner', 210, 'big meld — roughly 180–240 points for you'],
    250: ['option', 180, 'option bid: aces around AND a strong suit'],
    260: ['partner', 260, 'about 260 in meld (usually a round house)'],
    270: ['option', 170, 'they hold a pack — a strong suit with lots of meld'],
  };
  const e = T[amount];
  if (!e) return { type: 'selfish', contrib: 30, text: `Partner bid ${amount} — a strong hand they want to play.${note}` };
  return { type: e[0], contrib: e[1], text: `Partner bid ${amount}: ${e[2]}.${note}` };
}

// The convention a first/second bidder would like to make (ignoring the current high bid).
function conventionBid(ev, pos, firstBidderPassed) {
  const C = ev.contrib.value;
  const best = ev.best;
  const reasons = [];
  const strong = ev.strongSuits.map(fmtSuit).join(', ');
  if (best.total >= 350) {
    return { amount: 350, type: 'selfish', reasons: [`Your hand alone projects about ${best.total} in ${fmtSuit(best.suit)} — 350 earns the bonus money.`] };
  }
  if (ev.packSuits.length) {
    return { amount: 270, type: 'option', reasons: [`You hold a pack in ${ev.packSuits.map(fmtSuit).join(', ')} — "if you have a pack, you bid 270. That's the end of the discussion."`] };
  }
  if (ev.acesAround && ev.biddable) {
    return { amount: 250, type: 'option', reasons: ['Aces around plus a strong suit (5+ cards with an ace) → option bid 250.', `Strong suit: ${strong}.`] };
  }
  if (ev.acesAround) {
    return { amount: 220, type: 'partner', reasons: ['An ace in every suit → 220 tells partner "aces around" (worth ~180 to them).'] };
  }
  if (ev.biddable && C >= 60) {
    return { amount: 210, type: 'option', reasons: [`Strong suit (${strong}) and ${C} contributable points (≥ 60) → option bid 210.`] };
  }
  if (C >= 80) {
    let amount, range;
    if (C >= 260) { amount = 260; range = '260+'; }
    else if (C >= 240) { amount = 240; range = '240'; }
    else if (C >= 200) { amount = 200; range = '200–220'; }
    else if (C >= 160) { amount = 180; range = '160–180'; }
    else if (C >= 120) { amount = 160; range = '120–140'; }
    else { amount = 150; range = '80–100'; }
    reasons.push(`You have ${C} contributable points (${range} range) but no strong trump suit → partner bid ${amount}.`);
    return { amount, type: 'partner', reasons };
  }
  if (ev.biddable) {
    const est = best.total;
    if (est >= 230) return { amount: 230, type: 'selfish', reasons: [`Strong ${fmtSuit(best.suit)} (projects ~${est}) but only ${C} for partner → selfish 230.`] };
    if (est >= 190) return { amount: 190, type: 'selfish', reasons: [`Good ${fmtSuit(best.suit)} trump hand (projects ~${est}) with under 60 for partner → selfish 190.`] };
    if (est >= 165) return { amount: 170, type: 'selfish', reasons: [`Playable ${fmtSuit(best.suit)} hand (projects ~${est}) with little for partner → selfish 170.`] };
  }
  if (pos === 1 && firstBidderPassed && (best.total >= 160 || C >= 60)) {
    return { amount: 170, type: 'saving', reasons: [
      'Left of dealer passed. If everyone passes, your partner (the dealer) is stuck at 170.',
      `Your hand is above average (best suit projects ~${best.total}, ${C} contributable), so a 170 saving bid protects the dealer.`] };
  }
  return { amount: null, type: 'pass', reasons: [`Only ${C} contributable points (meld + 20 per ace) — under the 80 needed to open — and no strong suit (5+ cards with an ace). Pass.`] };
}

// Main entry: suggestion for `seat` given the auction so far.
// bids: array of {seat, amount|null} in order.
export function suggestBid(hand, seat, dealer, bids, opts = {}) {
  const ev = evaluateHand(hand);
  const pos = bidPosition(seat, dealer);
  const high = bids.reduce((m, b) => (b.amount && b.amount > (m?.amount || 0) ? b : m), null);
  const highBid = high ? high.amount : null;
  const minLegal = highBid ? highBid + 10 : (pos === 3 ? FORCED_DEALER_BID : MIN_BID);
  const firstBidderPassed = bids.length > 0 && bids[0].amount === null;
  const best = ev.best;
  const out = { pos, ev, highBid, minLegal, reasons: [], partnerRead: null };

  if (pos <= 1) {
    const conv = conventionBid(ev, pos, firstBidderPassed);
    out.convention = conv;
    out.reasons.push(...conv.reasons);
    if (conv.amount === null) return { ...out, action: 'pass', amount: null, title: 'Pass' };
    let amount = conv.amount;
    if (highBid && amount <= highBid) {
      if (conv.amount === 220 && highBid >= 220 && highBid < 250) amount = 250;
      else amount = highBid + 20;
      out.reasons.push(`The bid is already ${highBid}, so convention says jump 20 over it: ${amount}${conv.amount === 220 && amount === 250 ? ' (aces around → 250 when 220 is taken)' : ''}.`);
      // don't make a wildly unsafe bid just to signal
      const ceiling = floor10(best.total + 40);
      if (conv.type === 'saving' || amount > Math.max(ceiling, conv.amount + 40)) {
        out.reasons.push(`That is too rich for this hand (comfortable up to ~${ceiling}). Pass and let your partner bid.`);
        return { ...out, action: 'pass', amount: null, title: 'Pass' };
      }
    }
    // A signal is still a real bid: if everyone passes you have to make it.
    const bo = biddersOut(seat, opts);
    const alone = best.total + 30 + (bo ? 20 : 0); // your hand + an average partner
    if (amount > alone + 10) {
      if (conv.type === 'selfish' || conv.type === 'option' || conv.type === 'saving') {
        const lower = [230, 190, 170].find((x) => x < amount && x <= alone + 10 && (!highBid || x > highBid));
        if (lower && conv.type !== 'saving') {
          out.reasons.push(`But ${amount} is more than this hand makes on its own (~${alone}) if everyone passes — bid the selfish ${lower} instead.`);
          return { ...out, action: 'bid', amount: lower, title: `Selfish bid: ${lower}` };
        }
        out.reasons.push(`But if everyone passes you'd have to make ${amount}, and this hand projects only ~${alone}. Too risky — pass.`);
        return { ...out, action: 'pass', amount: null, title: 'Pass' };
      }
      if (amount > alone + 40) {
        out.reasons.push(`Careful: if everyone passes you must make ${amount}; your hand projects ~${alone}. Pass unless you trust your partner to take it over.`);
        return { ...out, action: 'pass', amount: null, title: 'Pass' };
      }
    }
    if (bo) out.reasons.push(bo);
    if (pos === 1 && (amount === 150 || amount === 160) && ev.contrib.value < 80) {
      return { ...out, action: 'pass', amount: null, title: 'Pass' };
    }
    const label = { partner: 'Partner bid', selfish: 'Selfish bid', option: 'Option bid', saving: 'Saving bid' }[conv.type];
    return { ...out, action: 'bid', amount, title: `${label}: ${amount}` };
  }

  // Third and fourth bidders: bid to win using partner's signal.
  const partner = partnerOf(seat);
  const pb = bids.find((b) => b.seat === partner);
  const partnerPos = bidPosition(partner, dealer);
  const priorHigh = bids.filter((b) => bids.indexOf(b) < bids.indexOf(pb) && b.amount).reduce((m, b) => Math.max(m, b.amount), 0);
  const read = readPartnerBid(pb ? pb.amount : null, { partnerPos, firstBidderPassed, priorHigh });
  out.partnerRead = read;
  out.reasons.push(read.text);
  let margin = 20 + (read.contrib >= 150 ? 20 : 0); // big partner signals are ranges — be a bit careful
  const bo = biddersOut(seat, opts);
  if (bo) { margin -= 20; out.reasons.push(bo); }
  const myMax = floor10(best.total + read.contrib - margin);
  out.myMax = myMax;
  out.reasons.push(`Your best trump is ${fmtSuit(best.suit)}: about ${best.meld} meld + ${best.tricks} in cards ≈ ${best.total}. With partner's ~${read.contrib}, you can safely go to about ${myMax}.`);

  const partnerHolds = high && high.seat === partner;
  if (pos === 3 && !high) {
    const amount = myMax >= 350 ? 350 : FORCED_DEALER_BID;
    out.reasons.push(`Nobody bid, so as dealer you must take it for at least ${FORCED_DEALER_BID}.`);
    return { ...out, action: 'bid', amount, title: `Forced: ${amount}` };
  }
  if (partnerHolds) {
    if (read.type === 'partner' && ev.biddable && myMax >= minLegal) {
      out.reasons.push(`Partner's ${highBid} was a signal (no trump suit of their own). You have a strong ${fmtSuit(best.suit)} — take the bid so you pick trump.`);
      const amount = outbidAmount(out, pos, minLegal, myMax, bo);
      return { ...out, action: 'bid', amount, title: `Bid ${amount}` };
    }
    if (read.type !== 'partner' && ev.biddable && best.total - 20 >= minLegal) {
      out.reasons.push(`Partner wants to play it, but your own ${fmtSuit(best.suit)} hand is clearly stronger — overbid them.`);
      return { ...out, action: 'bid', amount: minLegal, title: `Bid ${minLegal}` };
    }
    out.reasons.push(`Your partner already holds the bid at ${highBid}. No need to outbid them — pass and let them play it.`);
    return { ...out, action: 'pass', amount: null, title: 'Pass (partner has it)' };
  }
  if (myMax >= minLegal) {
    const amount = outbidAmount(out, pos, minLegal, myMax, bo);
    return { ...out, action: 'bid', amount, title: `Bid ${amount}` };
  }
  out.reasons.push(highBid ? `${minLegal} is more than your hand supports (~${myMax}). Pass.` : `Not enough to open (~${myMax}). Pass.`);
  return { ...out, action: 'pass', amount: null, title: 'Pass' };
}

// How much to bid when you want the contract. As dealer you bid last, so the minimum wins it.
// Third to bid, the dealer (an opponent) still gets a turn: a minimum raise just invites them
// to take it cheaply. Bid up to what your team can make so they have to pay to take it —
// and when the game is on the line (bidders out), stretch all the way.
export const TUNING = { thirdSeatJump: 'auto', biddersOutJump: 'max' };
function outbidAmount(out, pos, minLegal, myMax, bo) {
  if (myMax >= 350 && minLegal <= 350) { out.reasons.push('You project 350+ — go for the bonus money.'); return 350; }
  if (pos !== 2) { out.reasons.push(`You bid last — ${minLegal} is enough to win the auction.`); return minLegal; }
  const t = TUNING.thirdSeatJump;
  let amount;
  const tb = TUNING.biddersOutJump;
  if (t === 'min') amount = minLegal;
  else if (bo) amount = tb === 'max' ? myMax : tb === 'min' ? minLegal : myMax - tb;
  else if (t === 'max') amount = myMax;
  else amount = typeof t === 'number' ? Math.min(myMax, Math.max(minLegal, myMax - t)) : Math.min(myMax, Math.max(minLegal, myMax - THIRD_SEAT_CUSHION));
  amount = Math.max(minLegal, Math.floor(amount / 10) * 10);
  if (bo) out.reasons.push(`The dealer bids after you, and with bidders out losing the bid can lose the game. Bid your full ${amount} so they can only take it by overreaching.`);
  else if (amount > minLegal) out.reasons.push(`The dealer bids after you, so ${minLegal} would let them take it cheaply. Bid ${amount} (your team can make about ${myMax}) so they have to pay to take it.`);
  else out.reasons.push(`The dealer bids after you. ${minLegal} is as high as this hand goes.`);
  return amount;
}
const THIRD_SEAT_CUSHION = 40;

// Near the end of the game the bid is worth more: the bidding team counts first.
function biddersOut(seat, { scores, target = 100 } = {}) {
  if (!scores) return null;
  const us = scores[seat % 2], them = scores[1 - (seat % 2)];
  const near = (x, frac) => x >= target - target * frac; // e.g. within 25 of 100
  if (near(us, 0.25) && near(them, 0.25)) return `Bidders out: both teams are close to ${target} and the bidding team counts first — stretch to win the bid.`;
  if (near(them, 0.2)) return `They're close to ${target} — winning the bid keeps them from going out, so stretch a little.`;
  if (near(us, 0.2)) return `You're close to ${target} — making a bid could end it, so stretch a little.`;
  return null;
}

export function bestTrump(hand) {
  return evaluateHand(hand).best.suit;
}
