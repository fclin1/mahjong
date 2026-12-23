'use strict';

const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const { createDeck } = require('../game/tiles');
const { getDiscardClaims } = require('../game/rules');
const { chooseSelfAction, chooseClaim, chooseDiscard } = require('../game/bot');

const DECK = createDeck();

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

describe('game/bot', () => {
  describe('chooseSelfAction', () => {
    it('always chooses win when canWin is true even if kongOptions exist', () => {
      const action = chooseSelfAction({
        handTiles: [],
        openMelds: [],
        selfActions: {
          canWin: true,
          kongOptions: [{ kind: 'concealed', index: 0, tileIds: [0, 1, 2, 3] }],
        },
      });
      assert.deepEqual(action, { type: 'win' });
    });

    it('declares an available kong (preferring added over concealed) and returns null otherwise', () => {
      const kong = chooseSelfAction({
        handTiles: [],
        openMelds: [],
        selfActions: {
          canWin: false,
          kongOptions: [
            { kind: 'concealed', index: 0, tileIds: [0, 1, 2, 3] },
            { kind: 'added', index: 27, tileIds: [111] },
          ],
        },
      });
      assert.deepEqual(kong, { type: 'kong', kind: 'added', index: 27, tileIds: [111] });

      const none = chooseSelfAction({
        handTiles: [],
        openMelds: [],
        selfActions: { canWin: false, kongOptions: [] },
      });
      assert.equal(none, null);
      assert.equal(chooseSelfAction({ handTiles: [], openMelds: [], selfActions: null }), null);

      const concealedOnly = chooseSelfAction({
        handTiles: [],
        openMelds: [],
        selfActions: {
          canWin: false,
          kongOptions: [{ kind: 'concealed', index: 5, tileIds: [20, 21, 22, 23] }],
        },
      });
      assert.deepEqual(concealedOnly, { type: 'kong', kind: 'concealed', index: 5, tileIds: [20, 21, 22, 23] });
    });
  });

  describe('chooseClaim', () => {
    it('always claims win when available', () => {
      const handTiles = tilesFromIndices([0, 0, 0, 9, 9, 9, 18, 18, 18, 27, 27, 27, 31]);
      const discardedTile = tileCopy(31, 1);
      const claims = getDiscardClaims({
        seat: 1,
        discarder: 0,
        tile: discardedTile,
        handTiles,
        openMelds: [],
        wallRemaining: 15,
      });

      assert.deepEqual(
        chooseClaim({ handTiles, openMelds: [], claims, discardedTile }),
        { type: 'win' },
      );
    });

    it('claims discard kong when holding 3 matching tiles and wallRemaining > 0', () => {
      const handTiles = tilesFromIndices([4, 4, 4, 9, 9, 9, 18, 19, 20, 27, 28, 31, 32]);
      const discardedTile = tileCopy(4, 3);
      const claims = getDiscardClaims({
        seat: 2,
        discarder: 0,
        tile: discardedTile,
        handTiles,
        openMelds: [],
        wallRemaining: 10,
      });

      const decision = chooseClaim({ handTiles, openMelds: [], claims, discardedTile });
      assert.deepEqual(decision, {
        type: 'kong',
        kind: 'discard',
        index: 4,
        tileIds: claims.kongOption.tileIds,
      });
    });

    it('passes when chi would only trade an already-complete sequence for an open one', () => {
      // Hand already contains complete sequence 4W 5W 6W (indices 3, 4, 5)
      const handTiles = tilesFromIndices([3, 4, 5, 9, 9, 9, 18, 18, 18, 27, 27, 31, 32]);
      const discardedTile = tileCopy(4, 1); // 5W: chi option [3, 5] breaks 3-4-5 into open 3-4-5 + orphan 4
      const claims = getDiscardClaims({
        seat: 1,
        discarder: 0,
        tile: discardedTile,
        handTiles,
        openMelds: [],
        wallRemaining: 20,
      });

      assert.ok(claims.chiOptions.length > 0);
      assert.deepEqual(
        chooseClaim({ handTiles, openMelds: [], claims, discardedTile }),
        { type: 'pass' },
      );
    });

    it('claims pong or chi when it cleanly completes a meld without hurting hand shape', () => {
      // Isolated pair of Red Dragons (31, 31) with isolated junk -> should pong
      const pongHand = tilesFromIndices([31, 31, 0, 8, 9, 17, 18, 26, 27, 28, 29, 30, 32]);
      const rdTile = tileCopy(31, 2);
      const pongClaims = getDiscardClaims({
        seat: 2,
        discarder: 0,
        tile: rdTile,
        handTiles: pongHand,
        openMelds: [],
        wallRemaining: 25,
      });
      assert.deepEqual(
        chooseClaim({ handTiles: pongHand, openMelds: [], claims: pongClaims, discardedTile: rdTile }),
        { type: 'pong' },
      );

      // Clean open-ended wait 4W 5W (indices 3, 4) with 6W discarded -> should chi
      const chiHand = tilesFromIndices([3, 4, 9, 9, 9, 18, 18, 18, 27, 27, 28, 30, 32]);
      const sixW = tileCopy(5, 0);
      const chiClaims = getDiscardClaims({
        seat: 1,
        discarder: 0,
        tile: sixW,
        handTiles: chiHand,
        openMelds: [],
        wallRemaining: 25,
      });
      const chiDecision = chooseClaim({
        handTiles: chiHand,
        openMelds: [],
        claims: chiClaims,
        discardedTile: sixW,
      });
      assert.equal(chiDecision.type, 'chi');
      assert.deepEqual(chiDecision.tileIds, chiClaims.chiOptions[0].tileIds);
    });

    it('passes when no claims are available', () => {
      const decision = chooseClaim({
        handTiles: tilesFromIndices([0, 1, 2]),
        openMelds: [],
        claims: { canWin: false, kongOption: null, canPong: false, chiOptions: [] },
        discardedTile: tileCopy(27, 0),
      });
      assert.deepEqual(decision, { type: 'pass' });
      assert.deepEqual(
        chooseClaim({ handTiles: [], openMelds: [], claims: null, discardedTile: null }),
        { type: 'pass' },
      );
    });

    it('ignores malformed/illegal kong and chi options including duplicate chi tileIds', () => {
      const handTiles = tilesFromIndices([3, 4, 27, 28, 29, 30, 31]);
      const decision = chooseClaim({
        handTiles,
        openMelds: [],
        claims: {
          canWin: false,
          kongOption: { kind: 'discard', index: 4, tileIds: [999, 998, 997] },
          canPong: true, // only 1 copy of index 4 in hand -> illegal!
          chiOptions: [
            { tileIds: [tileCopy(3, 0).id, tileCopy(3, 0).id], indices: [3, 3] }, // duplicate id!
          ],
        },
        discardedTile: tileCopy(4, 1),
      });
      assert.deepEqual(decision, { type: 'pass' });
    });

    it('picks the best multi-Chi option and respects HK wind/dragon priorities', () => {
      const handTiles = tilesFromIndices([2, 3, 5, 6, 9, 9, 9, 18, 18, 18, 27, 29, 31]);
      const discardedFiveW = tileCopy(4, 1);
      const hkDeck = createDeck({ includeBonus: true });
      const claims = getDiscardClaims({
        seat: 1,
        discarder: 0,
        tile: discardedFiveW,
        handTiles: [...handTiles, hkDeck[136]],
        openMelds: [],
        wallRemaining: 20,
      });
      assert.ok(claims.chiOptions.length >= 2);
      const choice = chooseClaim({
        handTiles,
        openMelds: [],
        claims,
        discardedTile: discardedFiveW,
        ctx: { variant: 'hk-old-style', seatWind: 0, roundWind: 0 },
      });
      assert.equal(choice.type, 'chi');
      assert.ok(claims.chiOptions.some((c) => c.tileIds[0] === choice.tileIds[0] && c.tileIds[1] === choice.tileIds[1]));

      // Already complete sequence with junk in HK mode still passes useless Chi
      const completeHand = tilesFromIndices([3, 4, 5, 9, 9, 9, 18, 18, 18, 27, 27, 31, 32]);
      const fiveW = tileCopy(4, 2);
      const chiOnly = getDiscardClaims({ seat: 1, discarder: 0, tile: fiveW, handTiles: completeHand, openMelds: [], wallRemaining: 20 });
      assert.deepEqual(
        chooseClaim({ handTiles: completeHand, openMelds: [], claims: chiOnly, discardedTile: fiveW, ctx: { variant: 'hk-old-style', seatWind: 0, roundWind: 0 } }),
        { type: 'pass' },
      );
    });
  });

  describe('chooseDiscard', () => {
    it('discards isolated winds/dragons before terminals and connected suited tiles', () => {
      const handTiles = tilesFromIndices([
        0, 1, 2, // complete sequence
        9, 9, 9, // triplet
        18, 19, // connected suit
        22, 22, // pair
        8, // isolated terminal 9W
        27, // isolated wind E
        4, // isolated mid-suit 5W
        33, // isolated dragon WD (Wait: E and WD are both honors)
      ]);
      const tileId = chooseDiscard({ handTiles, openMelds: [] });
      assert.ok(handTiles.some((t) => t.id === tileId));
      const picked = handTiles.find((t) => t.id === tileId);
      assert.ok(picked.index === 27 || picked.index === 33);
    });

    it('prefers discarding a dead honor over a live honor when visibleCounts is supplied', () => {
      const handTiles = tilesFromIndices([0, 1, 2, 9, 10, 11, 18, 19, 20, 22, 22, 27, 31, 4]);
      const visibleCounts = new Array(34).fill(0);
      visibleCounts[31] = 3; // Red dragon completely dead
      const tileId = chooseDiscard({ handTiles, openMelds: [], visibleCounts });
      assert.equal(DECK[tileId].index, 31);
    });

    it('discards isolated terminal before connected mid-suit tiles, pairs, and triplets', () => {
      const handTiles = tilesFromIndices([
        1, 2, // 2W 3W
        4, 5, // 5W 6W
        9, 9, // pair 1P
        18, 18, 18, // triplet 1S
        22, 23, 24, // 5S 6S 7S
        17, // isolated terminal 9P
        13, // isolated mid-suit 5P
      ]);
      const tileId = chooseDiscard({ handTiles, openMelds: [] });
      assert.equal(DECK[tileId].index, 17);
    });

    it('discards the duplicate tile in 1W-1W-2W-3W instead of breaking the sequence', () => {
      const noHonor = tilesFromIndices([0, 0, 1, 2, 9, 9, 9, 18, 19, 20, 22, 23, 24, 25]);
      const tileId = chooseDiscard({ handTiles: noHonor, openMelds: [] });
      assert.ok(noHonor.some((t) => t.id === tileId));
      // Best extra floating tile is either 0 (leaving 0-1-2) or 25 (leaving 22-23-24), never breaking 9-9-9 or 18-19-20
      const pickedIdx = DECK[tileId].index;
      assert.ok(pickedIdx === 0 || pickedIdx === 25, `unexpected discard index ${pickedIdx}`);
    });

    it('always returns a tileId present in handTiles for single-tile and general hands', () => {
      const single = [tileCopy(12, 2)];
      assert.equal(chooseDiscard({ handTiles: single, openMelds: [] }), single[0].id);

      assert.throws(() => chooseDiscard({ handTiles: [], openMelds: [] }));
    });

    it('values dragons and seat/round winds higher in hk-old-style than junk winds', () => {
      // Seat=East (0), Round=East (0). Hand has isolated Red Dragon (31), West Wind (29, junk), East Wind (27, double), plus melds/pairs
      const handTiles = tilesFromIndices([0, 1, 2, 9, 10, 11, 18, 19, 20, 22, 22, 27, 29, 31]);
      const tileId = chooseDiscard({
        handTiles,
        openMelds: [],
        ctx: { variant: 'hk-old-style', seatWind: 0, roundWind: 0 },
      });
      assert.equal(DECK[tileId].index, 29);

      // Even compared against an isolated terminal (9W = index 8), HK bot discards 9W before Red Dragon (31) or Double East (27)
      const withTerminal = tilesFromIndices([0, 1, 2, 9, 10, 11, 18, 19, 20, 22, 22, 8, 27, 31]);
      const termId = chooseDiscard({
        handTiles: withTerminal,
        openMelds: [],
        ctx: { variant: 'hk-old-style', seatWind: 0, roundWind: 0 },
      });
      assert.equal(DECK[termId].index, 8);
    });

    it('never selects bonus tiles and handles 4 identical copies cleanly', () => {
      const hkDeck = createDeck({ includeBonus: true });
      const withBonus = [
        hkDeck[136],
        hkDeck[140],
        ...tilesFromIndices([0, 0, 0, 0, 9, 10, 11, 18, 19, 20, 22, 22, 27]),
      ];
      const tileId = chooseDiscard({ handTiles: withBonus, openMelds: [] });
      assert.ok(tileId < 136);
      assert.ok(withBonus.some((t) => t.id === tileId));
      assert.equal(DECK[tileId].index, 27);

      const fourOnly = [tileCopy(5, 0), tileCopy(5, 1), tileCopy(5, 2), tileCopy(5, 3)];
      const pickedFour = chooseDiscard({ handTiles: fourOnly, openMelds: [] });
      assert.ok(fourOnly.some((t) => t.id === pickedFour));
    });
  });
});
