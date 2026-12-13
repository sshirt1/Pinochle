import test from 'node:test';
import assert from 'node:assert/strict';
import { makeCard as M, SPADES as S, HEARTS as H, CLUBS as C, DIAMONDS as D, R9, RJ, RQ, RK, R10, RA } from '../js/cards.js';
import { calcMeld, contribution } from '../js/meld.js';
import { legalCards, trickWinnerIndex, scoreRound, checkWinner, bidBonus, seriesOutcome } from '../js/rules.js';
import { suggestBid } from '../js/advisor.js';
import { GameHost } from '../js/game.js';

const keys = (m) => m.melds.map((x) => x.key).sort();

test('meld: pack in trump + pinochle + aces', () => {
  const hand = [M(H,RA),M(H,R10),M(H,RK),M(H,RQ),M(H,RJ),M(S,RQ),M(D,RJ),M(S,RA),M(C,RA),M(D,RA),M(H,R9),M(C,R9)];
  const m = calcMeld(hand, H);
  assert.deepEqual(keys(m), ['aces','deece','pack','pinochle']);
  assert.equal(m.total, 150+40+100+10);
  // same hand, spades trump: hearts K/Q are a plain marriage, no pack
  assert.equal(calcMeld(hand, S).total, 20+40+100);
});
test('meld: round house, double pinochle, queens', () => {
  const hand = [M(S,RK),M(S,RQ),M(H,RK),M(H,RQ),M(C,RK),M(C,RQ),M(D,RK),M(D,RQ),M(S,RQ,1),M(D,RJ),M(D,RJ,1),M(C,R9)];
  const m = calcMeld(hand, C);
  // round house 240, double pinochle 140, kings 80, queens 60, deece 10
  assert.equal(m.total, 240+140+80+60+10);
});
test('meld: two marriages in a suit', () => {
  const hand = [M(S,RK),M(S,RK,1),M(S,RQ),M(S,RQ,1),M(H,R9),M(H,R9,1),M(C,R9),M(C,R9,1),M(D,R9),M(D,R9,1),M(H,RJ),M(C,RJ)];
  assert.equal(calcMeld(hand, S).total, 80);
  assert.equal(calcMeld(hand, null).total, 40);
  assert.equal(calcMeld(hand, H).total, 40+20);
});
test('contribution counts aces at 20', () => {
  const hand = [M(S,RQ),M(D,RJ),M(H,RK),M(H,RQ),M(S,RA),M(C,RA),M(D,RA),M(S,R9),M(S,R9,1),M(C,R9),M(C,RJ),M(H,R9)];
  assert.equal(contribution(hand).value, 40+20+60);
});
test('legal: must beat the jack following suit (doc example)', () => {
  const hand = [M(H,R9),M(H,R10),M(H,RJ),M(H,RQ),M(S,RA),M(S,RK),M(S,R9)];
  const legal = legalCards(hand, [{seat:0, card:M(H,RJ,1)}], S).sort();
  assert.deepEqual(legal, [M(H,R10),M(H,RQ)].sort());
});
test('legal: must trump when void even if it loses', () => {
  const hand = [M(S,RA),M(D,R9)];
  const trick = [{seat:0,card:M(C,RA)},{seat:1,card:M(C,RK)},{seat:2,card:M(S,RA,1)}];
  assert.deepEqual(legalCards(hand, trick, S), [M(S,RA)]);
  assert.equal(trickWinnerIndex([...trick,{seat:3,card:M(S,RA)}], S), 2);
});
test('legal: already trumped -> any of led suit', () => {
  const hand = [M(C,R9),M(C,RA,1)];
  const trick = [{seat:0,card:M(C,R10)},{seat:1,card:M(S,R9)}];
  assert.deepEqual(legalCards(hand, trick, S).sort(), hand.slice().sort());
});
test('round points are kept in tens, rounded to the nearest ten', () => {
  const r = scoreRound({ bidTeam: 1, bid: 200, meld: [40, 60], cardPts: [97, 153], tricks: [4, 8] });
  assert.deepEqual(r.raw, [137, 213]);
  assert.deepEqual(r.gained, [14, 21]);
});
test('37 points rounds to 4 (meld 10 + cards 27)', () => {
  const r = scoreRound({ bidTeam: 0, bid: 180, meld: [150, 10], cardPts: [223, 27], tricks: [10, 2] });
  assert.deepEqual(r.gained, [37, 4]);
});
test('rounding never makes a bid: 247 on a 250 bid is bait', () => {
  const r = scoreRound({ bidTeam: 0, bid: 250, meld: [100, 0], cardPts: [147, 103], tricks: [8, 4] });
  assert.equal(r.made, false);
  assert.deepEqual(r.gained, [0, 10]);
  const ok = scoreRound({ bidTeam: 0, bid: 250, meld: [100, 0], cardPts: [150, 100], tricks: [8, 4] });
  assert.equal(ok.made, true);
  assert.deepEqual(ok.gained, [25, 10]);
});
test('match: money only when one team wins both games', () => {
  assert.equal(seriesOutcome([{ winner: 0, perPlayer: 1.5 }]), null);
  assert.deepEqual(seriesOutcome([{ winner: 0, perPlayer: 1.5 }, { winner: 0, perPlayer: 2.5 }]), { sweep: true, winner: 0, perPlayer: 4 });
  assert.deepEqual(seriesOutcome([{ winner: 0, perPlayer: 2.5 }, { winner: 1, perPlayer: 1.5 }]), { sweep: false, winner: null, perPlayer: 0 });
});
test('match: game 2 starts from 0-0 and the deal moves left', () => {
  const g = new GameHost({ delays: { bot: 1e9, trick: 1e9 } });
  g.fillBots(); g.start(); g.stop();
  g.s.phase = 'gameOver'; g.s.scores = [104, 60]; g.s.series.results.push({ winner: 0, perPlayer: 1.5, scores: [104, 60] });
  const d = g.s.dealer;
  assert.equal(g.nextGame().ok, true); g.stop();
  assert.equal(g.s.series.game, 2);
  assert.deepEqual(g.s.scores, [0, 0]);
  assert.equal(g.s.dealer, (d + 1) % 4);
  assert.equal(g.nextGame().ok, false);
});
test('scoring and bidders out', () => {
  const s0 = scoreRound({bidTeam:0,bid:250,meld:[100,40],cardPts:[140,110]}); assert.equal(s0.made, false); assert.deepEqual(s0.gained, [0,15]);
  assert.equal(checkWinner([101,110],0), 0);
  assert.equal(checkWinner([99,110],0), 1);
  assert.equal(bidBonus(350), 0.5); assert.equal(bidBonus(400), 1.0); assert.equal(bidBonus(340), 0);
});
test('advisor: aces around opens 220 from first seat', () => {
  const hand = [M(S,RA),M(H,RA),M(C,RA),M(D,RA),M(S,R9),M(H,R9),M(C,R9),M(D,R9),M(S,RJ),M(H,RJ),M(C,R10),M(D,R10)];
  const s = suggestBid(hand, 1, 0, []);
  assert.equal(s.amount, 220);
});
test('full bot game completes with legal play', async () => {
  let rng = 12345; const rand = () => ((rng = (rng * 1103515245 + 12345) % 2147483648) / 2147483648);
  const done = new Promise((resolve) => {
    const g = new GameHost({ rng: rand, delays: { bot: 0, trick: 0 }, onChange: (h) => { if (h.s.phase === 'gameOver') resolve(h); } });
    g.fillBots(); g.start();
  });
  const g = await done;
  assert.ok(Math.max(...g.s.scores) >= 100);
  assert.ok(g.s.history.length > 2);
});
test('no tricks, no meld', () => {
  const r = scoreRound({ bidTeam: 0, bid: 200, meld: [120, 60], cardPts: [250, 0], tricks: [12, 0] });
  assert.deepEqual(r.gained, [37, 0]);
  const r2 = scoreRound({ bidTeam: 0, bid: 150, meld: [160, 20], cardPts: [0, 250], tricks: [0, 12] });
  assert.equal(r2.made, false);
});
test('double aces count twice', () => {
  const hand = [M(S,RA),M(H,RA),M(C,RA),M(D,RA),M(S,RA,1),M(H,RA,1),M(C,RA,1),M(D,RA,1),M(S,R9),M(H,R9),M(C,R9),M(D,R9)];
  assert.equal(calcMeld(hand, S).total, 200 + 10);
});
