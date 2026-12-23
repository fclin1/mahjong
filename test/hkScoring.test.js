'use strict';

const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const { createDeck } = require('../game/tiles');
const {
  HK_PAYOUT_TABLE,
  HK_SCORING_GUIDE,
  STARTING_POINTS,
  isThirteenOrphans,
  evaluateHkHand,
  evaluateLiveHkFan,
  computeRoundPayout,
} = require('../game/hkScoring');

const DECK = createDeck({ includeBonus: true });

function tilesFromIndices(indices) {
  const used = new Array(34).fill(0);
  return indices.map((idx) => {
    const copy = used[idx];
    used[idx] += 1;
    return DECK[idx * 4 + copy];
  });
}

function tileCopy(index, copy = 0) {
  return DECK[index * 4 + copy];
}

function bonusTile(index) {
  // 34..37 -> F1..F4 (id 136..139); 38..41 -> S1..S4 (id 140..143)
  return DECK[136 + (index - 34)];
}

function countsOf(indices) {
  const counts = new Array(34).fill(0);
  for (const idx of indices) counts[idx] += 1;
  return counts;
}

function openPong(index, fromSeat = 1) {
  return {
    type: 'pong',
    fromSeat,
    tiles: [tileCopy(index, 0), tileCopy(index, 1), tileCopy(index, 2)],
  };
}

function openChi(indices, fromSeat = 3) {
  return {
    type: 'chi',
    fromSeat,
    tiles: indices.map((idx) => tileCopy(idx, 0)),
  };
}

function openKong(index, kongKind = 'discard', fromSeat = 1) {
  return {
    type: 'kong',
    kongKind,
    fromSeat,
    tiles: [tileCopy(index, 0), tileCopy(index, 1), tileCopy(index, 2), tileCopy(index, 3)],
  };
}

function ids(result) {
  return result.breakdown.map((b) => b.id);
}

describe('game/hkScoring', () => {
  it('exports payout table, starting points, and consistent structured guide', () => {
    assert.equal(STARTING_POINTS, 500);
    assert.deepEqual(HK_PAYOUT_TABLE, [1, 2, 4, 8, 16, 24, 32, 48, 64, 96, 128, 192, 256, 384]);
    assert.equal(Object.isFrozen(HK_PAYOUT_TABLE), true);
    assert.equal(HK_PAYOUT_TABLE.length, 14);

    assert.ok(Array.isArray(HK_SCORING_GUIDE.limitHands) && HK_SCORING_GUIDE.limitHands.length >= 9);
    assert.ok(Array.isArray(HK_SCORING_GUIDE.patterns) && HK_SCORING_GUIDE.patterns.length >= 13);
    assert.ok(Array.isArray(HK_SCORING_GUIDE.flowers) && HK_SCORING_GUIDE.flowers.length >= 6);
    assert.equal(HK_SCORING_GUIDE.payoutTable.length, 14);
    assert.ok(HK_SCORING_GUIDE.notes.some((n) => n.toLowerCase().includes('no flowers')));
    assert.ok(HK_SCORING_GUIDE.notes.some((n) => n.toLowerCase().includes('full shooter')));
    assert.deepEqual(HK_SCORING_GUIDE.payoutTable[3], {
      fan: 3,
      perOpponent: 8,
      selfDrawTotal: 24,
      discardTotal: 16,
    });
  });

  describe('isThirteenOrphans', () => {
    it('accepts all 13 orphans plus any orphan duplicate with 0 open melds', () => {
      const orphans = [0, 8, 9, 17, 18, 26, 27, 28, 29, 30, 31, 32, 33, 31];
      assert.equal(isThirteenOrphans(countsOf(orphans), 0), true);
      assert.equal(isThirteenOrphans(countsOf(orphans), 1), false);
    });

    it('rejects missing orphan, non-orphan tile, or wrong count', () => {
      assert.equal(isThirteenOrphans(countsOf([0, 0, 8, 9, 17, 18, 26, 27, 28, 29, 30, 31, 32, 32]), 0), false);
      assert.equal(isThirteenOrphans(countsOf([0, 8, 9, 17, 18, 26, 27, 28, 29, 30, 31, 32, 33, 1]), 0), false);
      assert.equal(isThirteenOrphans(countsOf([0, 8, 9, 17, 18, 26, 27, 28, 29, 30, 31, 32, 33]), 0), false);
    });
  });

  describe('Limit Hands', () => {
    it('detects Heavenly Hand and Earthly Hand and caps to maxFan', () => {
      const stdWin = tilesFromIndices([0, 1, 2, 9, 10, 11, 18, 19, 20, 27, 27, 27, 31, 31]);

      const heavenly = evaluateHkHand({
        closedTiles: stdWin,
        openMelds: [],
        flowers: [bonusTile(34)],
        winType: 'self_draw',
        seatWind: 0,
        roundWind: 0,
        isFirstTurn: true,
        isDealer: true,
        maxFan: 10,
      });
      assert.equal(heavenly.valid, true);
      assert.equal(heavenly.isLimit, true);
      assert.equal(heavenly.rawFan, 13);
      assert.equal(heavenly.cappedFan, 10);
      assert.equal(heavenly.pointsPerOpponent, 128);
      assert.equal(heavenly.discardPayout, 256);
      assert.deepEqual(ids(heavenly), ['heavenly_hand']);

      const earthly = evaluateHkHand({
        closedTiles: stdWin.slice(0, 13),
        winningTile: stdWin[13],
        openMelds: [],
        flowers: [],
        winType: 'discard_win',
        seatWind: 1,
        roundWind: 0,
        isFirstTurn: true,
        isDealer: false,
        maxFan: 13,
      });
      assert.equal(earthly.isLimit, true);
      assert.equal(earthly.rawFan, 13);
      assert.equal(earthly.cappedFan, 13);
      assert.deepEqual(ids(earthly), ['earthly_hand']);
    });

    it('detects Thirteen Orphans, Nine Gates, Big Four Winds, Four Kongs, All Honors, All Terminals, Big Three Dragons', () => {
      const orphans = evaluateHkHand({
        closedTiles: tilesFromIndices([0, 8, 9, 17, 18, 26, 27, 28, 29, 30, 31, 32, 33, 0]),
        openMelds: [],
        flowers: [],
        winType: 'self_draw',
        seatWind: 0,
        roundWind: 0,
        maxFan: 13,
      });
      assert.equal(orphans.isLimit, true);
      assert.equal(orphans.rawFan, 13);
      assert.deepEqual(ids(orphans), ['thirteen_orphans']);

      const nineGates = evaluateHkHand({
        closedTiles: tilesFromIndices([0, 0, 0, 1, 2, 3, 4, 5, 6, 7, 8, 8, 8, 4]),
        openMelds: [],
        flowers: [],
        winType: 'discard_win',
        seatWind: 1,
        roundWind: 0,
        maxFan: 13,
      });
      assert.equal(nineGates.isLimit, true);
      assert.equal(nineGates.rawFan, 13);
      assert.deepEqual(ids(nineGates), ['nine_gates']);

      const bigFourWinds = evaluateHkHand({
        closedTiles: tilesFromIndices([31, 31]),
        openMelds: [openPong(27), openPong(28), openPong(29), openPong(30)],
        flowers: [bonusTile(34)],
        winType: 'discard_win',
        seatWind: 0,
        roundWind: 0,
        maxFan: 13,
      });
      assert.equal(bigFourWinds.isLimit, true);
      assert.equal(bigFourWinds.rawFan, 13);
      assert.deepEqual(ids(bigFourWinds), ['big_four_winds']);

      const fourKongs = evaluateHkHand({
        closedTiles: tilesFromIndices([4, 4]),
        openMelds: [openKong(0, 'concealed'), openKong(9, 'discard'), openKong(18, 'added'), openKong(31, 'discard')],
        flowers: [],
        winType: 'self_draw',
        seatWind: 0,
        roundWind: 0,
        maxFan: 13,
      });
      assert.equal(fourKongs.isLimit, true);
      assert.equal(fourKongs.rawFan, 13);
      assert.deepEqual(ids(fourKongs), ['four_kongs']);

      const allHonors = evaluateHkHand({
        closedTiles: tilesFromIndices([27, 27, 27, 33, 33]),
        openMelds: [openPong(28), openPong(29), openPong(31)],
        flowers: [],
        winType: 'discard_win',
        seatWind: 0,
        roundWind: 0,
        maxFan: 13,
      });
      assert.equal(allHonors.isLimit, true);
      assert.equal(allHonors.rawFan, 10);
      assert.deepEqual(ids(allHonors), ['all_honors']);

      const allTerminals = evaluateHkHand({
        closedTiles: tilesFromIndices([0, 0, 0, 26, 26]),
        openMelds: [openPong(8), openPong(9), openPong(17)],
        flowers: [],
        winType: 'discard_win',
        seatWind: 0,
        roundWind: 0,
        maxFan: 13,
      });
      assert.equal(allTerminals.isLimit, true);
      assert.equal(allTerminals.rawFan, 10);
      assert.deepEqual(ids(allTerminals), ['all_terminals']);

      const bigThreeDragons = evaluateHkHand({
        closedTiles: tilesFromIndices([0, 1, 2, 12, 12]),
        openMelds: [openPong(31), openPong(32), openPong(33)],
        flowers: [bonusTile(34)],
        winType: 'discard_win',
        seatWind: 0,
        roundWind: 0,
        maxFan: 8,
      });
      assert.equal(bigThreeDragons.isLimit, true);
      assert.equal(bigThreeDragons.rawFan, 8);
      assert.equal(bigThreeDragons.cappedFan, 8);
      assert.deepEqual(ids(bigThreeDragons), ['big_three_dragons']);
    });

    it('rejects Nine Gates if open meld exists and picks highest Limit without stacking flowers', () => {
      const notNineGates = evaluateHkHand({
        closedTiles: tilesFromIndices([0, 0, 0, 1, 2, 3, 4, 8, 8, 8, 4]),
        openMelds: [openChi([5, 6, 7])],
        flowers: [],
        winType: 'discard_win',
        seatWind: 0,
        roundWind: 0,
        maxFan: 13,
      });
      assert.equal(notNineGates.isLimit, false);
      assert.ok(ids(notNineGates).includes('full_flush'));
      // No flowers = +2, Full Flush = +7 -> 9
      assert.equal(notNineGates.rawFan, 9);
    });
  });

  describe('Regular patterns and flowers', () => {
    it('enumerates all decompositions and picks highest-scoring one (e.g. All Pongs over All Chows)', () => {
      // 111 222 333 wan + 555 tong + 99 suo -> valid as 3 sequences OR 3 triplets
      // As All Pongs: 3 (all_pongs) + 1 (concealed) + 2 (no_flowers) = 6
      // As All Chows: 1 (common_hand) + 1 (concealed) + 2 (no_flowers) = 4
      const res = evaluateHkHand({
        closedTiles: tilesFromIndices([0, 0, 0, 1, 1, 1, 2, 2, 2, 13, 13, 13, 26, 26]),
        openMelds: [],
        flowers: [],
        winType: 'discard_win',
        seatWind: 1,
        roundWind: 0,
        maxFan: 10,
      });
      assert.equal(res.isLimit, false);
      assert.ok(ids(res).includes('all_pongs'));
      assert.ok(!ids(res).includes('common_hand'));
      assert.equal(res.rawFan, 6);
    });

    it('scores Double East, Small Three Dragons, Small Four Winds, Half Flush, Mixed Terminals, Kong Replacement, Last Tile, Concealed Kong', () => {
      // Double East (seatWind=0, roundWind=0), concealed Kong counts as concealed!
      // All wan + East pong + Green dragon pair? Let's test Half Flush + Double East + Concealed Hand + Self-Draw + Kong Replacement + Last Tile + No Flowers
      const doubleEast = evaluateHkHand({
        closedTiles: tilesFromIndices([1, 2, 3, 4, 5, 6, 8, 8]),
        openMelds: [openKong(27, 'concealed'), openKong(0, 'concealed')],
        flowers: [],
        winType: 'self_draw',
        seatWind: 0,
        roundWind: 0,
        isKongReplacement: true,
        isLastTile: true,
        maxFan: 13,
      });
      const deIds = ids(doubleEast);
      assert.ok(deIds.includes('half_flush')); // 3
      assert.ok(deIds.includes('concealed_hand')); // 1 (concealed kongs remain concealed)
      assert.ok(deIds.includes('self_draw')); // 1
      assert.ok(deIds.includes('round_wind')); // 1
      assert.ok(deIds.includes('seat_wind')); // 1
      assert.ok(deIds.includes('kong_replacement')); // 1
      assert.ok(deIds.includes('last_tile')); // 1
      assert.ok(deIds.includes('no_flowers')); // 2
      assert.equal(doubleEast.rawFan, 11);

      // Small Three Dragons (omits individual dragon_pong fans)
      const s3d = evaluateHkHand({
        closedTiles: tilesFromIndices([31, 31, 32, 32, 32, 33, 33, 33, 2, 3, 4, 11, 12, 13]),
        openMelds: [],
        flowers: [bonusTile(35)], // non-matching flower for seat 0 (East=1, F2=2)
        winType: 'discard_win',
        seatWind: 0,
        roundWind: 0,
        maxFan: 10,
      });
      assert.ok(ids(s3d).includes('small_three_dragons'));
      assert.ok(!ids(s3d).includes('dragon_pong'));
      assert.equal(s3d.rawFan, 6); // 5 + 1 concealed

      // Small Four Winds (omits round/seat wind fans)
      const s4w = evaluateHkHand({
        closedTiles: tilesFromIndices([27, 27, 2, 3, 4]),
        openMelds: [openPong(28), openPong(29), openPong(30)],
        flowers: [bonusTile(35)], // non-matching for seat 0
        winType: 'discard_win',
        seatWind: 0,
        roundWind: 0,
        maxFan: 10,
      });
      assert.ok(ids(s4w).includes('small_four_winds'));
      assert.ok(!ids(s4w).includes('round_wind'));
      assert.ok(!ids(s4w).includes('seat_wind'));
      assert.ok(ids(s4w).includes('half_flush'));
      assert.equal(s4w.rawFan, 9); // 6 + 3

      // Mixed Terminals (all pongs + honors/terminals)
      const mixedTerm = evaluateHkHand({
        closedTiles: tilesFromIndices([0, 0, 0, 31, 31]),
        openMelds: [openPong(8), openPong(9), openPong(18)],
        flowers: [bonusTile(35)],
        winType: 'discard_win',
        seatWind: 0,
        roundWind: 0,
        maxFan: 10,
      });
      assert.ok(ids(mixedTerm).includes('mixed_terminals'));
      assert.ok(ids(mixedTerm).includes('all_pongs'));
      assert.equal(mixedTerm.rawFan, 4); // 3 + 1
    });

    it('scores flower and season rules accurately (All 8, All 4 Flowers/Seasons, Seat Match, No Flowers)', () => {
      // Base hand: open chows + mixed suits, discard win, non-concealed, no pattern bonus -> 0 fan without flowers
      const base = {
        closedTiles: tilesFromIndices([1, 2, 3, 12, 12]),
        openMelds: [openChi([4, 5, 6]), openChi([10, 11, 12]), openChi([19, 20, 21])],
        winType: 'discard_win',
        seatWind: 1, // South -> matching flower F2 (35), matching season S2 (39)
        roundWind: 0,
        maxFan: 13,
      };
      // Note: all 4 melds are chi -> common_hand = 1 fan base

      const noFlowers = evaluateHkHand({ ...base, flowers: [] });
      assert.ok(ids(noFlowers).includes('no_flowers'));
      assert.equal(noFlowers.rawFan, 3); // 1 common + 2 no flowers

      const seatMatchBoth = evaluateHkHand({ ...base, flowers: [bonusTile(35), bonusTile(39)] });
      assert.ok(ids(seatMatchBoth).includes('seat_flower'));
      assert.ok(ids(seatMatchBoth).includes('seat_season'));
      assert.equal(seatMatchBoth.rawFan, 3); // 1 + 1 + 1

      const allFlowers = evaluateHkHand({ ...base, flowers: [bonusTile(34), bonusTile(35), bonusTile(36), bonusTile(37)] });
      assert.ok(ids(allFlowers).includes('all_flowers'));
      assert.ok(!ids(allFlowers).includes('seat_flower'));
      assert.equal(allFlowers.rawFan, 3); // 1 + 2

      const allSeasons = evaluateHkHand({ ...base, flowers: [bonusTile(38), bonusTile(39), bonusTile(40), bonusTile(41)] });
      assert.ok(ids(allSeasons).includes('all_seasons'));
      assert.ok(!ids(allSeasons).includes('seat_season'));
      assert.equal(allSeasons.rawFan, 3); // 1 + 2

      const allEight = evaluateHkHand({
        ...base,
        flowers: [34, 35, 36, 37, 38, 39, 40, 41].map(bonusTile),
      });
      assert.ok(ids(allEight).includes('all_eight_flowers'));
      assert.ok(!ids(allEight).includes('all_flowers'));
      assert.ok(!ids(allEight).includes('all_seasons'));
      assert.ok(!ids(allEight).includes('seat_flower'));
      assert.ok(!ids(allEight).includes('seat_season'));
      assert.equal(allEight.rawFan, 9); // 1 + 8
    });

    it('returns valid: false for non-winning hands', () => {
      const res = evaluateHkHand({
        closedTiles: tilesFromIndices([0, 2, 4, 6, 8, 10, 12, 14, 16, 18, 20, 22, 24, 26]),
        openMelds: [],
        flowers: [],
        winType: 'self_draw',
        seatWind: 0,
        roundWind: 0,
        maxFan: 10,
      });
      assert.equal(res.valid, false);
      assert.equal(res.rawFan, 0);
      assert.deepEqual(res.breakdown, []);
    });
  });

  describe('computeRoundPayout', () => {
    it('computes self-draw (3x split), discard full-shooter (2x), and exhaustive draw (0) summing to 0', () => {
      const sd = computeRoundPayout({ winnerSeat: 1, discarderSeat: null, winType: 'self_draw', cappedFan: 3 });
      assert.deepEqual(sd, [-8, 24, -8, -8]);
      assert.equal(sd.reduce((a, b) => a + b, 0), 0);

      const dw = computeRoundPayout({ winnerSeat: 2, discarderSeat: 0, winType: 'discard_win', cappedFan: 10 });
      assert.deepEqual(dw, [-256, 0, 256, 0]);
      assert.equal(dw.reduce((a, b) => a + b, 0), 0);

      const dr = computeRoundPayout({ winnerSeat: null, discarderSeat: null, winType: 'draw', cappedFan: 0 });
      assert.deepEqual(dr, [0, 0, 0, 0]);
    });
  });

  describe('evaluateLiveHkFan', () => {
    it('tracks locked Seat Flower/Season, Double East, and Dragon Pong vs minFan', () => {
      const live = evaluateLiveHkFan({
        closedTiles: tilesFromIndices([0, 1, 2, 3, 4]),
        openMelds: [openPong(27), openPong(31)], // East + Red Dragon
        flowers: [bonusTile(34), bonusTile(38)], // F1 + S1 (matches East = seatWind 0)
        seatWind: 0,
        roundWind: 0,
        minFan: 3,
        maxFan: 10,
      });
      // F1 (+1) + S1 (+1) + Round E (+1) + Seat E (+1) + Red Dragon (+1) = 5 locked
      assert.equal(live.lockedFan, 5);
      assert.equal(live.meetsMinFan, true);
      assert.equal(live.isLimit, false);
      const lockedIds = live.items.filter((x) => x.locked).map((x) => x.id);
      assert.deepEqual(lockedIds, ['seat_flower', 'seat_season', 'round_wind', 'seat_wind', 'dragon_pong']);
      assert.equal(live.items.find((x) => x.id === 'dragon_pong').name, 'Red Dragon');
      const hintIds = live.items.filter((x) => !x.locked).map((x) => x.id);
      assert.ok(hintIds.includes('all_pongs'));
      assert.ok(hintIds.includes('half_flush'));
      assert.ok(!hintIds.includes('concealed_hand'));
    });

    it('treats No Flowers, Concealed, All Chows, and Full Flush as provisional hints', () => {
      const live = evaluateLiveHkFan({
        closedTiles: tilesFromIndices([0, 1, 2, 3, 4, 5, 6, 7, 8, 2, 2, 3, 3]),
        openMelds: [],
        flowers: [],
        seatWind: 1,
        roundWind: 0,
        minFan: 3,
        maxFan: 10,
      });
      assert.equal(live.lockedFan, 0);
      assert.equal(live.meetsMinFan, false);
      const hintIds = live.items.filter((x) => !x.locked).map((x) => x.id);
      assert.ok(hintIds.includes('no_flowers'));
      assert.ok(hintIds.includes('concealed_hand'));
      assert.ok(hintIds.includes('all_pongs'));
      assert.ok(hintIds.includes('common_hand'));
      assert.ok(hintIds.includes('full_flush'));
    });

    it('locks Big Three Dragons limit and caps at maxFan', () => {
      const live = evaluateLiveHkFan({
        closedTiles: tilesFromIndices([0, 1, 2, 3, 4]),
        openMelds: [openPong(31), openPong(32), openPong(33)],
        flowers: [],
        seatWind: 0,
        roundWind: 0,
        minFan: 3,
        maxFan: 8,
      });
      assert.equal(live.isLimit, true);
      assert.equal(live.lockedFan, 8);
      assert.equal(live.meetsMinFan, true);
      assert.equal(live.items[0].id, 'big_three_dragons');
      assert.equal(live.items[0].locked, true);
    });
  });
});
