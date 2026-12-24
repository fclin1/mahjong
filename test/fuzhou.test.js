'use strict';

const { describe, it } = require('node:test');
const assert = require('node:assert/strict');

const {
  TOTAL_TILES_FUZHOU,
  SUITED_KIND_COUNT,
  KIND_COUNT,
  createDeck,
  countByIndex,
  isBonusTile,
  isHonorTile,
  isFuzhouBonusTile,
} = require('../game/tiles');
const {
  STARTING_POINTS,
  BASE_POINTS,
  BASE_RESERVED_WALL,
  FUZHOU_SCORING_GUIDE,
  countHonorQuads,
  scoreFuzhouFlowers,
  computeReservedWallCount,
  analyzeFuzhouHandShape,
  isFuzhouWinningHand,
  canWinQiangjin,
  evaluateFuzhouHand,
  computeFuzhouPayout,
  evaluateLiveFuzhouStatus,
} = require('../game/fuzhouScoring');
const {
  VALID_VARIANTS,
  isWinningHand,
  getDiscardClaims,
  getSelfActions,
  compareClaims,
} = require('../game/rules');
const { chooseSelfAction, chooseClaim, chooseDiscard } = require('../game/bot');
const { createEngine } = require('../game/engine');

function takeByIndices(deck, indices) {
  const used = new Set();
  const result = [];
  for (const idx of indices) {
    const tile = deck.find((t) => t.index === idx && !used.has(t.id));
    assert.ok(tile, `Could not find unused tile with index ${idx}`);
    used.add(tile.id);
    result.push(tile);
  }
  return result;
}

function makeCounts(indices) {
  const counts = new Array(KIND_COUNT).fill(0);
  for (const idx of indices) counts[idx] += 1;
  return counts;
}

function createFakeScheduler() {
  let nextId = 1;
  const tasks = new Map();
  return {
    setTimeout(fn, ms) {
      const id = nextId++;
      tasks.set(id, { fn, ms });
      return id;
    },
    clearTimeout(id) {
      tasks.delete(id);
    },
    runAll(limit = 5000) {
      let ran = 0;
      while (tasks.size > 0 && ran < limit) {
        const [id, task] = tasks.entries().next().value;
        tasks.delete(id);
        ran += 1;
        task.fn();
      }
      return ran;
    },
    size() {
      return tasks.size;
    },
  };
}

function buildRiggedFuzhouDeck({ hands, bonusReplacements = [], tailBonus = [], jinIndex = 0, dealerExtraIndex = 1, remainingFill }) {
  const full = createDeck({ includeBonus: true });
  const used = new Set();
  const pick = (idx) => {
    const tile = full.find((t) => t.index === idx && !used.has(t.id));
    if (!tile) throw new Error(`No unused tile for index ${idx}`);
    used.add(tile.id);
    return tile;
  };

  // Deal 16 rounds × 4 seats from head (starting at dealerSeat 0)
  const head = [];
  for (let r = 0; r < 16; r++) {
    for (let s = 0; s < 4; s++) {
      head.push(pick(hands[s][r]));
    }
  }
  // Dealer's 17th draw (shifted from head after jin is popped from tail)
  head.push(pick(dealerExtraIndex));

  // Reserved tail items popped in pop() order (end of array popped first):
  // 1) bonusReplacements (for initial hand bonus tiles)
  // 2) tailBonus (flipped during Open Jin -> routed to dealer)
  // 3) jinTile (the suited Jin wildcard)
  const jinTile = pick(jinIndex);
  const tailPopOrder = [...bonusReplacements.map(pick), ...tailBonus.map(pick), jinTile];
  const tail = tailPopOrder.slice().reverse();

  const rest = full.filter((t) => !used.has(t.id));
  if (typeof remainingFill === 'function') {
    remainingFill(rest);
  }
  return [...head, ...rest, ...tail];
}

function setupFuzhouRoom({ deckFactory, randInt = (min) => min, scheduler = createFakeScheduler() } = {}) {
  const engine = createEngine({
    setTimeout: scheduler.setTimeout,
    clearTimeout: scheduler.clearTimeout,
    randInt,
    deckFactory,
  });
  const c0 = engine.createRoom({ socketId: 's0', displayName: 'Alice' });
  assert.equal(engine.setRoomConfig({ socketId: 's0', variant: 'fuzhou' }).ok, true);
  engine.joinRoom({ socketId: 's1', roomCode: c0.roomCode, displayName: 'Bob' });
  engine.joinRoom({ socketId: 's2', roomCode: c0.roomCode, displayName: 'Carol' });
  engine.joinRoom({ socketId: 's3', roomCode: c0.roomCode, displayName: 'Dave' });
  const start = engine.startGame({ socketId: 's0' });
  assert.equal(start.ok, true);
  return { engine, room: start.room, code: c0.roomCode, scheduler };
}

describe('Fuzhou tiles helpers', () => {
  it('classifies all 28 honors and 8 flowers/seasons as Fuzhou bonus tiles without altering isBonusTile', () => {
    const deck = createDeck({ includeBonus: true });
    assert.equal(deck.length, TOTAL_TILES_FUZHOU);
    assert.equal(SUITED_KIND_COUNT, 27);
    assert.equal(deck.filter(isFuzhouBonusTile).length, 36);
    assert.equal(deck.filter(isHonorTile).length, 28);
    assert.equal(deck.filter(isBonusTile).length, 8);
    assert.equal(deck.filter((t) => !isFuzhouBonusTile(t)).length, 108);
    assert.equal(isFuzhouBonusTile(null), false);
    assert.equal(VALID_VARIANTS.includes('fuzhou'), true);
  });
});

describe('game/fuzhouScoring', () => {
  it('exports guide metadata consistent with constants', () => {
    assert.equal(STARTING_POINTS, 500);
    assert.equal(BASE_POINTS, 3);
    assert.equal(BASE_RESERVED_WALL, 18);
    assert.ok(Array.isArray(FUZHOU_SCORING_GUIDE.winTiers));
    assert.ok(Array.isArray(FUZHOU_SCORING_GUIDE.bonuses));
    assert.ok(Array.isArray(FUZHOU_SCORING_GUIDE.notes));
  });

  it('scores honor quads, complete flower/season sets, and reserved wall growth', () => {
    const deck = createDeck({ includeBonus: true });
    // 4 Easts (27) + 4 Flowers (34..37) + 1 Red Dragon (31)
    const flowers = takeByIndices(deck, [27, 27, 27, 27, 34, 35, 36, 37, 31]);
    assert.equal(countHonorQuads(flowers), 1);
    const fScore = scoreFuzhouFlowers(flowers);
    assert.deepEqual(fScore, {
      count: 9,
      honorQuads: 1,
      allFlowers: true,
      allSeasons: false,
      points: 9 + 2 + 2,
    });

    const seats = [
      {
        openMelds: [
          { type: 'kong', kongKind: 'discard' },
          { type: 'kong', kongKind: 'concealed' },
        ],
        flowers,
      },
      { openMelds: [], flowers: [] },
      { openMelds: [], flowers: [] },
      { openMelds: [], flowers: [] },
    ];
    // Base 17 (with jinTile popped) + 1 open kong + 2 concealed kong + 2 honor quad = 22
    assert.equal(computeReservedWallCount(seats, true), 22);
    assert.equal(computeReservedWallCount(seats, false), 23);
  });

  it('recognizes wildcard sequences (including leading Jin), Jinque, Sanjindao, and Jinlong without mutating input', () => {
    // Pure 5 melds + 1 pair (no Jin): 123W 456W 789P 123S 456S 99S (jin = 8W = 7)
    const pureCounts = makeCounts([0, 1, 2, 3, 4, 5, 15, 16, 17, 18, 19, 20, 21, 22, 23, 26, 26]);
    const pureSnap = pureCounts.slice();
    assert.equal(isFuzhouWinningHand(pureCounts, 0, { jinIndex: 7 }), true);
    assert.deepEqual(pureCounts, pureSnap);

    // Leading Jin sequence: [Jin(26), 2W(1), 3W(2)] + 456W 789P 123S 456S 99P (jin = 9S = 26)
    const leadJinCounts = makeCounts([26, 1, 2, 3, 4, 5, 15, 16, 17, 18, 19, 20, 21, 22, 23, 17, 17]);
    assert.equal(isFuzhouWinningHand(leadJinCounts, 0, { jinIndex: 26 }), true);

    // Double leading Jin sequence: [Jin, Jin, 3W(2)] + 456W 789P 123S 456S 99P
    const twoLeadJin = makeCounts([26, 26, 2, 3, 4, 5, 15, 16, 17, 18, 19, 20, 21, 22, 23, 17, 17]);
    const shape2 = analyzeFuzhouHandShape(twoLeadJin, 0, 26);
    assert.equal(shape2.validStandard, true);
    assert.equal(shape2.isJinque, false);

    // Jinque: 2 Jins as pair + 5 melds (123W 456W 789P 123S 456S + Jin,Jin)
    const jinqueCounts = makeCounts([0, 1, 2, 3, 4, 5, 15, 16, 17, 18, 19, 20, 21, 22, 23, 26, 26]);
    const shapeQ = analyzeFuzhouHandShape(jinqueCounts, 0, 26);
    assert.equal(shapeQ.validStandard, true);
    assert.equal(shapeQ.isJinque, true);
    assert.equal(shapeQ.isJinlong, false);

    // Sanjindao: 3 Jins + arbitrary non-matching tiles
    const sanjinGarbage = makeCounts([0, 2, 4, 6, 8, 9, 11, 13, 15, 17, 18, 20, 22, 24, 26, 26, 26]);
    assert.equal(isFuzhouWinningHand(sanjinGarbage, 0, { jinIndex: 26, winType: 'self_draw' }), true);
    assert.equal(isFuzhouWinningHand(sanjinGarbage, 0, { jinIndex: 26, winType: 'discard_win' }), false);

    // Jinlong: 3 Jins as their own natural triplet + 4 valid melds + 1 pair
    const jinlongCounts = makeCounts([0, 1, 2, 3, 4, 5, 15, 16, 17, 18, 19, 20, 23, 23, 26, 26, 26]);
    const shapeL = analyzeFuzhouHandShape(jinlongCounts, 0, 26);
    assert.equal(shapeL.validStandard, true);
    assert.equal(shapeL.isJinlong, true);
    assert.equal(shapeL.isSanjindao, true);

    // Honor tile inside closed hand is rejected
    const withHonor = makeCounts([0, 1, 2, 3, 4, 5, 15, 16, 17, 18, 19, 20, 21, 22, 23, 27, 27]);
    assert.equal(isFuzhouWinningHand(withHonor, 0, { jinIndex: 26 }), false);
    assert.equal(isWinningHand(jinlongCounts, 0, { variant: 'fuzhou', jinIndex: 26 }), true);
  });

  it('evaluates multipliers and zero-sum payouts accurately across all win tiers', () => {
    const deck = createDeck({ includeBonus: true });
    // Jinlong (×6) beats Sanjindao (×3) and Jinque (×4):
    // 2 open kongs (6 tiles) + 11 closed tiles (123P, 456P, 88S, Jin,Jin,Jin) = 17 total
    const jinlongHand = takeByIndices(deck, [15, 16, 17, 18, 19, 20, 23, 23, 26, 26, 26]);
    const flowers = takeByIndices(deck, [27, 27, 27, 27, 38, 39, 40, 41]); // 8 tiles + 2 quad + 2 allSeasons = 12
    const evalL = evaluateFuzhouHand({
      closedTiles: jinlongHand,
      openMelds: [{ type: 'kong', kongKind: 'concealed' }, { type: 'kong', kongKind: 'discard' }],
      flowers,
      jinIndex: 26,
      winType: 'self_draw',
      isDealer: true,
      lianzhuangCount: 2,
    });
    assert.equal(evalL.valid, true);
    assert.equal(evalL.winId, 'jinlong');
    assert.equal(evalL.multiplier, 6);
    // Base 3 + flowers 12 + jin 3 + openKong 1 + concealedKong 2 + lianzhuang 2 = 23
    assert.equal(evalL.baseSum, 23);
    assert.equal(evalL.unitScore, 23 * 6);

    const sdDeltas = computeFuzhouPayout({
      winnerSeat: 1,
      discarderSeat: null,
      winType: 'self_draw',
      unitScore: 20,
    });
    assert.deepEqual(sdDeltas, [-20, 60, -20, -20]);
    assert.equal(sdDeltas.reduce((a, b) => a + b, 0), 0);

    // Discard win: 包三家 (discarder pays all 3 shares)
    const discDeltas = computeFuzhouPayout({
      winnerSeat: 2,
      discarderSeat: 0,
      winType: 'discard_win',
      unitScore: 15,
    });
    assert.deepEqual(discDeltas, [-45, 0, 45, 0]);
    assert.equal(discDeltas.reduce((a, b) => a + b, 0), 0);

    assert.deepEqual(
      computeFuzhouPayout({ winnerSeat: null, discarderSeat: null, winType: 'draw', unitScore: 10 }),
      [0, 0, 0, 0]
    );

    const live = evaluateLiveFuzhouStatus({
      closedTiles: jinlongHand,
      openMelds: [{ type: 'kong', kongKind: 'discard' }],
      flowers,
      jinIndex: 26,
      isDealer: true,
      lianzhuangCount: 1,
      hasDiscardedJin: true,
      reservedWallCount: 20,
    });
    assert.equal(live.jinCount, 3);
    assert.equal(live.honorQuads, 1);
    assert.equal(live.flowerPoints, 12);
    assert.equal(live.currentBase, 3 + 12 + 3 + 1 + 1);
    assert.equal(live.hasDiscardedJin, true);
    assert.equal(live.reservedWallCount, 20);
    assert.equal(live.allFlowers, false);
    assert.equal(live.allSeasons, true);
  });

  it('enforces regression fixes for 5 open melds, Sanjindao size, suitless bonuses, Qiangjin gating, and discard payouts', () => {
    const deck = createDeck({ includeBonus: true });

    // 5 open melds + 1 pair allowed for Fuzhou in isWinningHand
    const pairCounts = makeCounts([0, 0]);
    assert.equal(isWinningHand(pairCounts, 5, { variant: 'fuzhou', jinIndex: 26 }), true);
    assert.equal(isWinningHand(pairCounts, 5, { variant: 'barebones-v1' }), false);

    // Sanjindao rejects invalid closed tile counts (3 tiles, 16 tiles, 16 tiles + honor)
    assert.equal(analyzeFuzhouHandShape(makeCounts([26, 26, 26]), 0, 26).isSanjindao, false);
    assert.equal(isFuzhouWinningHand(makeCounts([26, 26, 26]), 0, { jinIndex: 26, winType: 'self_draw' }), false);
    assert.equal(isFuzhouWinningHand(makeCounts([0, 2, 4, 6, 8, 9, 11, 13, 15, 17, 18, 20, 22, 26, 26, 26]), 0, { jinIndex: 26, winType: 'self_draw' }), false);
    assert.equal(
      evaluateFuzhouHand({
        closedTiles: takeByIndices(deck, [0, 2, 4, 6, 8, 9, 11, 13, 15, 17, 18, 20, 22, 26, 26, 26, 27]),
        openMelds: [],
        jinIndex: 26,
        winType: 'self_draw',
      }).valid,
      false
    );

    // scoreFuzhouFlowers matches countHonorQuads when .suit is omitted
    const suitlessBonuses = [
      { index: 27 }, { index: 27 }, { index: 27 }, { index: 27 },
      { index: 34 }, { index: 35 }, { index: 36 }, { index: 37 },
      { index: 38 }, { index: 39 }, { index: 40 }, { index: 41 },
    ];
    assert.equal(countHonorQuads(suitlessBonuses), 1);
    assert.deepEqual(scoreFuzhouFlowers(suitlessBonuses), {
      count: 12,
      honorQuads: 1,
      allFlowers: true,
      allSeasons: true,
      points: 18,
    });
    const suitlessLive = evaluateLiveFuzhouStatus({ closedTiles: [], openMelds: [], flowers: suitlessBonuses, jinIndex: 26 });
    assert.equal(suitlessLive.allFlowers, true);
    assert.equal(suitlessLive.allSeasons, true);

    // Qiangjin gating: reject discard_win, 3-Jin garbage + 4th Jin, and 2-Jin garbage + 3rd Jin
    const validQ = takeByIndices(deck, [0, 1, 2, 3, 4, 5, 9, 10, 11, 12, 13, 14, 18, 19, 20, 22, 26]);
    assert.equal(canWinQiangjin(validQ, 0, 26), true);
    assert.equal(
      evaluateFuzhouHand({ closedTiles: validQ, openMelds: [], jinIndex: 26, winType: 'discard_win', isQiangjin: true }).winId,
      'pinghu'
    );
    const fourJinGarbage = takeByIndices(deck, [0, 2, 4, 6, 8, 9, 11, 13, 15, 17, 18, 20, 22, 26, 26, 26, 26]);
    assert.equal(canWinQiangjin(fourJinGarbage, 0, 26), false);
    assert.equal(
      evaluateFuzhouHand({ closedTiles: fourJinGarbage, openMelds: [], jinIndex: 26, winType: 'self_draw', isQiangjin: true }).winId,
      'sanjindao'
    );
    const threeJinGarbage = takeByIndices(deck, [0, 2, 4, 6, 8, 9, 11, 13, 15, 17, 18, 20, 22, 24, 26, 26, 26]);
    assert.equal(canWinQiangjin(threeJinGarbage, 0, 26), false);
    assert.equal(
      evaluateFuzhouHand({ closedTiles: threeJinGarbage, openMelds: [], jinIndex: 26, winType: 'self_draw', isQiangjin: true }).winId,
      'sanjindao'
    );

    // computeFuzhouPayout returns zeroes for discard_win with null/undefined/invalid discarderSeat
    assert.deepEqual(computeFuzhouPayout({ winnerSeat: 1, discarderSeat: null, winType: 'discard_win', unitScore: 20 }), [0, 0, 0, 0]);
    assert.deepEqual(computeFuzhouPayout({ winnerSeat: 1, discarderSeat: undefined, winType: 'discard_win', unitScore: 20 }), [0, 0, 0, 0]);
    assert.deepEqual(computeFuzhouPayout({ winnerSeat: 1, discarderSeat: 1, winType: 'discard_win', unitScore: 20 }), [0, 0, 0, 0]);

    // Win tier rank ordering: tianhu (4) > jinlong (3) > qiangjin (2) > jinque (1) > pinghu (0)
    const tiers = Object.fromEntries(FUZHOU_SCORING_GUIDE.winTiers.map((d) => [d.id, d]));
    assert.equal(tiers.tianhu.rank, 4);
    assert.equal(tiers.jinlong.rank, 3);
    assert.equal(tiers.qiangjin.rank, 2);
    assert.equal(tiers.jinque.rank, 1);
    assert.equal(tiers.sanjindao.rank, 1);
    assert.equal(tiers.pinghu.rank, 0);
    assert.ok(tiers.jinlong.description.startsWith('Self-draw'));
    assert.ok(compareClaims({ type: 'win', seat: 3, winRank: tiers.tianhu.rank }, { type: 'win', seat: 1, winRank: tiers.jinlong.rank }, 0) < 0);
    assert.ok(compareClaims({ type: 'win', seat: 3, winRank: tiers.jinlong.rank }, { type: 'win', seat: 1, winRank: tiers.qiangjin.rank }, 0) < 0);
    assert.ok(compareClaims({ type: 'win', seat: 3, winRank: tiers.qiangjin.rank }, { type: 'win', seat: 1, winRank: tiers.jinque.rank }, 0) < 0);
    assert.ok(compareClaims({ type: 'win', seat: 3, winRank: tiers.jinque.rank }, { type: 'win', seat: 1, winRank: tiers.pinghu.rank }, 0) < 0);
  });
});

describe('Fuzhou rules and bot guards', () => {
  it('blocks claims off a discarded Jin, blocks discard wins after discarding Jin, and excludes Jin from Chi/Pong/Kong', () => {
    const deck = createDeck({ includeBonus: true });
    // jinIndex = 1 (2W). Player holds 0 (1W), 2 (3W), 1 (2W), 1 (2W), 1 (2W) -> cannot use 2W for Chi/Pong/Kong!
    const hand = takeByIndices(deck, [0, 1, 1, 1, 3, 4, 5, 15, 16, 17, 18, 19, 20, 21, 22, 23]);
    const discardedJin = deck.find((t) => t.index === 1 && !hand.some((h) => h.id === t.id));
    const ctx = { variant: 'fuzhou', jinIndex: 1, flowers: [], hasDiscardedJin: false };

    const claimsOnJin = getDiscardClaims({
      seat: 1,
      discarder: 0,
      tile: discardedJin,
      handTiles: hand,
      openMelds: [],
      wallRemaining: 30,
      ctx,
    });
    assert.equal(claimsOnJin.canWin, false);
    assert.equal(claimsOnJin.canPong, false);
    assert.equal(claimsOnJin.kongOption, null);
    assert.deepEqual(claimsOnJin.chiOptions, []);

    // Discard of 3W (idx 2): next seat holds 1W (0) + Jin 2W (1), must NOT form Chi [1W, 2W(Jin)]!
    const handNoJinChi = takeByIndices(deck, [0, 1, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22]);
    const tile3W = deck.find((t) => t.index === 2);
    const claimsChi = getDiscardClaims({
      seat: 1,
      discarder: 0,
      tile: tile3W,
      handTiles: handNoJinChi,
      openMelds: [],
      wallRemaining: 30,
      ctx,
    });
    assert.deepEqual(claimsChi.chiOptions, []);

    // Self Kong of Jin tile is forbidden even with 3? (Never 4 Jins anyway, test defensive guard)
    const selfActions = getSelfActions({
      handTiles: hand,
      openMelds: [{ type: 'pong', index: 1, tiles: takeByIndices(deck, [1, 1, 1]) }],
      wallRemaining: 20,
      ctx,
    });
    assert.equal(selfActions.kongOptions.some((o) => o.index === 1), false);

    // hasDiscardedJin blocks discard win while still allowing Pong
    const waitHand = takeByIndices(deck, [0, 1, 2, 3, 4, 5, 15, 16, 17, 18, 19, 20, 21, 22, 23, 26]);
    const winTile = deck.find((t) => t.index === 26 && !waitHand.some((h) => h.id === t.id));
    const blocked = getDiscardClaims({
      seat: 2,
      discarder: 0,
      tile: winTile,
      handTiles: waitHand,
      openMelds: [],
      wallRemaining: 20,
      ctx: { variant: 'fuzhou', jinIndex: 7, flowers: [], hasDiscardedJin: true },
    });
    assert.equal(blocked.canWin, false);

    // compareClaims: Jinque (winRank 1) beats closer normal Win (winRank 0); Qiangjin (2) beats Jinque (1)
    assert.ok(
      compareClaims({ type: 'win', seat: 3, winRank: 1 }, { type: 'win', seat: 1, winRank: 0 }, 0) < 0
    );
    assert.ok(
      compareClaims({ type: 'win', seat: 2, winRank: 2 }, { type: 'win', seat: 1, winRank: 1 }, 0) < 0
    );
    assert.ok(
      compareClaims({ type: 'win', seat: 1, winRank: 1 }, { type: 'win', seat: 2, winRank: 1 }, 0) < 0
    );
  });

  it('bot keeps Jin tiles, never claims discarded Jin except Qiangjin win, and always declares wins', () => {
    const deck = createDeck({ includeBonus: true });
    // Hand has isolated Jin (26) plus suited tiles; bot must NOT discard 26
    const hand = takeByIndices(deck, [26, 0, 1, 2, 3, 4, 5, 9, 10, 11, 18, 19, 20, 12, 13, 14, 17]);
    const discardId = chooseDiscard({
      handTiles: hand,
      openMelds: [],
      ctx: { variant: 'fuzhou', jinIndex: 26 },
    });
    const discarded = hand.find((t) => t.id === discardId);
    assert.ok(discarded);
    assert.notEqual(discarded.index, 26);

    const jinTile = deck.find((t) => t.index === 26 && !hand.some((h) => h.id === t.id));
    assert.deepEqual(
      chooseClaim({
        handTiles: hand,
        claims: { canWin: false, canPong: true, kongOption: null, chiOptions: [] },
        discardedTile: jinTile,
        ctx: { variant: 'fuzhou', jinIndex: 26 },
      }),
      { type: 'pass' }
    );
    assert.deepEqual(
      chooseClaim({
        handTiles: hand,
        claims: { canWin: true, canPong: false, kongOption: null, chiOptions: [] },
        discardedTile: jinTile,
        ctx: { variant: 'fuzhou', jinIndex: 26 },
      }),
      { type: 'win' }
    );
    assert.deepEqual(chooseSelfAction({ selfActions: { canWin: true, kongOptions: [] } }), { type: 'win' });

    // Bot refuses to Pong or Chi into a Jin-only hand (would force discarding a Jin)
    const pongJinOnlyHand = takeByIndices(deck, [4, 4, 26, 26]);
    const disc5W = deck.find((t) => t.index === 4 && !pongJinOnlyHand.some((h) => h.id === t.id));
    const fourOpenMelds = [
      { type: 'pong', tiles: [] },
      { type: 'pong', tiles: [] },
      { type: 'pong', tiles: [] },
      { type: 'pong', tiles: [] },
    ];
    assert.deepEqual(
      chooseClaim({
        handTiles: pongJinOnlyHand,
        openMelds: fourOpenMelds,
        claims: { canWin: false, kongOption: null, canPong: true, chiOptions: [] },
        discardedTile: disc5W,
        ctx: { variant: 'fuzhou', jinIndex: 26 },
      }),
      { type: 'pass' }
    );
    const chiJinOnlyHand = takeByIndices(deck, [3, 5, 26, 26]);
    assert.deepEqual(
      chooseClaim({
        handTiles: chiJinOnlyHand,
        openMelds: fourOpenMelds,
        claims: {
          canWin: false,
          kongOption: null,
          canPong: false,
          chiOptions: [{ tileIds: [chiJinOnlyHand[0].id, chiJinOnlyHand[1].id], indices: [3, 5] }],
        },
        discardedTile: disc5W,
        ctx: { variant: 'fuzhou', jinIndex: 26 },
      }),
      { type: 'pass' }
    );
    // Defensive guard against a synthetic discard Kong option on jinIndex even if discardedTile is omitted
    assert.deepEqual(
      chooseClaim({
        handTiles: takeByIndices(deck, [26, 26, 26, 0]),
        openMelds: fourOpenMelds,
        claims: { canWin: false, kongOption: { kind: 'discard', index: 26, tileIds: [104, 105, 106] }, canPong: false, chiOptions: [] },
        discardedTile: undefined,
        ctx: { variant: 'fuzhou', jinIndex: 26 },
      }),
      { type: 'pass' }
    );
  });
});

describe('Fuzhou engine integration', () => {
  it('deals 16/17 suited tiles, routes flipped bonus tiles during Open Jin to dealer, and enforces Jin discard restrictions', () => {
    const deck = buildRiggedFuzhouDeck({
      hands: [
        [27, 34, 1, 2, 3, 4, 5, 9, 10, 11, 12, 13, 14, 18, 19, 20], // dealer has 2 bonus tiles (E, F1)
        [0, 0, 1, 2, 3, 4, 5, 9, 10, 11, 12, 13, 14, 18, 19, 20],
        [0, 1, 2, 3, 4, 5, 9, 10, 11, 12, 13, 14, 18, 19, 20, 26], // seat 2 holds 1-away wait on 26
        [6, 6, 7, 7, 8, 8, 15, 15, 16, 16, 21, 22, 23, 24, 25, 25],
      ],
      bonusReplacements: [6, 7], // replaces dealer's initial E (27) and F1 (34)
      tailBonus: [31], // flipped before jinIndex -> goes to dealer!
      jinIndex: 26, // 9S
      dealerExtraIndex: 26, // dealer draws a Jin (9S) as 17th tile!
    });

    const { engine, room } = setupFuzhouRoom({ deckFactory: () => deck });
    assert.equal(room.jinTile.index, 26);
    assert.equal(room.seats[0].hand.length, 17);
    assert.equal(room.seats[1].hand.length, 16);
    assert.equal(room.seats[2].hand.length, 16);
    assert.equal(room.seats[3].hand.length, 16);

    for (const s of room.seats) {
      assert.equal(s.score, 500);
      assert.equal(s.hand.some(isFuzhouBonusTile), false);
    }
    // Dealer got initial E (27), F1 (34), plus RD (31) flipped while opening Jin
    assert.ok(room.seats[0].flowers.some((t) => t.index === 27));
    assert.ok(room.seats[0].flowers.some((t) => t.index === 34));
    assert.ok(room.seats[0].flowers.some((t) => t.index === 31));

    // Check snapshot privacy and wall count excludes reserved wall (17)
    const snap0 = engine.buildSnapshotForSeat(room, 0);
    assert.equal(snap0.fuzhou.jinIndex, 26);
    assert.equal(snap0.fuzhou.reservedWallCount, 17);
    assert.equal(snap0.wallCount, room.wall.length - 17);
    for (const s of snap0.seats) {
      for (const secret of ['hand', 'drawnTileId', 'availableActions', 'fuzhouLive', 'hkLiveFan', 'token', 'socketId']) {
        assert.equal(secret in s, false);
      }
    }

    // Dealer discards the drawn Jin (index 26) -> sets discardedJin=true, opponents cannot claim it
    const jinInDealerHand = room.seats[0].hand.find((t) => t.index === 26);
    const dRes = engine.discard({ socketId: 's0', actionSeq: room.actionSeq, tileId: jinInDealerHand.id });
    assert.equal(dRes.ok, true);
    assert.equal(room.seats[0].discardedJin, true);
  });

  it('supports dealer opening-turn Qiangjin and non-dealer Qiangjin on dealer first discard', () => {
    // A. Dealer opening-turn Qiangjin (0 Jins in hand; discards 25, swaps in face-up jinTile 26 to pair with 24!)
    const dealerQDeck = buildRiggedFuzhouDeck({
      hands: [
        // 123W 456W 123P 456P 123S + 7S(24) + garbage 8S(25); cannot win as-is, swaps 25 for jinTile 26 -> wins!
        [0, 1, 2, 3, 4, 5, 9, 10, 11, 12, 13, 14, 18, 19, 20, 24],
        [6, 6, 7, 7, 8, 8, 15, 15, 16, 16, 21, 21, 22, 22, 23, 23],
        [6, 7, 8, 15, 16, 17, 21, 22, 23, 24, 24, 25, 25, 0, 3, 9],
        [1, 2, 4, 5, 10, 11, 13, 14, 17, 17, 18, 19, 20, 24, 25, 23],
      ],
      jinIndex: 26,
      dealerExtraIndex: 25,
    });
    const a = setupFuzhouRoom({ deckFactory: () => dealerQDeck });
    const snapDealer = a.engine.buildSnapshotForSeat(a.room, 0);
    assert.equal(snapDealer.availableActions.canWin, true);
    assert.equal(snapDealer.availableActions.winKind, 'qiangjin');
    assert.equal(a.engine.action({ socketId: 's0', actionSeq: a.room.actionSeq, type: 'win' }).ok, true);
    assert.equal(a.room.phase, 'ROUND_END');
    assert.equal(a.room.roundResult.fuzhouScore.winId, 'qiangjin');
    assert.equal(a.room.roundResult.fuzhouScore.multiplier, 5);
    assert.equal(a.room.roundResult.winningHand.length, 17);
    assert.equal(a.room.roundResult.fuzhouScore.pointDeltas.reduce((x, y) => x + y, 0), 0);
    // lianzhuangCount stays 0 during ROUND_END and increments on playAgain()
    assert.equal(a.room.lianzhuangCount, 0);
    assert.equal(a.engine.playAgain({ socketId: 's0' }).ok, true);
    assert.equal(a.room.dealerSeat, 0);
    assert.equal(a.room.lianzhuangCount, 1);

    // B. Non-dealer Qiangjin on dealer's very first discard
    const guestQDeck = buildRiggedFuzhouDeck({
      hands: [
        [6, 6, 7, 7, 8, 8, 15, 15, 16, 16, 21, 21, 22, 22, 23, 23],
        // Seat 1 is 1 tile short (needs jinTile 26 to complete pair 26,26)
        [0, 1, 2, 3, 4, 5, 9, 10, 11, 12, 13, 14, 18, 19, 20, 26],
        [6, 7, 8, 15, 16, 17, 21, 22, 23, 24, 24, 25, 25, 0, 3, 9],
        [1, 2, 4, 5, 10, 11, 13, 14, 17, 17, 18, 19, 20, 24, 25, 23],
      ],
      jinIndex: 26,
      dealerExtraIndex: 17,
    });
    const b = setupFuzhouRoom({ deckFactory: () => guestQDeck });
    const d0 = b.room.seats[0].hand.find((t) => t.index === 17);
    assert.equal(b.engine.discard({ socketId: 's0', actionSeq: b.room.actionSeq, tileId: d0.id }).ok, true);
    assert.equal(b.room.phase, 'CLAIM_WINDOW');
    const snap1 = b.engine.buildSnapshotForSeat(b.room, 1);
    assert.equal(snap1.availableActions.canWin, true);
    assert.equal(snap1.availableActions.winKind, 'qiangjin');
    assert.equal(b.engine.action({ socketId: 's1', actionSeq: b.room.actionSeq, type: 'win' }).ok, true);
    assert.equal(b.room.phase, 'ROUND_END');
    assert.equal(b.room.roundResult.type, 'self_draw');
    assert.equal(b.room.roundResult.winnerSeat, 1);
    assert.equal(b.room.roundResult.fuzhouScore.winId, 'qiangjin');
    assert.equal(b.room.roundResult.fuzhouScore.pointDeltas.reduce((x, y) => x + y, 0), 0);
    // Tile conservation: robbed Jin moves into winner's hand (144 tiles total)
    assert.equal(b.room.jinRobbed, true);
    assert.equal(b.room.seats[1].hand.length, 17);
    assert.equal(b.room.seats[1].drawnTileId, b.room.jinTile.id);
    const totalTiles =
      b.room.wall.length +
      (b.room.jinRobbed ? 0 : 1) +
      b.room.seats.reduce(
        (sum, s) =>
          sum +
          s.hand.length +
          s.discards.length +
          s.flowers.length +
          s.openMelds.reduce((ms, m) => ms + m.tiles.length, 0),
        0
      );
    assert.equal(totalTiles, TOTAL_TILES_FUZHOU);
  });

  it('prioritizes Jinque over closer normal discard win without premature short-circuit, and uses 包三家 payout', () => {
    const deck = buildRiggedFuzhouDeck({
      hands: [
        [6, 6, 7, 7, 8, 8, 15, 15, 16, 16, 21, 21, 22, 22, 24, 24],
        // Seat 1: normal Ping Hu wait on 23 (no Jin)
        [0, 1, 2, 3, 4, 5, 9, 10, 11, 12, 13, 14, 18, 19, 20, 23],
        // Seat 2: Jinque (2 Jins = 26,26 as pair!) wait on 23
        [0, 1, 2, 3, 4, 5, 9, 10, 11, 12, 13, 14, 21, 22, 26, 26],
        [1, 2, 4, 5, 10, 11, 13, 14, 17, 17, 18, 19, 20, 24, 25, 25],
      ],
      jinIndex: 26,
      dealerExtraIndex: 23,
    });
    const { engine, room } = setupFuzhouRoom({ deckFactory: () => deck });
    // Advance past turn 1 (discardCount >= 1) so opening-turn Qiangjin window is closed
    room.discardCount = 4;
    const dTile = room.seats[0].hand.find((t) => t.index === 23);
    assert.equal(engine.discard({ socketId: 's0', actionSeq: room.actionSeq, tileId: dTile.id }).ok, true);
    assert.equal(room.phase, 'CLAIM_WINDOW');

    // Seat 1 submits normal Win first -> MUST WAIT for seat 2's Jinque!
    assert.equal(engine.action({ socketId: 's1', actionSeq: room.actionSeq, type: 'win' }).ok, true);
    assert.equal(room.phase, 'CLAIM_WINDOW');

    // Seat 2 submits Jinque -> beats Seat 1!
    assert.equal(engine.action({ socketId: 's2', actionSeq: room.actionSeq, type: 'win' }).ok, true);
    assert.equal(room.phase, 'ROUND_END');
    assert.equal(room.roundResult.winnerSeat, 2);
    assert.equal(room.roundResult.discarderSeat, 0);
    assert.equal(room.roundResult.fuzhouScore.winId, 'jinque');
    // Base 3 + 2 Jin = 5; Jinque ×4 = 20 per seat; 包三家 => discarder (seat 0) pays 60!
    assert.deepEqual(room.roundResult.fuzhouScore.pointDeltas, [-60, 0, 60, 0]);
    // Non-dealer won -> dealer rotates and lianzhuang resets to 0 on playAgain
    room.lianzhuangCount = 2;
    assert.equal(engine.playAgain({ socketId: 's0' }).ok, true);
    assert.equal(room.dealerSeat, 1);
    assert.equal(room.lianzhuangCount, 0);
  });

  it('retains dealer and increments lianzhuang on exhaustive draw at the reserved wall boundary', () => {
    const deck = buildRiggedFuzhouDeck({
      hands: [
        [0, 0, 1, 2, 3, 4, 5, 9, 10, 11, 12, 13, 14, 18, 19, 20],
        [6, 6, 7, 7, 8, 8, 15, 15, 16, 16, 21, 21, 22, 22, 23, 23],
        [0, 1, 2, 3, 4, 5, 9, 10, 11, 12, 13, 14, 18, 19, 20, 24],
        [1, 2, 4, 5, 10, 11, 13, 14, 17, 17, 18, 19, 20, 24, 25, 25],
      ],
      jinIndex: 26,
      dealerExtraIndex: 17,
    });
    const { engine, room } = setupFuzhouRoom({ deckFactory: () => deck });
    // Trim wall to exact reserved count (17 + 1 face-up jin = 18) -> playable wall = 0
    room.wall = room.wall.slice(0, 17);
    const snap = engine.buildSnapshotForSeat(room, 0);
    assert.equal(snap.wallCount, 0);
    // Avoid unintended opening-turn Qiangjin / discard win
    room.discardCount = 4;
    const drop = room.seats[0].hand.find((t) => t.index === 17);
    assert.equal(engine.discard({ socketId: 's0', actionSeq: room.actionSeq, tileId: drop.id }).ok, true);
    assert.equal(room.phase, 'ROUND_END');
    assert.equal(room.roundResult.type, 'draw');
    assert.equal(room.dealerSeat, 0);
    // lianzhuangCount stays 0 during ROUND_END and increments on playAgain()
    assert.equal(room.lianzhuangCount, 0);
    assert.deepEqual(room.roundResult.fuzhouScore.pointDeltas, [0, 0, 0, 0]);
    assert.equal(engine.playAgain({ socketId: 's0' }).ok, true);
    assert.equal(room.dealerSeat, 0);
    assert.equal(room.lianzhuangCount, 1);
  });

  it('enforces dead-wall Kong guards in rules.js and engine.js', () => {
    const deck = createDeck({ includeBonus: true });
    // Concealed Kong: blocked at playable=1,2; allowed at playable=3
    const cHand = takeByIndices(deck, [0, 0, 0, 0, 1, 2, 3, 4, 5, 9, 10, 11, 12, 13, 14, 15, 16]);
    assert.equal(getSelfActions({ handTiles: cHand, openMelds: [], wallRemaining: 1, ctx: { variant: 'fuzhou', jinIndex: 26 } }).kongOptions.length, 0);
    assert.equal(getSelfActions({ handTiles: cHand, openMelds: [], wallRemaining: 2, ctx: { variant: 'fuzhou', jinIndex: 26 } }).kongOptions.length, 0);
    assert.equal(getSelfActions({ handTiles: cHand, openMelds: [], wallRemaining: 3, ctx: { variant: 'fuzhou', jinIndex: 26 } }).kongOptions.length, 1);

    // Added Kong: blocked at playable=1; allowed at playable=2
    const aHand = takeByIndices(deck, [15, 1, 2, 3, 4, 5, 9, 10, 11, 12, 13, 14, 16, 17]);
    const pongMeld = [{ type: 'pong', index: 15, tiles: takeByIndices(deck, [15, 15, 15]) }];
    assert.equal(getSelfActions({ handTiles: aHand, openMelds: pongMeld, wallRemaining: 1, ctx: { variant: 'fuzhou', jinIndex: 26 } }).kongOptions.length, 0);
    assert.equal(getSelfActions({ handTiles: aHand, openMelds: pongMeld, wallRemaining: 2, ctx: { variant: 'fuzhou', jinIndex: 26 } }).kongOptions.length, 1);

    // Discard Kong: blocked at playable=1; allowed at playable=2
    const dHand = takeByIndices(deck, [4, 4, 4, 0, 1, 2, 9, 10, 11, 12, 13, 14, 18, 19, 20, 22]);
    const tile4 = deck.find((t) => t.index === 4 && !dHand.some((h) => h.id === t.id));
    assert.equal(getDiscardClaims({ seat: 1, discarder: 0, tile: tile4, handTiles: dHand, openMelds: [], wallRemaining: 1, ctx: { variant: 'fuzhou', jinIndex: 26 } }).kongOption, null);
    assert.ok(getDiscardClaims({ seat: 1, discarder: 0, tile: tile4, handTiles: dHand, openMelds: [], wallRemaining: 2, ctx: { variant: 'fuzhou', jinIndex: 26 } }).kongOption);

    // Engine concealed Kong blocked at playable=2 (wall=19, reserved=17), succeeds at playable=3 (wall=20)
    const cDeck = buildRiggedFuzhouDeck({
      hands: [
        [0, 0, 0, 0, 1, 2, 3, 4, 5, 9, 10, 11, 12, 13, 14, 15],
        [6, 6, 7, 7, 8, 8, 16, 16, 17, 17, 21, 21, 22, 22, 23, 23],
        [6, 7, 8, 16, 17, 18, 19, 20, 21, 22, 23, 24, 24, 25, 25, 1],
        [2, 3, 4, 5, 9, 10, 11, 12, 13, 14, 18, 19, 20, 24, 25, 15],
      ],
      jinIndex: 26,
      dealerExtraIndex: 15,
    });
    const ce = setupFuzhouRoom({ deckFactory: () => cDeck });
    const fourZeros = ce.room.seats[0].hand.filter((t) => t.index === 0).map((t) => t.id);
    ce.room.wall = ce.room.wall.slice(0, 19); // playable = 2
    assert.equal(ce.engine.action({ socketId: 's0', actionSeq: ce.room.actionSeq, type: 'kong', tileIndex: 0, tileIds: fourZeros }).ok, false);
    assert.equal(ce.room.seats[0].openMelds.length, 0);
    const cDeck2 = buildRiggedFuzhouDeck({
      hands: [
        [0, 0, 0, 0, 1, 2, 3, 4, 5, 9, 10, 11, 12, 13, 14, 15],
        [6, 6, 7, 7, 8, 8, 16, 16, 17, 17, 21, 21, 22, 22, 23, 23],
        [6, 7, 8, 16, 17, 18, 19, 20, 21, 22, 23, 24, 24, 25, 25, 1],
        [2, 3, 4, 5, 9, 10, 11, 12, 13, 14, 18, 19, 20, 24, 25, 15],
      ],
      jinIndex: 26,
      dealerExtraIndex: 15,
    });
    const ce2 = setupFuzhouRoom({ deckFactory: () => cDeck2 });
    const fourZeros2 = ce2.room.seats[0].hand.filter((t) => t.index === 0).map((t) => t.id);
    ce2.room.wall = ce2.room.wall.slice(0, 20); // playable = 3
    assert.equal(ce2.engine.action({ socketId: 's0', actionSeq: ce2.room.actionSeq, type: 'kong', tileIndex: 0, tileIds: fourZeros2 }).ok, true);
    assert.equal(ce2.room.phase, 'AWAIT_DISCARD');
    assert.equal(ce2.room.seats[0].openMelds.length, 1);

    // Engine added Kong blocked at playable=1 (wall=18, reserved=17), succeeds at playable=2 (wall=19)
    const ae = setupFuzhouRoom({ deckFactory: () => buildRiggedFuzhouDeck({
      hands: [
        [0, 1, 2, 3, 4, 5, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18],
        [6, 6, 7, 7, 8, 8, 16, 16, 17, 17, 21, 21, 22, 22, 23, 23],
        [6, 7, 8, 19, 20, 21, 22, 23, 24, 24, 25, 25, 1, 2, 3, 4],
        [5, 9, 10, 11, 12, 13, 14, 18, 19, 20, 24, 25, 1, 2, 3, 4],
      ],
      jinIndex: 26,
      dealerExtraIndex: 15,
    }) });
    const pongTiles = ae.room.seats[0].hand.filter((t) => t.index === 15);
    const extra15 = ae.room.seats[0].hand.find((t) => t.id === ae.room.seats[0].drawnTileId);
    const threeFakePong = takeByIndices(deck, [21, 21, 21]);
    ae.room.seats[0].openMelds = [{ type: 'pong', index: 21, tiles: threeFakePong }];
    const fourth21 = deck.find((t) => t.index === 21 && !threeFakePong.some((p) => p.id === t.id));
    ae.room.seats[0].hand = [...ae.room.seats[0].hand.filter((t) => t.id !== extra15.id && !pongTiles.includes(t)), fourth21];
    ae.room.wall = ae.room.wall.slice(0, 18); // playable = 1
    assert.equal(ae.engine.action({ socketId: 's0', actionSeq: ae.room.actionSeq, type: 'kong', tileIndex: 21, tileIds: [fourth21.id] }).ok, false);
    ae.room.wall = ae.room.wall.slice(0, 18);
    // Re-test with 19 tiles (playable = 2)
    const repTile = deck.find((t) => t.index === 20 && !ae.room.wall.some((w) => w.id === t.id));
    ae.room.wall.push(repTile);
    assert.equal(ae.engine.action({ socketId: 's0', actionSeq: ae.room.actionSeq, type: 'kong', tileIndex: 21, tileIds: [fourth21.id] }).ok, true);
    assert.equal(ae.room.phase, 'AWAIT_DISCARD');

    // Engine discard Kong blocked at playable=1 (falls back cleanly to advanceAfterNoClaim)
    const de = setupFuzhouRoom({ deckFactory: () => buildRiggedFuzhouDeck({
      hands: [
        [6, 6, 7, 7, 8, 8, 15, 15, 16, 16, 21, 21, 22, 22, 23, 23],
        [4, 4, 4, 0, 1, 2, 9, 10, 11, 12, 13, 14, 18, 19, 20, 22],
        [0, 1, 2, 3, 5, 9, 10, 11, 12, 13, 14, 18, 19, 20, 24, 25],
        [1, 2, 3, 5, 16, 17, 17, 18, 19, 20, 23, 24, 24, 25, 25, 0],
      ],
      jinIndex: 26,
      dealerExtraIndex: 4,
    }) });
    de.room.discardCount = 4;
    de.room.wall = de.room.wall.slice(0, 18); // playable = 1
    const disc4 = de.room.seats[0].hand.find((t) => t.index === 4);
    assert.equal(de.engine.discard({ socketId: 's0', actionSeq: de.room.actionSeq, tileId: disc4.id }).ok, true);
    // Discard Kong must not be offered at playable=1
    assert.equal(de.engine.buildSnapshotForSeat(de.room, 1).availableActions.kongOptions.length, 0);
    // Synthetic guard: if playable drops to 1 after claim window opens, resolving Kong falls back cleanly
    const de2 = setupFuzhouRoom({ deckFactory: () => buildRiggedFuzhouDeck({
      hands: [
        [6, 6, 7, 7, 8, 8, 15, 15, 16, 16, 21, 21, 22, 22, 23, 23],
        [4, 4, 4, 0, 1, 2, 9, 10, 11, 12, 13, 14, 18, 19, 20, 22],
        [0, 1, 2, 3, 5, 9, 10, 11, 12, 13, 14, 18, 19, 20, 24, 25],
        [1, 2, 3, 5, 16, 17, 17, 18, 19, 20, 23, 24, 24, 25, 25, 0],
      ],
      jinIndex: 26,
      dealerExtraIndex: 4,
    }) });
    de2.room.discardCount = 4;
    de2.room.wall = de2.room.wall.slice(0, 19); // playable = 2
    const disc4b = de2.room.seats[0].hand.find((t) => t.index === 4);
    assert.equal(de2.engine.discard({ socketId: 's0', actionSeq: de2.room.actionSeq, tileId: disc4b.id }).ok, true);
    assert.equal(de2.engine.buildSnapshotForSeat(de2.room, 1).availableActions.kongOptions.length, 1);
    de2.room.wall = de2.room.wall.slice(0, 18); // shrink to playable=1 before resolution
    assert.equal(de2.engine.action({ socketId: 's1', actionSeq: de2.room.actionSeq, type: 'kong' }).ok, true);
    assert.equal(de2.room.seats[1].openMelds.length, 0);
    assert.equal(de2.room.phase, 'AWAIT_DISCARD');
    assert.equal(de2.room.activeSeat, 1);
  });

  it('blocks invalid non-dealer Qiangjin cases and upgrades dealer Tianhu to Jinlong via Jin swap', () => {
    // 1. Non-dealer Qiangjin blocked when dealer discards a Jin on turn 1
    const qJinDisc = setupFuzhouRoom({ deckFactory: () => buildRiggedFuzhouDeck({
      hands: [
        [6, 6, 7, 7, 8, 8, 15, 15, 16, 16, 21, 21, 22, 22, 23, 23],
        [0, 1, 2, 3, 4, 5, 9, 10, 11, 12, 13, 14, 18, 19, 20, 26],
        [6, 7, 8, 15, 16, 17, 21, 22, 23, 24, 24, 25, 25, 0, 3, 9],
        [1, 2, 4, 5, 10, 11, 13, 14, 17, 17, 18, 19, 20, 24, 25, 23],
      ],
      jinIndex: 26,
      dealerExtraIndex: 26,
    }) });
    const dJin = qJinDisc.room.seats[0].hand.find((t) => t.index === 26);
    assert.equal(qJinDisc.engine.discard({ socketId: 's0', actionSeq: qJinDisc.room.actionSeq, tileId: dJin.id }).ok, true);
    assert.equal(qJinDisc.room.phase, 'AWAIT_DISCARD');
    assert.equal(qJinDisc.room.activeSeat, 1);

    // 2. Non-dealer Qiangjin blocked when seat.discardedJin is true
    const qDiscJinFlag = setupFuzhouRoom({ deckFactory: () => buildRiggedFuzhouDeck({
      hands: [
        [6, 6, 7, 7, 8, 8, 15, 15, 16, 16, 21, 21, 22, 22, 23, 23],
        [0, 1, 2, 3, 4, 5, 9, 10, 11, 12, 13, 14, 18, 19, 20, 26],
        [6, 7, 8, 15, 16, 17, 21, 22, 23, 24, 24, 25, 25, 0, 3, 9],
        [1, 2, 4, 5, 10, 11, 13, 14, 17, 17, 18, 19, 20, 24, 25, 23],
      ],
      jinIndex: 26,
      dealerExtraIndex: 17,
    }) });
    qDiscJinFlag.room.seats[1].discardedJin = true;
    const d17 = qDiscJinFlag.room.seats[0].hand.find((t) => t.index === 17);
    assert.equal(qDiscJinFlag.engine.discard({ socketId: 's0', actionSeq: qDiscJinFlag.room.actionSeq, tileId: d17.id }).ok, true);
    assert.equal(qDiscJinFlag.engine.buildSnapshotForSeat(qDiscJinFlag.room, 1).availableActions.canWin, false);
    assert.equal(Boolean(qDiscJinFlag.room.claimState && qDiscJinFlag.room.claimState.eligible.get(1)?.canWin), false);

    // 3. Non-dealer Qiangjin blocked for 3-Jin garbage hand (cannot rob 4th Jin)
    const qThreeJinGarbage = setupFuzhouRoom({ deckFactory: () => buildRiggedFuzhouDeck({
      hands: [
        [6, 6, 7, 7, 8, 8, 15, 15, 16, 16, 21, 21, 22, 22, 23, 23],
        [0, 2, 4, 6, 8, 9, 11, 13, 15, 17, 18, 20, 22, 26, 26, 26],
        [0, 1, 2, 3, 5, 9, 10, 11, 12, 13, 14, 18, 19, 20, 24, 25],
        [1, 2, 3, 5, 16, 17, 18, 19, 20, 21, 23, 24, 24, 25, 25, 0],
      ],
      jinIndex: 26,
      dealerExtraIndex: 17,
    }) });
    const d17g = qThreeJinGarbage.room.seats[0].hand.find((t) => t.index === 17);
    assert.equal(qThreeJinGarbage.engine.discard({ socketId: 's0', actionSeq: qThreeJinGarbage.room.actionSeq, tileId: d17g.id }).ok, true);
    assert.equal(qThreeJinGarbage.room.phase, 'AWAIT_DISCARD');

    // 4. Dealer opening-turn Tianhu (x5, unit 25) upgrades to Jinlong (x6, unit 36) via Jin swap
    const upgradeDeck = buildRiggedFuzhouDeck({
      hands: [
        [0, 1, 2, 3, 4, 5, 9, 10, 11, 12, 13, 14, 22, 22, 22, 26],
        [6, 6, 7, 7, 8, 8, 15, 15, 16, 16, 21, 21, 23, 23, 24, 24],
        [6, 7, 8, 15, 16, 17, 18, 19, 20, 21, 23, 24, 25, 25, 0, 3],
        [1, 2, 4, 5, 9, 10, 11, 12, 13, 14, 17, 18, 19, 20, 25, 17],
      ],
      jinIndex: 26,
      dealerExtraIndex: 26,
    });
    const up = setupFuzhouRoom({ deckFactory: () => upgradeDeck });
    const snapUp = up.engine.buildSnapshotForSeat(up.room, 0);
    assert.equal(snapUp.availableActions.canWin, true);
    assert.equal(snapUp.availableActions.winKind, 'jinlong');
    assert.equal(up.engine.action({ socketId: 's0', actionSeq: up.room.actionSeq, type: 'win' }).ok, true);
    assert.equal(up.room.roundResult.fuzhouScore.winId, 'jinlong');
    assert.equal(up.room.roundResult.fuzhouScore.unitScore, 36);
    assert.equal(up.room.jinRobbed, true);
    assert.equal(up.room.seats[0].drawnTileId, up.room.jinTile.id);
    assert.equal(up.room.lianzhuangCount, 0);
    assert.equal(up.engine.playAgain({ socketId: 's0' }).ok, true);
    assert.equal(up.room.lianzhuangCount, 1);
  });

  it('prevents a seat that discarded a Jin from winning off a subsequent discard', () => {
    const deck = buildRiggedFuzhouDeck({
      hands: [
        [6, 6, 7, 7, 8, 8, 15, 15, 16, 16, 21, 21, 22, 22, 24, 24],
        [0, 1, 2, 3, 4, 5, 9, 10, 11, 12, 13, 14, 18, 19, 20, 23],
        [6, 7, 8, 15, 16, 17, 21, 22, 23, 12, 19, 25, 25, 0, 3, 9],
        [1, 2, 4, 5, 10, 11, 13, 14, 17, 17, 18, 19, 20, 24, 25, 25],
      ],
      jinIndex: 26,
      dealerExtraIndex: 23,
    });
    const { engine, room } = setupFuzhouRoom({ deckFactory: () => deck });
    room.discardCount = 4;
    room.seats[1].discardedJin = true;
    const dTile = room.seats[0].hand.find((t) => t.index === 23);
    assert.equal(engine.discard({ socketId: 's0', actionSeq: room.actionSeq, tileId: dTile.id }).ok, true);
    // Seat 1 is blocked from winning off 23 -> smart claim window skips straight to seat 1 drawing!
    assert.equal(room.phase, 'AWAIT_DISCARD');
    assert.equal(room.activeSeat, 1);
  });

  it('plays a complete Fuzhou bot game cleanly to ROUND_END with no dangling timers', () => {
    const scheduler = createFakeScheduler();
    const engine = createEngine({
      setTimeout: scheduler.setTimeout,
      clearTimeout: scheduler.clearTimeout,
    });
    const c0 = engine.createRoom({ socketId: 'h0', displayName: 'Host' });
    assert.equal(engine.setRoomConfig({ socketId: 'h0', variant: 'fuzhou' }).ok, true);
    engine.addBot({ socketId: 'h0', seat: 1 });
    engine.addBot({ socketId: 'h0', seat: 2 });
    engine.addBot({ socketId: 'h0', seat: 3 });
    // Replace host with bot after start so all 4 seats play automatically
    assert.equal(engine.startGame({ socketId: 'h0' }).ok, true);
    const room = engine.getRoom(c0.roomCode);
    engine.handleDisconnect('h0');
    assert.equal(engine.replaceWithBot({ socketId: 'h0', seat: 0 }).ok, false); // disconnected caller

    // Play a second room where h0 stays host and plays simple discards while bots play
    const scheduler2 = createFakeScheduler();
    const engine2 = createEngine({
      setTimeout: scheduler2.setTimeout,
      clearTimeout: scheduler2.clearTimeout,
    });
    const r2 = engine2.createRoom({ socketId: 'p0', displayName: 'P0' });
    engine2.setRoomConfig({ socketId: 'p0', variant: 'fuzhou' });
    engine2.addBot({ socketId: 'p0', seat: 1 });
    engine2.addBot({ socketId: 'p0', seat: 2 });
    engine2.addBot({ socketId: 'p0', seat: 3 });
    engine2.startGame({ socketId: 'p0' });
    const room2 = engine2.getRoom(r2.roomCode);

    let steps = 0;
    while (room2.phase !== 'ROUND_END' && steps < 400) {
      steps += 1;
      if (room2.phase === 'AWAIT_DISCARD' && room2.activeSeat === 0) {
        const snap = engine2.buildSnapshotForSeat(room2, 0);
        if (snap.availableActions.canWin) {
          engine2.action({ socketId: 'p0', actionSeq: room2.actionSeq, type: 'win' });
        } else {
          const nonJin = room2.seats[0].hand.find((t) => t.index !== room2.jinTile.index) || room2.seats[0].hand[0];
          engine2.discard({ socketId: 'p0', actionSeq: room2.actionSeq, tileId: nonJin.id });
        }
      } else if (room2.phase === 'CLAIM_WINDOW' && room2.claimState && room2.claimState.eligible.has(0) && !room2.claimState.submitted.has(0)) {
        const snap = engine2.buildSnapshotForSeat(room2, 0);
        engine2.action({
          socketId: 'p0',
          actionSeq: room2.actionSeq,
          type: snap.availableActions.canWin ? 'win' : 'pass',
        });
      } else {
        scheduler2.runAll(1);
      }
    }

    assert.equal(room2.phase, 'ROUND_END');
    assert.ok(room2.roundResult && room2.roundResult.fuzhouScore);
    assert.equal(room2.roundResult.fuzhouScore.pointDeltas.reduce((a, b) => a + b, 0), 0);
    assert.equal(scheduler2.size(), 0);
    engine.destroy();
    engine2.destroy();
    assert.ok(room);
  });
});
