'use strict';

const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const { createDeck } = require('../game/tiles');
const {
  RULES_ID,
  VALID_VARIANTS,
  DEFAULT_HK_CONFIG,
  HK_MIN_FAN_OPTIONS,
  HK_MAX_FAN_OPTIONS,
  PRIORITY,
  isWinningHand,
  getDiscardClaims,
  getSelfActions,
  compareClaims,
} = require('../game/rules');

const DECK = createDeck();

function countsOf(indices) {
  const counts = new Array(34).fill(0);
  for (const idx of indices) counts[idx] += 1;
  return counts;
}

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

function openPong(index, fromSeat = 1) {
  return {
    type: 'pong',
    fromSeat,
    tiles: [tileCopy(index, 0), tileCopy(index, 1), tileCopy(index, 2)],
  };
}

describe('game/rules', () => {
  it('exports RULES_ID and frozen PRIORITY', () => {
    assert.equal(RULES_ID, 'barebones-v1');
    assert.deepEqual(PRIORITY, { pass: 0, chi: 1, pong: 2, kong: 2, win: 3 });
    assert.equal(Object.isFrozen(PRIORITY), true);
  });

  describe('isWinningHand', () => {
    it('accepts all-triplets, all-sequences, mixed, and honors with 0 open melds', () => {
      // All triplets + dragon pair
      assert.equal(isWinningHand(countsOf([0, 0, 0, 9, 9, 9, 18, 18, 18, 27, 27, 27, 31, 31]), 0), true);
      // All sequences + wan pair
      assert.equal(isWinningHand(countsOf([0, 1, 2, 3, 4, 5, 9, 10, 11, 18, 19, 20, 26, 26]), 0), true);
      // Overlapping suited tiles decomposing into (2-3-4) + (4-5-6) + (4-4) pair
      assert.equal(isWinningHand(countsOf([2, 3, 4, 4, 4, 4, 5, 6, 9, 9, 9, 18, 19, 20]), 0), true);
      // Mixed with wind/dragon triplets and overlapping suited tiles
      assert.equal(isWinningHand(countsOf([0, 0, 0, 1, 2, 3, 3, 4, 5, 28, 28, 28, 33, 33]), 0), true);
    });

    it('accepts winning hands with 1..4 open melds without mutating input', () => {
      const oneOpen = countsOf([0, 1, 2, 9, 9, 9, 18, 19, 20, 32, 32]);
      const before = oneOpen.slice();
      assert.equal(isWinningHand(oneOpen, 1), true);
      assert.deepEqual(oneOpen, before);

      assert.equal(isWinningHand(countsOf([0, 1, 2, 10, 11, 12, 27, 27]), 2), true);
      assert.equal(isWinningHand(countsOf([25, 25, 25, 31, 31]), 3), true);
      assert.equal(isWinningHand(countsOf([30, 30]), 4), true);
    });

    it('rejects invalid counts, Seven Pairs, cross-suit sequences, and honor sequences', () => {
      // Wrong tile counts (0, 1, 2, 11, 13, 15, 16) for openMeldsCount = 0
      for (const len of [0, 1, 2, 11, 13, 15, 16]) {
        const arr = new Array(34).fill(0);
        let rem = len;
        for (let i = 0; i < 34 && rem > 0; i++) {
          const take = Math.min(4, rem);
          arr[i] = take;
          rem -= take;
        }
        assert.equal(isWinningHand(arr, 0), false, `expected length ${len} to be rejected`);
      }
      assert.equal(isWinningHand(countsOf([0, 0, 0, 1, 1]), 0), false);
      assert.equal(isWinningHand(countsOf([0, 0, 0]), 4), false);
      assert.equal(isWinningHand(countsOf([0, 0]), 5), false);
      assert.equal(isWinningHand(countsOf([0, 0]), -1), false);
      assert.equal(isWinningHand(countsOf([0, 0]), 1.5), false);
      assert.equal(isWinningHand([], 4), false);
      assert.equal(isWinningHand(null, 0), false);
      // Seven Pairs (not valid in barebones-v1 or hk-old-style)
      const sevenPairs = countsOf([0, 0, 2, 2, 4, 4, 6, 6, 8, 8, 27, 27, 31, 31]);
      assert.equal(isWinningHand(sevenPairs, 0), false);
      assert.equal(isWinningHand(sevenPairs, 0, { variant: 'hk-old-style' }), false);
      // Cross-suit wrap sequences
      assert.equal(isWinningHand(countsOf([7, 8, 9, 0, 0, 0, 18, 18, 18, 27, 27, 27, 31, 31]), 0), false);
      assert.equal(isWinningHand(countsOf([16, 17, 18, 0, 0, 0, 9, 9, 9, 27, 27, 27, 31, 31]), 0), false);
      assert.equal(isWinningHand(countsOf([17, 18, 19, 0, 0, 0, 9, 9, 9, 27, 27, 27, 31, 31]), 0), false);
      // Within-suit wrap-around sequence (9W 1W 2W = indices 8,0,1)
      assert.equal(isWinningHand(countsOf([8, 0, 1, 9, 9, 9, 18, 18, 18, 27, 27, 27, 31, 31]), 0), false);
      // Honor sequence (E S W = indices 27,28,29)
      assert.equal(isWinningHand(countsOf([27, 28, 29, 0, 0, 0, 9, 9, 9, 18, 18, 18, 31, 31]), 0), false);
      // Dragon sequence (RD GD WD = indices 31,32,33)
      assert.equal(isWinningHand(countsOf([31, 32, 33, 0, 0, 0, 9, 9, 9, 18, 18, 18, 27, 27]), 0), false);
      // Ambiguous 111222333 decomposes validly in barebones-v1
      assert.equal(isWinningHand(countsOf([0, 0, 0, 1, 1, 1, 2, 2, 2, 9, 9, 9, 31, 31]), 0), true);
      // Negative or >4 count rejected
      const badNeg = countsOf([0, 0]);
      badNeg[1] = -1;
      assert.equal(isWinningHand(badNeg, 4), false);
      const badFive = new Array(34).fill(0);
      badFive[0] = 5;
      assert.equal(isWinningHand(badFive, 3), false);
    });
  });

  describe('getDiscardClaims', () => {
    it('evaluates win, discard kong, pong, and next-seat chi with all distinct combos', () => {
      // Discarder=0, next seat=1, discarded tile=5W (index 4, copy 3)
      // Hand has 3W 4W 5W 5W 5W 6W 7W plus unrelated tiles so adding 5W is NOT a win.
      const discarded = tileCopy(4, 3);
      const handTiles = tilesFromIndices([2, 3, 4, 4, 4, 5, 6, 9, 9, 9, 18, 22, 27]);
      const claims = getDiscardClaims({
        seat: 1,
        discarder: 0,
        tile: discarded,
        handTiles,
        openMelds: [],
        wallRemaining: 20,
      });

      assert.equal(claims.canWin, false);
      assert.equal(claims.canPong, true);
      assert.deepEqual(claims.kongOption, {
        kind: 'discard',
        index: 4,
        tileIds: [tileCopy(4, 0).id, tileCopy(4, 1).id, tileCopy(4, 2).id],
      });
      assert.equal(claims.chiOptions.length, 3);
      assert.deepEqual(
        claims.chiOptions.map((c) => c.indices),
        [
          [2, 3],
          [3, 5],
          [5, 6],
        ],
      );
      for (const opt of claims.chiOptions) {
        assert.equal(opt.tileIds.length, 2);
        assert.equal(DECK[opt.tileIds[0]].index, opt.indices[0]);
        assert.equal(DECK[opt.tileIds[1]].index, opt.indices[1]);
      }
    });

    it('rejects self-discard and bonus tiles, wraps Chi across all 4 seats, deduplicates combos, and checks 0/1/2/3 copy pong/kong', () => {
      const hkDeck = createDeck({ includeBonus: true });
      const selfClaims = getDiscardClaims({
        seat: 2,
        discarder: 2,
        tile: tileCopy(4, 0),
        handTiles: tilesFromIndices([4, 4, 4, 3, 5]),
        openMelds: [],
        wallRemaining: 20,
      });
      assert.deepEqual(selfClaims, { canWin: false, kongOption: null, canPong: false, chiOptions: [] });

      const bonusClaims = getDiscardClaims({
        seat: 1,
        discarder: 0,
        tile: hkDeck[136],
        handTiles: tilesFromIndices([0, 1, 2, 3, 4]),
        openMelds: [],
        wallRemaining: 20,
      });
      assert.deepEqual(bonusClaims, { canWin: false, kongOption: null, canPong: false, chiOptions: [] });

      // All 4 next-seat wraps: 0->1, 1->2, 2->3, 3->0
      for (const discarder of [0, 1, 2, 3]) {
        const nextSeat = (discarder + 1) % 4;
        const claims = getDiscardClaims({
          seat: nextSeat,
          discarder,
          tile: tileCopy(4, 0),
          handTiles: tilesFromIndices([2, 2, 3, 3, 5, 5, 6, 6]), // duplicates still emit unique 3 index combos
          openMelds: [],
          wallRemaining: 10,
        });
        assert.deepEqual(claims.chiOptions.map((c) => c.indices), [[2, 3], [3, 5], [5, 6]]);
      }

      // 0/1/2/3 copies check for canPong & kongOption
      const zeroCopy = getDiscardClaims({ seat: 2, discarder: 0, tile: tileCopy(4, 3), handTiles: tilesFromIndices([0, 1, 2]), wallRemaining: 10 });
      assert.equal(zeroCopy.canPong, false);
      assert.equal(zeroCopy.kongOption, null);
      const oneCopy = getDiscardClaims({ seat: 2, discarder: 0, tile: tileCopy(4, 3), handTiles: tilesFromIndices([4, 1, 2]), wallRemaining: 10 });
      assert.equal(oneCopy.canPong, false);
      assert.equal(oneCopy.kongOption, null);
      const twoCopy = getDiscardClaims({ seat: 2, discarder: 0, tile: tileCopy(4, 3), handTiles: tilesFromIndices([4, 4, 2]), wallRemaining: 10 });
      assert.equal(twoCopy.canPong, true);
      assert.equal(twoCopy.kongOption, null);
      const threeCopy = getDiscardClaims({ seat: 2, discarder: 0, tile: tileCopy(4, 3), handTiles: tilesFromIndices([4, 4, 4]), wallRemaining: 10 });
      assert.equal(threeCopy.canPong, true);
      assert.equal(threeCopy.kongOption.kind, 'discard');
      assert.equal(threeCopy.kongOption.tileIds.length, 3);
    });

    it('restricts chi to (discarder + 1) % 4 including wrap 3 -> 0', () => {
      const discarded = tileCopy(4, 0);
      const handTiles = tilesFromIndices([3, 5, 9, 9, 9, 18, 18, 18, 27, 27, 27, 31, 31]);

      const nonNext = getDiscardClaims({
        seat: 2,
        discarder: 0,
        tile: discarded,
        handTiles,
        openMelds: [],
        wallRemaining: 10,
      });
      assert.deepEqual(nonNext.chiOptions, []);

      const wrappedNext = getDiscardClaims({
        seat: 0,
        discarder: 3,
        tile: discarded,
        handTiles,
        openMelds: [],
        wallRemaining: 10,
      });
      assert.equal(wrappedNext.chiOptions.length, 1);
      assert.deepEqual(wrappedNext.chiOptions[0].indices, [3, 5]);
    });

    it('respects suit edges (1/2 and 8/9) and rejects honor chi', () => {
      // 1P (index 9) should not wrap with 8W/9W (indices 7, 8)
      const chiEdgeLow = getDiscardClaims({
        seat: 1,
        discarder: 0,
        tile: tileCopy(9, 0),
        handTiles: tilesFromIndices([7, 8, 10, 11, 18, 18, 18, 27, 27, 27, 31, 31, 32]),
        openMelds: [],
        wallRemaining: 10,
      });
      assert.deepEqual(chiEdgeLow.chiOptions.map((c) => c.indices), [[10, 11]]);

      // 9W (index 8) should not wrap with 1P/2P (indices 9, 10)
      const chiEdgeHigh = getDiscardClaims({
        seat: 1,
        discarder: 0,
        tile: tileCopy(8, 0),
        handTiles: tilesFromIndices([6, 7, 9, 10, 18, 18, 18, 27, 27, 27, 31, 31, 32]),
        openMelds: [],
        wallRemaining: 10,
      });
      assert.deepEqual(chiEdgeHigh.chiOptions.map((c) => c.indices), [[6, 7]]);

      // East (27) cannot be chi'd even with S/W in hand
      const honorChi = getDiscardClaims({
        seat: 1,
        discarder: 0,
        tile: tileCopy(27, 0),
        handTiles: tilesFromIndices([28, 29, 0, 0, 0, 9, 9, 9, 18, 18, 18, 31, 31]),
        openMelds: [],
        wallRemaining: 10,
      });
      assert.deepEqual(honorChi.chiOptions, []);
    });

    it('allows only canWin on final river-bottom discard (wallRemaining === 0)', () => {
      const handTiles = tilesFromIndices([2, 3, 4, 4, 4, 5, 6, 9, 9, 9, 18, 22, 27]);
      const nonWinClaims = getDiscardClaims({
        seat: 1,
        discarder: 0,
        tile: tileCopy(4, 3),
        handTiles,
        openMelds: [],
        wallRemaining: 0,
      });
      assert.equal(nonWinClaims.canWin, false);
      assert.equal(nonWinClaims.kongOption, null);
      assert.equal(nonWinClaims.canPong, false);
      assert.deepEqual(nonWinClaims.chiOptions, []);

      // Winning hand still reports canWin: true at wallRemaining === 0
      const winHand = tilesFromIndices([0, 0, 0, 9, 9, 9, 18, 18, 18, 27, 27, 27, 31]);
      const winClaims = getDiscardClaims({
        seat: 2,
        discarder: 0,
        tile: tileCopy(31, 1),
        handTiles: winHand,
        openMelds: [],
        wallRemaining: 0,
      });
      assert.equal(winClaims.canWin, true);
      assert.equal(winClaims.canPong, false);
      assert.equal(winClaims.kongOption, null);
      assert.deepEqual(winClaims.chiOptions, []);
    });
  });

  describe('getSelfActions', () => {
    it('detects self-draw win, concealed kong, and added kong', () => {
      const openMelds = [openPong(27, 2)];
      const handTiles = [
        tileCopy(0, 0), tileCopy(0, 1), tileCopy(0, 2), tileCopy(0, 3), // concealed kong on 1W
        tileCopy(9, 0), tileCopy(10, 0), tileCopy(11, 0),
        tileCopy(18, 0), tileCopy(19, 0), tileCopy(20, 0),
        tileCopy(27, 3), // upgrades open pong of East
      ];

      const actions = getSelfActions({ handTiles, openMelds, wallRemaining: 12 });
      assert.equal(actions.canWin, false);
      assert.equal(actions.kongOptions.length, 2);
      assert.deepEqual(actions.kongOptions[0], {
        kind: 'concealed',
        index: 0,
        tileIds: [0, 1, 2, 3],
      });
      assert.deepEqual(actions.kongOptions[1], {
        kind: 'added',
        index: 27,
        tileIds: [tileCopy(27, 3).id],
      });

      // Winning hand with wallRemaining === 0 keeps canWin true and disables all kongs
      const winTiles = tilesFromIndices([0, 0, 0, 9, 9, 9, 18, 18, 18, 31, 31]);
      const winActions = getSelfActions({
        handTiles: [...winTiles.slice(0, 10), tileCopy(27, 3)],
        openMelds,
        wallRemaining: 0,
      });
      assert.equal(winActions.canWin, false);
      assert.deepEqual(winActions.kongOptions, []);

      const actualWin = getSelfActions({
        handTiles: winTiles,
        openMelds,
        wallRemaining: 0,
      });
      assert.equal(actualWin.canWin, true);
      assert.deepEqual(actualWin.kongOptions, []);
    });

    it('ignores open chi/kong for added kong and supports multiple simultaneous concealed + added kongs', () => {
      const openMelds = [
        { type: 'chi', fromSeat: 3, tiles: [tileCopy(9, 0), tileCopy(10, 0), tileCopy(11, 0)] },
        { type: 'kong', kongKind: 'discard', fromSeat: 1, tiles: [tileCopy(18, 0), tileCopy(18, 1), tileCopy(18, 2), tileCopy(18, 3)] },
        openPong(27, 2),
        openPong(28, 3),
      ];
      const handTiles = [
        tileCopy(0, 0), tileCopy(0, 1), tileCopy(0, 2), tileCopy(0, 3),
        tileCopy(1, 0), tileCopy(1, 1), tileCopy(1, 2), tileCopy(1, 3),
        tileCopy(27, 3),
        tileCopy(28, 3),
        tileCopy(9, 1), // matches open chi, MUST NOT produce added kong
      ];
      const actions = getSelfActions({ handTiles, openMelds, wallRemaining: 5 });
      assert.deepEqual(
        actions.kongOptions.map((k) => `${k.kind}:${k.index}`),
        ['concealed:0', 'concealed:1', 'added:27', 'added:28'],
      );
    });
  });

  describe('compareClaims', () => {
    it('enforces Win > Kong/Pong > Chi > Pass', () => {
      assert.ok(compareClaims({ type: 'win', seat: 3 }, { type: 'pong', seat: 1 }, 0) < 0);
      assert.ok(compareClaims({ type: 'win', seat: 3 }, { type: 'kong', seat: 1 }, 0) < 0);
      assert.ok(compareClaims({ type: 'pong', seat: 2 }, { type: 'chi', seat: 1 }, 0) < 0);
      assert.ok(compareClaims({ type: 'kong', seat: 2 }, { type: 'chi', seat: 1 }, 0) < 0);
      assert.ok(compareClaims({ type: 'chi', seat: 1 }, { type: 'pass', seat: 2 }, 0) < 0);
      assert.ok(compareClaims({ type: 'chi', seat: 1 }, { type: 'pong', seat: 2 }, 0) > 0);
      assert.equal(compareClaims({ type: 'pong', seat: 1 }, { type: 'kong', seat: 2 }, 0), 0);
    });

    it('breaks double- and triple-win ties from every discarder seat 0..3', () => {
      for (const discarder of [0, 1, 2, 3]) {
        const s1 = (discarder + 1) % 4;
        const s2 = (discarder + 2) % 4;
        const s3 = (discarder + 3) % 4;
        assert.ok(compareClaims({ type: 'win', seat: s1 }, { type: 'win', seat: s2 }, discarder) < 0);
        assert.ok(compareClaims({ type: 'win', seat: s2 }, { type: 'win', seat: s3 }, discarder) < 0);
        assert.ok(compareClaims({ type: 'win', seat: s1 }, { type: 'win', seat: s3 }, discarder) < 0);
        assert.ok(compareClaims({ type: 'win', seat: s3 }, { type: 'win', seat: s1 }, discarder) > 0);
        assert.equal(compareClaims({ type: 'win', seat: s2 }, { type: 'win', seat: s2 }, discarder), 0);
      }
    });
  });

  describe('hk-old-style variant seam', () => {
    it('exports HK variant constants', () => {
      assert.deepEqual(VALID_VARIANTS, ['barebones-v1', 'hk-old-style', 'fuzhou']);
      assert.deepEqual(DEFAULT_HK_CONFIG, { variant: 'hk-old-style', minFan: 3, maxFan: 10 });
      assert.deepEqual(HK_MIN_FAN_OPTIONS, [0, 1, 2, 3, 4, 5]);
      assert.deepEqual(HK_MAX_FAN_OPTIONS, [8, 10, 13]);
    });

    it('accepts Thirteen Orphans only when variant is hk-old-style', () => {
      const orphans = countsOf([0, 8, 9, 17, 18, 26, 27, 28, 29, 30, 31, 32, 33, 27]);
      assert.equal(isWinningHand(orphans, 0), false);
      assert.equal(isWinningHand(orphans, 0, { variant: 'barebones-v1' }), false);
      assert.equal(isWinningHand(orphans, 0, { variant: 'hk-old-style' }), true);
    });

    it('gates discard and self wins by minFan in hk-old-style', () => {
      // Open mixed-suit hand with 1 non-matching flower -> 0 fan (no common_hand because open pong, no concealed, no flowers bonus)
      const handTiles = tilesFromIndices([1, 2, 3, 12, 12, 21, 22, 23, 13, 13]);
      // wait: 3 + 2 + 3 + 2 = 10 tiles (1 open pong of 5W => 13 total)
      const openMelds = [openPong(4)];
      const discardWinTile = tileCopy(13, 2); // 5P -> completes 5P triplet? Wait 12,12 + 13,13,13 (0 fan regular!)
      const hkDeck = createDeck({ includeBonus: true });
      const nonMatchingFlower = hkDeck[137]; // F2 (value 2) for seat 0 (East=1)

      const blocked = getDiscardClaims({
        seat: 0,
        discarder: 2,
        tile: discardWinTile,
        handTiles,
        openMelds,
        wallRemaining: 12,
        ctx: {
          variant: 'hk-old-style',
          minFan: 3,
          maxFan: 10,
          flowers: [nonMatchingFlower],
          seatWind: 0,
          roundWind: 0,
        },
      });
      assert.equal(blocked.canWin, false);

      // With minFan: 0, same chicken hand is legal
      const allowedZero = getDiscardClaims({
        seat: 0,
        discarder: 2,
        tile: discardWinTile,
        handTiles,
        openMelds,
        wallRemaining: 12,
        ctx: {
          variant: 'hk-old-style',
          minFan: 0,
          maxFan: 10,
          flowers: [nonMatchingFlower],
          seatWind: 0,
          roundWind: 0,
        },
      });
      assert.equal(allowedZero.canWin, true);

      // Self-draw with No Flowers (2) + Self-Draw (1) = 3 fan -> meets minFan: 3!
      const selfHand = [...handTiles, discardWinTile];
      const selfAllowed = getSelfActions({
        handTiles: [...selfHand, hkDeck[136]], // also ensure bonus tile is ignored cleanly
        openMelds,
        wallRemaining: 12,
        ctx: {
          variant: 'hk-old-style',
          minFan: 3,
          maxFan: 10,
          flowers: [],
          seatWind: 0,
          roundWind: 0,
        },
      });
      assert.equal(selfAllowed.canWin, true);

      // Self-draw with non-matching flower -> Self-Draw (1) only -> blocked at minFan: 3
      const selfBlocked = getSelfActions({
        handTiles: selfHand,
        openMelds,
        wallRemaining: 12,
        ctx: {
          variant: 'hk-old-style',
          minFan: 3,
          maxFan: 10,
          flowers: [nonMatchingFlower],
          seatWind: 0,
          roundWind: 0,
        },
      });
      assert.equal(selfBlocked.canWin, false);

      // Exact minFan boundary across 0..5 using non-matching flower (discard=0F, self=1F) vs Self-Draw + No Flowers (3F)
      for (const minFan of [0, 1, 2, 3, 4, 5]) {
        const resDiscard0 = getDiscardClaims({
          seat: 0,
          discarder: 2,
          tile: discardWinTile,
          handTiles,
          openMelds,
          wallRemaining: 12,
          ctx: { variant: 'hk-old-style', minFan, maxFan: 10, flowers: [nonMatchingFlower], seatWind: 0, roundWind: 0 },
        });
        assert.equal(resDiscard0.canWin, 0 >= minFan, `discard 0F with minFan=${minFan}`);

        const resSelf3 = getSelfActions({
          handTiles: selfHand,
          openMelds,
          wallRemaining: 12,
          ctx: { variant: 'hk-old-style', minFan, maxFan: 10, flowers: [], seatWind: 0, roundWind: 0 },
        });
        assert.equal(resSelf3.canWin, 3 >= minFan, `self 3F with minFan=${minFan}`);
      }

      // Kong replacement (+1) + Last Tile (+1) + Self-Draw (+1) = 3F pushes a 0F base over minFan: 3
      const boosted = getSelfActions({
        handTiles: selfHand,
        openMelds,
        wallRemaining: 0,
        ctx: {
          variant: 'hk-old-style',
          minFan: 3,
          maxFan: 10,
          flowers: [nonMatchingFlower],
          isKongReplacement: true,
          seatWind: 0,
          roundWind: 0,
        },
      });
      assert.equal(boosted.canWin, true);
      assert.deepEqual(boosted.kongOptions, []);

      // Heavenly Hand (13F) passes even minFan: 5
      const heavenly = getSelfActions({
        handTiles: selfHand,
        openMelds: [],
        wallRemaining: 60,
        ctx: { variant: 'hk-old-style', minFan: 5, maxFan: 8, flowers: [nonMatchingFlower], isFirstTurn: true, isDealer: true, seatWind: 0, roundWind: 0 },
      });
      assert.equal(heavenly.canWin, false); // only 11 tiles without 1 open meld!
      const heavenly14 = tilesFromIndices([1, 2, 3, 4, 4, 4, 12, 12, 13, 13, 13, 21, 22, 23]);
      assert.equal(getSelfActions({
        handTiles: heavenly14,
        openMelds: [],
        wallRemaining: 60,
        ctx: { variant: 'hk-old-style', minFan: 5, maxFan: 8, flowers: [nonMatchingFlower], isFirstTurn: true, isDealer: true, seatWind: 0, roundWind: 0 },
      }).canWin, true);
    });
  });
});
