// Guided practice hand: a fixed deal plus a coach that explains each step.
import { SUIT_SYMBOLS, SUIT_NAMES, suitOf, rankOf, pointsOf, cardLabel, teamOf, partnerOf, RA } from './cards.js';
import { calcMeld } from './meld.js';
import { suggestBid, evaluateHand } from './advisor.js';
import { trickWinnerIndex } from './rules.js';
import { botPlay } from './bot.js';

export const TUTORIAL_SEED = 106; // South holds a pinochle, a marriage and a royal marriage in hearts
export const TUTORIAL_DEALER = 3; // East deals, so you (South) bid first

export function mulberry32(a) {
  return () => {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const suitTxt = (s) => `${SUIT_SYMBOLS[s]} ${SUIT_NAMES[s]}`;
const c = (x) => `<b class="${suitOf(x) === 1 || suitOf(x) === 3 ? 'red' : ''}">${cardLabel(x)}</b>`;

// Intro pages shown before you bid.
function introPages(v, me) {
  const nm = (x) => v.seats[x].name;
  const m = calcMeld(v.hand, null);
  const meldTxt = m.melds.length
    ? m.melds.map((x) => `${x.name} (${x.points})`).join(', ')
    : 'nothing yet';
  return [
    {
      title: 'Welcome to a practice hand',
      body: `<p>You are <b>South</b>, at the bottom. Your partner is <b>${nm(partnerOf(me))}</b>, sitting across from you at the top. ${nm((me + 1) % 4)} and ${nm((me + 3) % 4)}, on the sides, are the other team.</p>
        <p>One hand has three parts: <b>bid</b>, <b>meld</b>, then <b>play 12 tricks</b>. Scores are kept in tens: each hand's points are divided by 10 and rounded to the nearest ten. The first team to <b>100</b> wins the game.</p>
        <p>You play a <b>match of two games</b>. Money only changes hands if the same team wins both games; if each team wins one, it's a wash.</p>`,
    },
    {
      title: 'Your cards',
      body: `<p>You hold 12 of the 48 cards, sorted by suit. Each card is ranked A, 10, K, Q, J, 9 (yes, the 10 beats the king).</p>
        <p>Cards you take in tricks are worth points: <b>A 11, 10 10, K 4, Q 3, J 2, 9 0</b>, plus <b>10 for the last trick</b> (the shtuch). That's 250 card points in every hand.</p>`,
    },
    {
      title: 'Meld',
      body: `<p>Meld is a set of cards that is worth points just for holding it. The cards outlined in gold are your meld: <b>${meldTxt}</b>.</p>
        <p>The 💡 Helper panel always shows your meld and what it's worth. Before trump is named, every marriage (K+Q of a suit) counts 20. A marriage in trump counts 40.</p>`,
    },
    {
      title: 'How bidding works',
      body: `<p>Bidding goes around the table <b>once</b>, starting left of the dealer, and the dealer bids last. If all four pass, the dealer is stuck with it at 170.</p>
        <p>The high bidder names trump. Their team then has to get <b>meld + card points ≥ the bid</b>. If they fall short, they <b>go bait</b> and lose the bid amount.</p>
        <p>The first two bids also act as signals: even numbers tell partner how much meld and aces you hold for them, odd numbers say "I want to play it". See the cheat sheet in the Helper panel.</p>`,
    },
  ];
}

function bidCoach(v, me) {
  const sg = suggestBid(v.hand, me, v.dealer, v.bids, { scores: v.scores, target: v.settings.target });
  const tip = sg.action === 'bid'
    ? `<p>The suggestion is <b>${sg.amount} ★</b> (${sg.title}).</p>`
    : '<p>The suggestion is to <b>pass</b>.</p>';
  return {
    title: 'Your bid',
    body: `${tip}<ul>${(sg.reasons || []).slice(0, 3).map((r) => `<li>${r}</li>`).join('')}</ul>
      <p>Tap the <b>★</b> button below to make the suggested bid. In this practice hand, the computer players will pass.</p>`,
  };
}

function playReason(v, me, card) {
  const trick = v.trick, trump = v.trump;
  const winsNow = (() => {
    if (!trick.length) return null;
    const t = trick.concat([{ seat: me, card }]);
    return t[trickWinnerIndex(t, trump)].seat === me;
  })();
  if (!trick.length) {
    if (rankOf(card) === RA && suitOf(card) !== trump) return 'Lead an ace from a side suit. Nothing beats it in that suit, so it should win and collect points.';
    if (suitOf(card) === trump) return 'Lead trump to pull out the opponents\' trump, so your other good cards win later.';
    return 'Lead a low card. It gives away few points, and your partner may be able to win.';
  }
  const cur = trick[trickWinnerIndex(trick, trump)];
  const partnerWinning = cur.seat === partnerOf(me);
  if (partnerWinning && winsNow === false) return `Your partner is winning this trick, so give them points with ${pointsOf(card) ? 'a counter' : 'your lowest card'}.`;
  if (winsNow) return suitOf(card) === trump && suitOf(trick[0].card) !== trump
    ? 'You are out of the suit that was led, so you have to trump. That also wins the trick.'
    : 'This card wins the trick.';
  return 'You can\'t win this trick, so throw your cheapest card.';
}

function ruleNote(v, hand) {
  if (!v.trick.length) return 'You lead, so you can play any card.';
  const led = suitOf(v.trick[0].card);
  const hasLed = hand.some((x) => suitOf(x) === led);
  if (hasLed) return `${SUIT_SYMBOLS[led]} was led, so you must follow suit, and you must beat the winning card if you can.`;
  if (hand.some((x) => suitOf(x) === v.trump)) return `You have no ${SUIT_NAMES[led]}, so you must trump (and over-trump if you can).`;
  return `You have no ${SUIT_NAMES[led]} and no trump, so you can play any card.`;
}

// Main entry: returns { title, body, next?, inline? } or null.
// `t` holds tutorial state ({ page }), `s` is the host's full state (for hints).
export function coach(v, t, s) {
  const me = t.seat ?? 0;
  if (v.phase === 'bidding') {
    if (v.turn === me) {
      const pages = introPages(v, me);
      if (t.page < pages.length) return { ...pages[t.page], step: `${t.page + 1}/${pages.length}`, next: true };
      return bidCoach(v, me);
    }
    const mine = v.bids.find((b) => b.seat === me);
    return { title: 'The others bid', body: `<p>${mine ? (mine.amount ? `You bid ${mine.amount}.` : 'You passed.') : ''} Now the other three bid in turn. In this practice hand they'll pass, so you win the bid.</p>` };
  }
  if (v.phase === 'trump') {
    if (v.turn !== me) return { title: 'Naming trump', body: '<p>Everyone passed, so the dealer was stuck with it at 170 and names trump.</p>' };
    const ev = evaluateHand(v.hand);
    const b = ev.suits[ev.best.suit];
    return { title: 'Name trump', body: `<p>You won the bid, so you pick the trump suit. Pick your longest, strongest suit: <b>${suitTxt(ev.best.suit)}</b> (${b.len} cards, worth about ${b.total} with your meld).</p><p>Trump beats every other suit, and a marriage in trump becomes a <b>royal marriage</b> worth 40.</p>` };
  }
  if (v.phase === 'meld') {
    const bt = v.bidTeam;
    const need = Math.max(0, v.highBid - v.meldTeam[bt]);
    const us = bt === teamOf(me);
    return {
      inline: true,
      title: 'Meld',
      body: `<p>Everyone shows their meld. Your team's meld is ${v.meldTeam[teamOf(me)]} (yours plus ${v.seats[partnerOf(me)].name}'s).</p>
        <p>${us ? `You bid ${v.highBid}, so you still need <b>${need}</b> of the 250 card points from tricks.` : `They need ${need} more from tricks, so try to stop them.`}
        A team that takes <b>no tricks</b> loses its meld, so even one trick matters.</p>`,
    };
  }
  if (v.phase === 'play') {
    const done = s.tricks.length;
    const last = v.lastTrick;
    let lastTxt = '';
    if (last && v.trick.length === 0 && done <= 4) {
      const w = last.cards[last.winner];
      const ledS = suitOf(last.cards[0].card);
      const why = suitOf(w.card) === v.trump && ledS !== v.trump
        ? 'trumped it. A trump beats any card of another suit'
        : `had the highest ${SUIT_NAMES[ledS].replace(/s$/, '')}. When two cards are the same, the one played first wins`;
      lastTxt = `<p class="muted">Last trick: <b>${w.seat === me ? 'You' : v.seats[w.seat].name}</b> ${why}. ${w.seat === me ? 'You' : 'They'} won ${last.points} points.</p>`;
    }
    if (v.turn === me && v.legal) {
      const hand = s.hands[me];
      const pick = botPlay({ hand, seat: me, trick: s.trick, trump: s.trump, bidSeat: s.highSeat, played: new Set(s.played), tricks: s.tricks, melds: s.melds, samples: 0 });
      return {
        title: `Trick ${done + 1} of 12: your turn`,
        body: `${lastTxt}<p>${ruleNote(v, hand)} The cards you can play are raised.</p>
          <p>Suggestion: ${c(pick)}. ${playReason(v, me, pick)}</p>`,
      };
    }
    if (v.trick.length === 4) {
      const w = v.trick[trickWinnerIndex(v.trick, v.trump)];
      return { title: 'Trick complete', body: `<p><b>${w.seat === me ? 'You take' : `${v.seats[w.seat].name} takes`}</b> it. ${teamOf(w.seat) === teamOf(me) ? 'That\'s your team.' : 'That\'s the other team.'} The winner leads the next trick.</p>` };
    }
    return { title: `Trick ${done + 1} of 12`, body: `${lastTxt}<p>Watch the others play. Card points so far: your team <b>${v.cardPts[teamOf(me)]}</b>, opponents <b>${v.cardPts[1 - teamOf(me)]}</b>.</p><p class="muted">Tap “↺ Last trick” at any time to look at the previous trick.</p>` };
  }
  if (v.phase === 'roundEnd' || v.phase === 'gameOver') {
    const r = v.result;
    if (!r) return null;
    const mt = teamOf(me);
    return {
      inline: true,
      title: 'How the hand was scored',
      body: `<p>${r.made ? 'The bidding team made the bid, so both teams score their meld plus their card points.' : 'The bidding team went bait: they lose the bid, and the other team still scores its points.'}</p>
        <p>Whether a bid is made is checked on the exact count: ${r.made ? `you needed ${r.bid} and had ${r.raw[r.bidTeam]}` : `${r.bid} was needed`}. Rounding never makes a bid.</p>
        <p>Then scores are kept in tens. Your team had <b>${r.raw[mt]}</b> points, which rounds to <b>+${r.gained[mt]}</b> toward the 100 needed to win the game.</p>
        <p>That's a whole hand. A game is more hands, with the deal moving to the left each time, and a match is two games: the money only changes hands if one team wins both.</p>`,
    };
  }
  return null;
}
