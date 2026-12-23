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

    it('detects Nine Gates in all 3 numbered suits with every extra tile 1..9 and rejects extra suit/honors', () => {
      for (const base of [0, 9, 18]) {
        for (let extra = 0; extra <= 8; extra++) {
          const indices = [
            base, base, base,
            base + 1, base + 2, base + 3, base + 4, base + 5, base + 6, base + 7,
            base + 8, base + 8, base + 8,
            base + extra,
          ];
          const res = evaluateHkHand({
            closedTiles: tilesFromIndices(indices),
            openMelds: [],
            flowers: [],
            winType: 'self_draw',
            seatWind: 0,
            roundWind: 0,
            maxFan: 8,
          });
          assert.equal(res.isLimit, true, `suit ${base} extra ${extra}`);
          assert.equal(res.rawFan, 13);
          assert.equal(res.cappedFan, 8);
          assert.deepEqual(ids(res), ['nine_gates']);
        }
      }

      // Thirteen Orphans valid across every orphan pair (all 13 indices)
      const orphanIndices = [0, 8, 9, 17, 18, 26, 27, 28, 29, 30, 31, 32, 33];
      for (const pairIdx of orphanIndices) {
        const res = evaluateHkHand({
          closedTiles: tilesFromIndices([...orphanIndices, pairIdx]),
          openMelds: [],
          flowers: [bonusTile(34)],
          winType: 'discard',
          seatWind: 'E',
          roundWind: 'S',
          maxFan: 13,
        });
        assert.equal(res.isLimit, true, `orphan pair ${pairIdx}`);
        assert.deepEqual(ids(res), ['thirteen_orphans']);
      }

      // Extra honor breaks Nine Gates (becomes Half Flush)
      const withHonor = evaluateHkHand({
        closedTiles: tilesFromIndices([0, 0, 0, 1, 2, 3, 4, 5, 6, 7, 8, 31, 31, 31]),
        openMelds: [],
        flowers: [],
        winType: 'discard_win',
        seatWind: 0,
        roundWind: 0,
        maxFan: 13,
      });
      assert.equal(withHonor.isLimit, false);
      assert.ok(ids(withHonor).includes('half_flush'));

      // Earthly Hand requires non-dealer + discard win (self-draw non-dealer is NOT Earthly)
      const stdWin = tilesFromIndices([0, 1, 2, 9, 10, 11, 18, 19, 20, 27, 27, 27, 31, 31]);
      const notEarthly = evaluateHkHand({
        closedTiles: stdWin,
        openMelds: [],
        flowers: [],
        winType: 'self_draw',
        seatWind: 1,
        roundWind: 0,
        isFirstTurn: true,
        isDealer: false,
        maxFan: 13,
      });
      assert.equal(notEarthly.isLimit, false);

      // Highest Limit wins when multiple overlap (Big Four Winds 13 > All Honors 10)
      const b4wAllHonors = evaluateHkHand({
        closedTiles: tilesFromIndices([31, 31]),
        openMelds: [openPong(27), openPong(28), openPong(29), openPong(30)],
        flowers: [bonusTile(34)],
        winType: 'discard_win',
        seatWind: 0,
        roundWind: 0,
        maxFan: 13,
      });
      assert.equal(b4wAllHonors.rawFan, 13);
      assert.deepEqual(ids(b4wAllHonors), ['big_four_winds']);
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

      // Double South + open pong/added kong breaks concealed_hand
      const doubleSouth = evaluateHkHand({
        closedTiles: tilesFromIndices([1, 2, 3, 12, 13, 14, 21, 22, 23, 5, 5]),
        openMelds: [openKong(28, 'added')],
        flowers: [bonusTile(34)], // non-matching for South (seatWind=1)
        winType: 'discard_win',
        seatWind: 'S',
        roundWind: 'S',
        maxFan: 13,
      });
      assert.ok(ids(doubleSouth).includes('round_wind'));
      assert.ok(ids(doubleSouth).includes('seat_wind'));
      assert.ok(!ids(doubleSouth).includes('concealed_hand'));
      assert.equal(doubleSouth.rawFan, 2);

      // Common Hand accepts honor pair (consistent with HK_SCORING_GUIDE)
      const commonHonorPair = evaluateHkHand({
        closedTiles: tilesFromIndices([0, 1, 2, 9, 10, 11, 18, 19, 20, 31, 31]),
        openMelds: [openChi([3, 4, 5])],
        flowers: [bonusTile(35)],
        winType: 'discard',
        seatWind: 'E',
        roundWind: 'E',
        maxFan: 10,
      });
      assert.deepEqual(ids(commonHonorPair), ['common_hand']);
      assert.equal(commonHonorPair.rawFan, 1);

      // Out-of-range maxFan clamps cleanly (negative -> 0, >13 -> 13)
      const clampedLow = evaluateHkHand({
        closedTiles: tilesFromIndices([0, 0, 0, 1, 1, 1, 2, 2, 2, 13, 13, 13, 26, 26]),
        openMelds: [],
        flowers: [],
        winType: 'discard_win',
        seatWind: 0,
        roundWind: 0,
        maxFan: -5,
      });
      assert.equal(clampedLow.cappedFan, 0);
      assert.equal(clampedLow.pointsPerOpponent, 1);
      const clampedHigh = evaluateHkHand({
        closedTiles: tilesFromIndices([0, 0, 0, 1, 1, 1, 2, 2, 2, 13, 13, 13, 26, 26]),
        openMelds: [],
        flowers: [],
        winType: 'discard_win',
        seatWind: 0,
        roundWind: 0,
        maxFan: 99,
      });
      assert.equal(clampedHigh.cappedFan, clampedHigh.rawFan);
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

      // All 4 Flowers + matching Seat Season = 1 common + 2 + 1 = 4
      const allFSeatS = evaluateHkHand({
        ...base,
        flowers: [34, 35, 36, 37, 39].map(bonusTile),
      });
      assert.ok(ids(allFSeatS).includes('all_flowers'));
      assert.ok(ids(allFSeatS).includes('seat_season'));
      assert.equal(allFSeatS.rawFan, 4);

      // All 4 Seasons + non-matching Flower = 1 common + 2 = 3
      const allSNonMatchF = evaluateHkHand({
        ...base,
        flowers: [38, 39, 40, 41, 34].map(bonusTile),
      });
      assert.ok(ids(allSNonMatchF).includes('all_seasons'));
      assert.ok(!ids(allSNonMatchF).includes('seat_flower'));
      assert.equal(allSNonMatchF.rawFan, 3);

      // Wrong seat flower only = 0 flower fan
      const wrongSeat = evaluateHkHand({ ...base, flowers: [bonusTile(34)] });
      assert.deepEqual(ids(wrongSeat), ['common_hand']);
      assert.equal(wrongSeat.rawFan, 1);

      // Matching across all 4 seat winds numeric and string
      const windChars = ['E', 'S', 'W', 'N'];
      for (let w = 0; w < 4; w++) {
        const numMatch = evaluateHkHand({
          ...base,
          seatWind: w,
          flowers: [bonusTile(34 + w), bonusTile(38 + w)],
        });
        const strMatch = evaluateHkHand({
          ...base,
          seatWind: windChars[w],
          flowers: [bonusTile(34 + w), bonusTile(38 + w)],
        });
        assert.equal(numMatch.rawFan, 3);
        assert.equal(strMatch.rawFan, 3);
      }

      // Guide fan values match actual definitions/payout table
      const expectedGuideFans = {
        heavenly_hand: 13, earthly_hand: 13, thirteen_orphans: 13, nine_gates: 13,
        big_four_winds: 13, four_kongs: 13, all_honors: 10, all_terminals: 10, big_three_dragons: 8,
        full_flush: 7, small_four_winds: 6, small_three_dragons: 5, half_flush: 3, all_pongs: 3,
        mixed_terminals: 1, common_hand: 1, concealed_hand: 1, self_draw: 1, dragon_pong: 1,
        round_wind: 1, seat_wind: 1, kong_replacement: 1, last_tile: 1,
        all_eight_flowers: 8, all_flowers: 2, all_seasons: 2, seat_flower: 1, seat_season: 1, no_flowers: 2,
      };
      for (const entry of [
        ...HK_SCORING_GUIDE.limitHands,
        ...HK_SCORING_GUIDE.patterns,
        ...HK_SCORING_GUIDE.flowers,
      ]) {
        assert.equal(entry.fan, expectedGuideFans[entry.id], `guide mismatch for ${entry.id}`);
      }
      for (let f = 0; f < HK_PAYOUT_TABLE.length; f++) {
        assert.deepEqual(HK_SCORING_GUIDE.payoutTable[f], {
          fan: f,
          perOpponent: HK_PAYOUT_TABLE[f],
          selfDrawTotal: HK_PAYOUT_TABLE[f] * 3,
          discardTotal: HK_PAYOUT_TABLE[f] * 2,
        });
      }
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

      // All 14 fan indices 0..13 across all 4 seats stay zero-sum
      for (let fan = 0; fan < HK_PAYOUT_TABLE.length; fan++) {
        const base = HK_PAYOUT_TABLE[fan];
        for (let winner = 0; winner < 4; winner++) {
          const selfDeltas = computeRoundPayout({ winnerSeat: winner, discarderSeat: null, winType: 'self_draw', cappedFan: fan });
          assert.equal(selfDeltas[winner], base * 3);
          assert.equal(selfDeltas.reduce((a, b) => a + b, 0), 0);

          const discarder = (winner + 1) % 4;
          const discDeltas = computeRoundPayout({ winnerSeat: winner, discarderSeat: discarder, winType: 'discard_win', cappedFan: fan });
          assert.equal(discDeltas[winner], base * 2);
          assert.equal(discDeltas[discarder], -base * 2);
          assert.equal(discDeltas.reduce((a, b) => a + b, 0), 0);
        }
      }

      // Guard: discarder === winner produces zero transfer; out-of-range cappedFan clamps
      assert.deepEqual(computeRoundPayout({ winnerSeat: 1, discarderSeat: 1, winType: 'discard_win', cappedFan: 5 }), [0, 0, 0, 0]);
      assert.deepEqual(computeRoundPayout({ winnerSeat: 0, discarderSeat: 2, winType: 'discard_win', cappedFan: -4 }), [2, 0, -2, 0]);
      assert.deepEqual(computeRoundPayout({ winnerSeat: 0, discarderSeat: 2, winType: 'discard_win', cappedFan: 99 }), [768, 0, -768, 0]);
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

    it('locks Big Three Dragons limit, caps at maxFan, and suppresses flower/pattern hints', () => {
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
      assert.deepEqual(live.items.map((x) => x.id), ['big_three_dragons']);
      assert.equal(live.items[0].locked, true);

      const withFlower = evaluateLiveHkFan({
        closedTiles: tilesFromIndices([0, 1, 2, 3, 4]),
        openMelds: [openPong(31), openPong(32), openPong(33)],
        flowers: [bonusTile(34)],
        seatWind: 0,
        roundWind: 0,
        minFan: 3,
        maxFan: 13,
      });
      assert.deepEqual(withFlower.items.map((x) => x.id), ['big_three_dragons']);
    });

    it('formats all 3 dragons, Double South, concealed vs open Kongs, bonus groups, All Honors, 2-suit hand, empty hand, and minFan 0', () => {
      const allDragons = evaluateLiveHkFan({
        closedTiles: tilesFromIndices([0, 1]),
        openMelds: [openPong(31), openPong(32)],
        flowers: [34, 35, 36, 37, 38, 39, 40, 41].map(bonusTile),
        seatWind: 'S',
        roundWind: 'S',
        minFan: 3,
        maxFan: 13,
      });
      const dragonNames = allDragons.items.filter((i) => i.id === 'dragon_pong').map((i) => i.name);
      assert.deepEqual(dragonNames, ['Red Dragon', 'Green Dragon']);
      assert.ok(allDragons.items.some((i) => i.id === 'all_eight_flowers' && i.name === 'All 8 Bonus' && i.locked));

      const whiteDragonConcealed = evaluateLiveHkFan({
        closedTiles: tilesFromIndices([27, 27, 28, 28]),
        openMelds: [openKong(33, 'concealed'), openKong(28, 'concealed')],
        flowers: [34, 35, 36, 37].map(bonusTile),
        seatWind: 'S',
        roundWind: 'S',
        minFan: 3,
        maxFan: 13,
      });
      assert.ok(whiteDragonConcealed.items.some((i) => i.name === 'White Dragon' && i.locked));
      assert.ok(whiteDragonConcealed.items.some((i) => i.id === 'round_wind' && i.name === 'Round South' && i.locked));
      assert.ok(whiteDragonConcealed.items.some((i) => i.id === 'seat_wind' && i.name === 'Seat South' && i.locked));
      assert.ok(whiteDragonConcealed.items.some((i) => i.id === 'all_flowers' && i.locked));
      assert.ok(whiteDragonConcealed.items.some((i) => i.id === 'concealed_hand' && !i.locked));
      assert.ok(whiteDragonConcealed.items.some((i) => i.id === 'all_honors' && !i.locked));

      const twoSuitOpen = evaluateLiveHkFan({
        closedTiles: tilesFromIndices([0, 1, 9, 10]),
        openMelds: [openKong(18, 'discard')],
        flowers: [],
        seatWind: 0,
        roundWind: 0,
        minFan: 0,
        maxFan: 10,
      });
      assert.equal(twoSuitOpen.meetsMinFan, true);
      assert.ok(!twoSuitOpen.items.some((i) => i.id === 'concealed_hand'));
      assert.ok(!twoSuitOpen.items.some((i) => ['full_flush', 'half_flush', 'all_honors'].includes(i.id)));

      const empty = evaluateLiveHkFan({ closedTiles: [], openMelds: [], flowers: [], seatWind: 0, roundWind: 0, minFan: 3, maxFan: 10 });
      assert.equal(empty.lockedFan, 0);
      assert.equal(empty.meetsMinFan, false);
      assert.ok(!empty.items.some((i) => ['full_flush', 'half_flush', 'all_honors'].includes(i.id)));
    });
  });
});
