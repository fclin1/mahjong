'use strict';

const { KIND_COUNT, countByIndex, isNumberedSuit, isBonusTile } = require('./tiles');

const STARTING_POINTS = 500;
const HK_PAYOUT_TABLE = Object.freeze([1, 2, 4, 8, 16, 24, 32, 48, 64, 96, 128, 192, 256, 384]);

const ORPHAN_INDICES = Object.freeze([0, 8, 9, 17, 18, 26, 27, 28, 29, 30, 31, 32, 33]);
const ORPHAN_SET = new Set(ORPHAN_INDICES);
const WIND_MAP = Object.freeze({ E: 0, S: 1, W: 2, N: 3 });
const DRAGON_LABELS = Object.freeze({ 31: 'Red Dragon', 32: 'Green Dragon', 33: 'White Dragon' });
const WIND_LABELS = Object.freeze(['East', 'South', 'West', 'North']);

const LIMIT_HAND_DEFS = Object.freeze([
  Object.freeze({ id: 'heavenly_hand', name: 'Heavenly Hand', zh: '天胡', fan: 13, description: 'Dealer wins on the initial dealt hand before any discard or claim.' }),
  Object.freeze({ id: 'earthly_hand', name: 'Earthly Hand', zh: '地胡', fan: 13, description: 'Non-dealer wins on the dealer’s very first discard with no prior melds.' }),
  Object.freeze({ id: 'thirteen_orphans', name: 'Thirteen Orphans', zh: '十三么', fan: 13, description: 'One of each terminal and honor (1W/9W/1P/9P/1S/9S/E/S/W/N/C/F/B) plus one duplicate.' }),
  Object.freeze({ id: 'nine_gates', name: 'Nine Gates', zh: '九蓮寶燈', fan: 13, description: 'Concealed 1112345678999 in one numbered suit plus any extra tile of that suit.' }),
  Object.freeze({ id: 'big_four_winds', name: 'Big Four Winds', zh: '大四喜', fan: 13, description: 'Four pongs or kongs of East, South, West, and North.' }),
  Object.freeze({ id: 'four_kongs', name: 'Four Kongs', zh: '十八羅漢', fan: 13, description: 'Four declared kongs (open or concealed) plus a pair.' }),
  Object.freeze({ id: 'all_honors', name: 'All Honors', zh: '字一色', fan: 10, description: 'Every meld and pair consists solely of winds and dragons.' }),
  Object.freeze({ id: 'all_terminals', name: 'All Terminals', zh: '清么九', fan: 10, description: 'Every meld and pair consists solely of 1s and 9s (no honors).' }),
  Object.freeze({ id: 'big_three_dragons', name: 'Big Three Dragons', zh: '大三元', fan: 8, description: 'Pongs or kongs of all three dragons (Red, Green, and White).' }),
]);

const PATTERN_DEFS = Object.freeze([
  Object.freeze({ id: 'full_flush', name: 'Pure One Suit', zh: '清一色', fan: 7, description: 'All melds and pair belong to a single numbered suit (no honors).' }),
  Object.freeze({ id: 'small_four_winds', name: 'Small Four Winds', zh: '小四喜', fan: 6, description: 'Three wind pongs/kongs plus a pair of the fourth wind.' }),
  Object.freeze({ id: 'small_three_dragons', name: 'Small Three Dragons', zh: '小三元', fan: 5, description: 'Two dragon pongs/kongs plus a pair of the third dragon.' }),
  Object.freeze({ id: 'half_flush', name: 'Mixed One Suit', zh: '混一色', fan: 3, description: 'All tiles belong to one numbered suit plus winds and/or dragons.' }),
  Object.freeze({ id: 'all_pongs', name: 'All Pongs', zh: '對對胡', fan: 3, description: 'All four melds are pongs or kongs.' }),
  Object.freeze({ id: 'mixed_terminals', name: 'Mixed Terminals', zh: '花么九', fan: 1, description: 'Every meld and pair contains a 1, 9, or honor tile.' }),
  Object.freeze({ id: 'common_hand', name: 'Common Hand', zh: '平胡', fan: 1, description: 'All four melds are sequences (chows).' }),
  Object.freeze({ id: 'concealed_hand', name: 'Concealed Hand', zh: '門前清', fan: 1, description: 'Zero open melds (concealed kongs remain concealed).' }),
  Object.freeze({ id: 'self_draw', name: 'Self-Draw', zh: '自摸', fan: 1, description: 'Winning tile drawn from the wall by yourself.' }),
  Object.freeze({ id: 'dragon_pong', name: 'Dragon Pong / Kong', zh: '三元牌', fan: 1, description: 'Each pong/kong of Red, Green, or White dragon (omitted in Big/Small Three Dragons).' }),
  Object.freeze({ id: 'round_wind', name: 'Round Wind Pong / Kong', zh: '圈風', fan: 1, description: 'Pong/kong matching the current round wind (omitted in Big/Small Four Winds).' }),
  Object.freeze({ id: 'seat_wind', name: 'Seat Wind Pong / Kong', zh: '門風', fan: 1, description: 'Pong/kong matching your seat wind (stacks with round wind for Double East = 2).' }),
  Object.freeze({ id: 'kong_replacement', name: 'Win on Kong Replacement', zh: '槓上開花', fan: 1, description: 'Self-draw win on the replacement tile drawn after declaring a kong.' }),
  Object.freeze({ id: 'last_tile', name: 'Win on Last Tile', zh: '海底撈月 / 河底撈魚', fan: 1, description: 'Win on the final wall draw or the final river-bottom discard.' }),
]);

const FLOWER_DEFS = Object.freeze([
  Object.freeze({ id: 'all_eight_flowers', name: 'All 8 Flowers & Seasons', zh: '八仙過海', fan: 8, description: 'All 4 Flowers and all 4 Seasons (supersedes bouquets and seat matches).' }),
  Object.freeze({ id: 'all_flowers', name: 'All 4 Flowers', zh: '一台花 · 花', fan: 2, description: 'All 4 Flowers (梅蘭菊竹); supersedes seat Flower match.' }),
  Object.freeze({ id: 'all_seasons', name: 'All 4 Seasons', zh: '一台花 · 季', fan: 2, description: 'All 4 Seasons (春夏秋冬); supersedes seat Season match.' }),
  Object.freeze({ id: 'seat_flower', name: 'Matching Seat Flower', zh: '正花', fan: 1, description: 'Flower matching your seat wind (E=1, S=2, W=3, N=4).' }),
  Object.freeze({ id: 'seat_season', name: 'Matching Seat Season', zh: '正季', fan: 1, description: 'Season matching your seat wind (E=1, S=2, W=3, N=4).' }),
  Object.freeze({ id: 'no_flowers', name: 'No Flowers / Seasons', zh: '無花', fan: 2, description: 'Winning with zero Flowers and zero Seasons (non-limit hands only).' }),
]);

const HK_SCORING_GUIDE = Object.freeze({
  limitHands: LIMIT_HAND_DEFS,
  patterns: PATTERN_DEFS,
  flowers: FLOWER_DEFS,
  payoutTable: Object.freeze(
    HK_PAYOUT_TABLE.map((perOpponent, fan) => Object.freeze({
      fan,
      perOpponent,
      selfDrawTotal: perOpponent * 3,
      discardTotal: perOpponent * 2,
    })),
  ),
  notes: Object.freeze([
    `Starting points: ${STARTING_POINTS} per seat (balances may go negative).`,
    'Full Shooter payout: on a discard win, the discarder pays 2× table[cappedFan] alone; on self-draw, each opponent pays 1× table[cappedFan] (winner gains 3×).',
    'Exhaustive draw transfers 0 points and the dealer retains seat.',
    'Limit Hands stop additive pattern and flower stacking and are capped at the room’s Max Fan limit.',
    'No Flowers awards +2 fan on non-limit hands when holding zero Flowers and zero Seasons.',
    'Winning declarations are blocked when raw fan is below the room’s Min Fan threshold.',
    'Dealer retains seat and round on a dealer win or exhaustive draw; otherwise East-1 rotates through South-4.',
  ]),
});

function parseWindIndex(wind) {
  if (Number.isInteger(wind) && wind >= 0 && wind <= 3) return wind;
  if (typeof wind === 'string' && Object.prototype.hasOwnProperty.call(WIND_MAP, wind)) {
    return WIND_MAP[wind];
  }
  return -1;
}

function isTerminal(index) {
  return isNumberedSuit(index) && (index % 9 === 0 || index % 9 === 8);
}

function isHonor(index) {
  return index >= 27 && index < KIND_COUNT;
}

function isWind(index) {
  return index >= 27 && index <= 30;
}

function isDragon(index) {
  return index >= 31 && index <= 33;
}

/**
 * Checks whether closedCounts + openMeldsCount matches Thirteen Orphans (十三么).
 *
 * @param {number[]} closedCounts - Length-34 count array (not mutated).
 * @param {number} openMeldsCount
 * @returns {boolean}
 */
function isThirteenOrphans(closedCounts, openMeldsCount) {
  if (!Array.isArray(closedCounts) || closedCounts.length !== KIND_COUNT) return false;
  if (openMeldsCount !== 0) return false;

  let total = 0;
  for (let i = 0; i < KIND_COUNT; i++) {
    const n = closedCounts[i];
    if (!Number.isInteger(n) || n < 0 || n > 4) return false;
    total += n;
    if (ORPHAN_SET.has(i)) {
      if (n < 1) return false;
    } else if (n > 0) {
      return false;
    }
  }
  return total === 14;
}

function isNineGates(closedCounts, openMeldsCount) {
  if (openMeldsCount !== 0) return false;
  let suitBase = -1;
  let total = 0;

  for (let i = 0; i < KIND_COUNT; i++) {
    const n = closedCounts[i];
    if (n === 0) continue;
    if (!isNumberedSuit(i)) return false;
    const base = Math.floor(i / 9) * 9;
    if (suitBase === -1) suitBase = base;
    else if (suitBase !== base) return false;
    total += n;
  }

  if (suitBase === -1 || total !== 14) return false;
  if (closedCounts[suitBase] < 3 || closedCounts[suitBase + 8] < 3) return false;
  for (let pos = 1; pos <= 7; pos++) {
    if (closedCounts[suitBase + pos] < 1) return false;
  }
  return true;
}

function enumerateMelds(counts, remainingMelds, startIdx, acc, results) {
  if (remainingMelds === 0) {
    results.push(acc.slice());
    return;
  }

  let i = startIdx;
  while (i < KIND_COUNT && counts[i] === 0) {
    i += 1;
  }
  if (i >= KIND_COUNT) return;

  if (counts[i] >= 3) {
    counts[i] -= 3;
    acc.push({ type: 'pong', isKong: false, isConcealedKong: false, indices: [i, i, i] });
    enumerateMelds(counts, remainingMelds - 1, i, acc, results);
    acc.pop();
    counts[i] += 3;
  }

  if (isNumberedSuit(i) && (i % 9) <= 6 && counts[i + 1] > 0 && counts[i + 2] > 0) {
    counts[i] -= 1;
    counts[i + 1] -= 1;
    counts[i + 2] -= 1;
    acc.push({ type: 'chi', isKong: false, isConcealedKong: false, indices: [i, i + 1, i + 2] });
    enumerateMelds(counts, remainingMelds - 1, i, acc, results);
    acc.pop();
    counts[i] += 1;
    counts[i + 1] += 1;
    counts[i + 2] += 1;
  }
}

function enumerateDecompositions(counts, openMeldsCount) {
  const neededMelds = 4 - openMeldsCount;
  if (neededMelds < 0) return [];
  const total = counts.reduce((sum, n) => sum + n, 0);
  if (total !== neededMelds * 3 + 2) return [];

  const work = counts.slice();
  const decompositions = [];

  for (let pairIdx = 0; pairIdx < KIND_COUNT; pairIdx++) {
    if (work[pairIdx] < 2) continue;
    work[pairIdx] -= 2;
    const meldSets = [];
    enumerateMelds(work, neededMelds, 0, [], meldSets);
    work[pairIdx] += 2;
    for (let j = 0; j < meldSets.length; j++) {
      decompositions.push({ pairIndex: pairIdx, closedMelds: meldSets[j] });
    }
  }
  return decompositions;
}

function normalizeOpenMeld(meld) {
  const indices = Array.isArray(meld.tiles) && meld.tiles.length > 0
    ? meld.tiles.map((t) => t.index).sort((a, b) => a - b)
    : (meld.index !== undefined
      ? new Array(meld.type === 'kong' ? 4 : 3).fill(meld.index)
      : []);

  return {
    type: meld.type,
    isKong: meld.type === 'kong',
    isConcealedKong: meld.type === 'kong' && meld.kongKind === 'concealed',
    indices,
  };
}

function evaluateFlowers(flowers, seatWindIdx) {
  const flowerVals = new Set();
  const seasonVals = new Set();

  if (Array.isArray(flowers)) {
    for (let i = 0; i < flowers.length; i++) {
      const t = flowers[i];
      if (!t) continue;
      if (t.suit === 'flower') flowerVals.add(t.value);
      else if (t.suit === 'season') seasonVals.add(t.value);
    }
  }

  const fCount = flowerVals.size;
  const sCount = seasonVals.size;
  const items = [];

  if (fCount === 4 && sCount === 4) {
    items.push({ id: 'all_eight_flowers', name: 'All 8 Flowers & Seasons', zh: '八仙過海', fan: 8, note: 'All 4 Flowers and 4 Seasons' });
    return items;
  }

  if (fCount === 0 && sCount === 0) {
    items.push({ id: 'no_flowers', name: 'No Flowers / Seasons', zh: '無花', fan: 2, note: 'No bonus tiles' });
    return items;
  }

  if (fCount === 4) {
    items.push({ id: 'all_flowers', name: 'All 4 Flowers', zh: '一台花 · 花', fan: 2, note: '梅蘭菊竹' });
  } else if (seatWindIdx >= 0 && flowerVals.has(seatWindIdx + 1)) {
    items.push({ id: 'seat_flower', name: 'Matching Seat Flower', zh: '正花', fan: 1, note: `F${seatWindIdx + 1} (${WIND_LABELS[seatWindIdx]})` });
  }

  if (sCount === 4) {
    items.push({ id: 'all_seasons', name: 'All 4 Seasons', zh: '一台花 · 季', fan: 2, note: '春夏秋冬' });
  } else if (seatWindIdx >= 0 && seasonVals.has(seatWindIdx + 1)) {
    items.push({ id: 'seat_season', name: 'Matching Seat Season', zh: '正季', fan: 1, note: `S${seatWindIdx + 1} (${WIND_LABELS[seatWindIdx]})` });
  }

  return items;
}

function makeLimitItem(def, note = '') {
  return { id: def.id, name: def.name, zh: def.zh, fan: def.fan, note };
}

function findLimitById(id) {
  return LIMIT_HAND_DEFS.find((d) => d.id === id);
}

function scoreDecompositionLimit(allMelds, pairIndex) {
  let windMeldCount = 0;
  let dragonMeldCount = 0;
  let kongCount = 0;
  let allHonor = isHonor(pairIndex);
  let allTerm = isTerminal(pairIndex);

  for (let i = 0; i < allMelds.length; i++) {
    const m = allMelds[i];
    const head = m.indices[0];
    if (m.isKong) kongCount += 1;
    if (m.type === 'pong' || m.type === 'kong') {
      if (isWind(head)) windMeldCount += 1;
      if (isDragon(head)) dragonMeldCount += 1;
    }
    for (let j = 0; j < m.indices.length; j++) {
      if (!isHonor(m.indices[j])) allHonor = false;
      if (!isTerminal(m.indices[j])) allTerm = false;
    }
  }

  let best = null;
  const pick = (id) => {
    const def = findLimitById(id);
    if (!best || def.fan > best.fan) {
      best = makeLimitItem(def);
    }
  };

  if (windMeldCount === 4) pick('big_four_winds');
  if (kongCount === 4) pick('four_kongs');
  if (allHonor) pick('all_honors');
  if (allTerm) pick('all_terminals');
  if (dragonMeldCount === 3) pick('big_three_dragons');

  return best;
}

function scoreDecompositionRegular(allMelds, pairIndex, ctx) {
  const breakdown = [];
  const numberedSuits = new Set();
  let hasHonor = isHonor(pairIndex);
  let windMeldCount = 0;
  let dragonMeldCount = 0;
  let allPongs = true;
  let allChows = true;
  let mixedTerminals = isTerminal(pairIndex) || isHonor(pairIndex);

  const checkTile = (idx) => {
    if (isNumberedSuit(idx)) numberedSuits.add(Math.floor(idx / 9));
    else hasHonor = true;
  };

  checkTile(pairIndex);

  for (let i = 0; i < allMelds.length; i++) {
    const m = allMelds[i];
    const isSeq = m.type === 'chi';
    if (isSeq) allPongs = false;
    else allChows = false;

    const head = m.indices[0];
    if (!isSeq) {
      if (isWind(head)) windMeldCount += 1;
      if (isDragon(head)) dragonMeldCount += 1;
    }

    let meldHasTermOrHonor = false;
    for (let j = 0; j < m.indices.length; j++) {
      const idx = m.indices[j];
      checkTile(idx);
      if (isTerminal(idx) || isHonor(idx)) meldHasTermOrHonor = true;
    }
    if (!meldHasTermOrHonor) mixedTerminals = false;
  }

  if (numberedSuits.size === 1 && !hasHonor) {
    breakdown.push({ id: 'full_flush', name: 'Pure One Suit', zh: '清一色', fan: 7, note: '' });
  } else if (numberedSuits.size === 1 && hasHonor) {
    breakdown.push({ id: 'half_flush', name: 'Mixed One Suit', zh: '混一色', fan: 3, note: '' });
  }

  const isSmallFourWinds = windMeldCount === 3 && isWind(pairIndex);
  if (isSmallFourWinds) {
    breakdown.push({ id: 'small_four_winds', name: 'Small Four Winds', zh: '小四喜', fan: 6, note: '' });
  }

  const isSmallThreeDragons = dragonMeldCount === 2 && isDragon(pairIndex);
  if (isSmallThreeDragons) {
    breakdown.push({ id: 'small_three_dragons', name: 'Small Three Dragons', zh: '小三元', fan: 5, note: '' });
  }

  if (allPongs) {
    breakdown.push({ id: 'all_pongs', name: 'All Pongs', zh: '對對胡', fan: 3, note: '' });
  }
  if (mixedTerminals) {
    breakdown.push({ id: 'mixed_terminals', name: 'Mixed Terminals', zh: '花么九', fan: 1, note: '' });
  }
  if (allChows) {
    breakdown.push({ id: 'common_hand', name: 'Common Hand', zh: '平胡', fan: 1, note: '' });
  }
  if (ctx.isConcealed) {
    breakdown.push({ id: 'concealed_hand', name: 'Concealed Hand', zh: '門前清', fan: 1, note: '' });
  }
  if (ctx.isSelfDraw) {
    breakdown.push({ id: 'self_draw', name: 'Self-Draw', zh: '自摸', fan: 1, note: '' });
  }

  if (!isSmallThreeDragons) {
    for (let i = 0; i < allMelds.length; i++) {
      const m = allMelds[i];
      if (m.type === 'chi') continue;
      const head = m.indices[0];
      if (isDragon(head)) {
        breakdown.push({ id: 'dragon_pong', name: `${DRAGON_LABELS[head]} Pong`, zh: '三元牌', fan: 1, note: '' });
      }
    }
  }

  if (!isSmallFourWinds) {
    for (let i = 0; i < allMelds.length; i++) {
      const m = allMelds[i];
      if (m.type === 'chi') continue;
      const head = m.indices[0];
      if (!isWind(head)) continue;
      const wIdx = head - 27;
      if (wIdx === ctx.roundWindIdx) {
        breakdown.push({ id: 'round_wind', name: `Round Wind (${WIND_LABELS[wIdx]})`, zh: '圈風', fan: 1, note: '' });
      }
      if (wIdx === ctx.seatWindIdx) {
        breakdown.push({ id: 'seat_wind', name: `Seat Wind (${WIND_LABELS[wIdx]})`, zh: '門風', fan: 1, note: '' });
      }
    }
  }

  if (ctx.isKongReplacement) {
    breakdown.push({ id: 'kong_replacement', name: 'Win on Kong Replacement', zh: '槓上開花', fan: 1, note: '' });
  }
  if (ctx.isLastTile) {
    breakdown.push({
      id: 'last_tile',
      name: 'Win on Last Tile',
      zh: ctx.isSelfDraw ? '海底撈月' : '河底撈魚',
      fan: 1,
      note: '',
    });
  }

  for (let i = 0; i < ctx.flowerItems.length; i++) {
    breakdown.push(ctx.flowerItems[i]);
  }

  const rawFan = breakdown.reduce((sum, item) => sum + item.fan, 0);
  return { rawFan, breakdown };
}

function clampMaxFan(maxFan) {
  const n = Number.isInteger(maxFan) ? maxFan : 10;
  return Math.max(0, Math.min(HK_PAYOUT_TABLE.length - 1, n));
}

function formatResult(valid, rawFan, isLimit, breakdown, maxFan) {
  if (!valid) {
    return {
      valid: false,
      rawFan: 0,
      cappedFan: 0,
      isLimit: false,
      breakdown: [],
      pointsPerOpponent: 0,
      discardPayout: 0,
    };
  }
  const effectiveMax = clampMaxFan(maxFan);
  const cappedFan = Math.min(rawFan, effectiveMax);
  const pointsPerOpponent = HK_PAYOUT_TABLE[cappedFan];
  return {
    valid: true,
    rawFan,
    cappedFan,
    isLimit,
    breakdown,
    pointsPerOpponent,
    discardPayout: pointsPerOpponent * 2,
  };
}

/**
 * Evaluates a Hong Kong Old Style winning hand across all valid decompositions.
 * Limit hands stop additive pattern and flower stacking and cap at maxFan.
 *
 * @param {object} params
 * @param {Array<{id?: number, index: number, suit?: string}>} params.closedTiles
 * @param {Array<object>} [params.openMelds]
 * @param {{id?: number, index: number, suit?: string}|null} [params.winningTile]
 * @param {Array<{suit: string, value: number}>} [params.flowers]
 * @param {'self_draw'|'discard_win'|'discard'} [params.winType]
 * @param {number|string} [params.seatWind]
 * @param {number|string} [params.roundWind]
 * @param {boolean} [params.isLastTile]
 * @param {boolean} [params.isKongReplacement]
 * @param {boolean} [params.isFirstTurn]
 * @param {boolean} [params.isDealer]
 * @param {number} [params.maxFan]
 */
function evaluateHkHand({
  closedTiles = [],
  openMelds = [],
  winningTile = null,
  flowers = [],
  winType = 'discard_win',
  seatWind = 0,
  roundWind = 0,
  isLastTile = false,
  isKongReplacement = false,
  isFirstTurn = false,
  isDealer = false,
  maxFan = 10,
}) {
  const playableClosed = closedTiles.filter((t) => !isBonusTile(t));
  const expectedClosed = (4 - openMelds.length) * 3 + 2;
  if (winningTile && !isBonusTile(winningTile) && playableClosed.length === expectedClosed - 1) {
    playableClosed.push(winningTile);
  }

  const closedCounts = countByIndex(playableClosed);
  const openCount = openMelds.length;
  const orphansOk = isThirteenOrphans(closedCounts, openCount);
  const decompositions = enumerateDecompositions(closedCounts, openCount);

  if (!orphansOk && decompositions.length === 0) {
    return formatResult(false, 0, false, [], maxFan);
  }

  const isSelfDraw = winType === 'self_draw';
  const isDiscardWin = winType === 'discard_win' || winType === 'discard';

  // Limit hands checked first; highest matching single limit hand wins.
  let bestLimit = null;
  const considerLimit = (item) => {
    if (item && (!bestLimit || item.fan > bestLimit.fan)) {
      bestLimit = item;
    }
  };

  if (isFirstTurn && isDealer && isSelfDraw) {
    considerLimit(makeLimitItem(findLimitById('heavenly_hand')));
  }
  if (isFirstTurn && !isDealer && isDiscardWin) {
    considerLimit(makeLimitItem(findLimitById('earthly_hand')));
  }
  if (orphansOk) {
    considerLimit(makeLimitItem(findLimitById('thirteen_orphans')));
  }
  if (isNineGates(closedCounts, openCount)) {
    considerLimit(makeLimitItem(findLimitById('nine_gates')));
  }

  const normalizedOpen = openMelds.map(normalizeOpenMeld);
  for (let i = 0; i < decompositions.length; i++) {
    const decomp = decompositions[i];
    const allMelds = normalizedOpen.concat(decomp.closedMelds);
    considerLimit(scoreDecompositionLimit(allMelds, decomp.pairIndex));
  }

  if (bestLimit) {
    return formatResult(true, bestLimit.fan, true, [bestLimit], maxFan);
  }

  const seatWindIdx = parseWindIndex(seatWind);
  const roundWindIdx = parseWindIndex(roundWind);
  const isConcealed = openMelds.every((m) => m.type === 'kong' && m.kongKind === 'concealed');
  const flowerItems = evaluateFlowers(flowers, seatWindIdx);

  const regularCtx = {
    isConcealed,
    isSelfDraw,
    isKongReplacement: Boolean(isKongReplacement),
    isLastTile: Boolean(isLastTile),
    seatWindIdx,
    roundWindIdx,
    flowerItems,
  };

  let bestRegular = null;
  for (let i = 0; i < decompositions.length; i++) {
    const decomp = decompositions[i];
    const allMelds = normalizedOpen.concat(decomp.closedMelds);
    const candidate = scoreDecompositionRegular(allMelds, decomp.pairIndex, regularCtx);
    if (!bestRegular || candidate.rawFan > bestRegular.rawFan) {
      bestRegular = candidate;
    }
  }

  return formatResult(true, bestRegular.rawFan, false, bestRegular.breakdown, maxFan);
}

/**
 * Computes zero-sum point deltas for all 4 seats under HK Old Style Full Shooter payouts.
 *
 * @param {object} params
 * @param {number|null} params.winnerSeat
 * @param {number|null} params.discarderSeat
 * @param {'self_draw'|'discard_win'|'discard'|'draw'} params.winType
 * @param {number} params.cappedFan
 * @returns {number[]}
 */
function computeRoundPayout({ winnerSeat, discarderSeat, winType, cappedFan }) {
  const deltas = [0, 0, 0, 0];
  if (winType === 'draw' || winnerSeat === null || winnerSeat === undefined) {
    return deltas;
  }
  const fan = clampMaxFan(cappedFan);
  const base = HK_PAYOUT_TABLE[fan];

  if (winType === 'self_draw') {
    for (let s = 0; s < 4; s++) {
      if (s === winnerSeat) deltas[s] = base * 3;
      else deltas[s] = -base;
    }
  } else if (discarderSeat !== null && discarderSeat !== undefined && discarderSeat !== winnerSeat) {
    deltas[winnerSeat] = base * 2;
    deltas[discarderSeat] = -base * 2;
  }
  return deltas;
}

/**
 * Evaluates live guaranteed ("locked") fan and provisional ("on-track") hints
 * for a single player's in-progress Hong Kong Old Style hand.
 * Reuses the exact flower, dragon, wind, and limit-hand rules from end-of-round scoring.
 *
 * @param {object} params
 * @param {Array<{id?: number, index: number, suit?: string}>} [params.closedTiles]
 * @param {Array<object>} [params.openMelds]
 * @param {Array<{suit: string, value: number}>} [params.flowers]
 * @param {number|string} [params.seatWind]
 * @param {number|string} [params.roundWind]
 * @param {number} [params.minFan]
 * @param {number} [params.maxFan]
 */
function evaluateLiveHkFan({
  closedTiles = [],
  openMelds = [],
  flowers = [],
  seatWind = 0,
  roundWind = 0,
  minFan = 3,
  maxFan = 10,
}) {
  const effectiveMax = clampMaxFan(maxFan);
  const effectiveMin = Number.isInteger(minFan) ? Math.max(0, minFan) : 3;
  const seatWindIdx = parseWindIndex(seatWind);
  const roundWindIdx = parseWindIndex(roundWind);
  const normalizedOpen = Array.isArray(openMelds) ? openMelds.map(normalizeOpenMeld) : [];
  const playableClosed = Array.isArray(closedTiles)
    ? closedTiles.filter((t) => !isBonusTile(t))
    : [];

  const lockedItems = [];
  const hintItems = [];

  // 1. Flowers & Seasons (No Flowers is provisional until you actually win empty)
  const flowerItems = evaluateFlowers(flowers, seatWindIdx);
  for (const item of flowerItems) {
    if (item.id === 'no_flowers') {
      hintItems.push({
        id: item.id,
        name: 'No Flowers',
        zh: item.zh,
        fan: item.fan,
        locked: false,
        note: 'if empty',
      });
    } else {
      const shortName =
        item.id === 'seat_flower'
          ? 'Seat Flower'
          : item.id === 'seat_season'
            ? 'Seat Season'
            : item.id === 'all_eight_flowers'
              ? 'All 8 Bonus'
              : item.name;
      lockedItems.push({
        id: item.id,
        name: shortName,
        zh: item.zh,
        fan: item.fan,
        locked: true,
        note: item.note,
      });
    }
  }

  // 2. Meld-locked limits & confirmed Pong/Kong fan
  let windMeldCount = 0;
  let dragonMeldCount = 0;
  let kongCount = 0;
  let hasChiMeld = false;
  let hasPongOrKongMeld = false;

  for (const m of normalizedOpen) {
    if (m.type === 'chi') {
      hasChiMeld = true;
      continue;
    }
    hasPongOrKongMeld = true;
    if (m.isKong) kongCount += 1;
    const head = m.indices[0];
    if (isWind(head)) windMeldCount += 1;
    if (isDragon(head)) dragonMeldCount += 1;
  }

  let limitLocked = null;
  if (windMeldCount === 4) {
    limitLocked = makeLimitItem(findLimitById('big_four_winds'));
  } else if (kongCount === 4) {
    limitLocked = makeLimitItem(findLimitById('four_kongs'));
  } else if (dragonMeldCount === 3) {
    limitLocked = makeLimitItem(findLimitById('big_three_dragons'));
  }

  if (limitLocked) {
    lockedItems.length = 0;
    hintItems.length = 0;
    lockedItems.push({
      id: limitLocked.id,
      name: limitLocked.name,
      zh: limitLocked.zh,
      fan: limitLocked.fan,
      locked: true,
      note: 'Limit',
    });
  } else {
    for (const m of normalizedOpen) {
      if (m.type === 'chi') continue;
      const head = m.indices[0];
      if (isDragon(head)) {
        lockedItems.push({
          id: 'dragon_pong',
          name: DRAGON_LABELS[head],
          zh: '三元牌',
          fan: 1,
          locked: true,
          note: m.isKong ? 'Kong' : 'Pong',
        });
      } else if (isWind(head)) {
        const wIdx = head - 27;
        if (wIdx === roundWindIdx) {
          lockedItems.push({
            id: 'round_wind',
            name: `Round ${WIND_LABELS[wIdx]}`,
            zh: '圈風',
            fan: 1,
            locked: true,
            note: m.isKong ? 'Kong' : 'Pong',
          });
        }
        if (wIdx === seatWindIdx) {
          lockedItems.push({
            id: 'seat_wind',
            name: `Seat ${WIND_LABELS[wIdx]}`,
            zh: '門風',
            fan: 1,
            locked: true,
            note: m.isKong ? 'Kong' : 'Pong',
          });
        }
      }
    }
  }

  // 3. Provisional "on-track" hints (non-guaranteed until winning hand is complete)
  if (!limitLocked) {
    const isConcealed =
      Array.isArray(openMelds) &&
      openMelds.every((m) => m.type === 'kong' && m.kongKind === 'concealed');
    if (isConcealed) {
      hintItems.push({
        id: 'concealed_hand',
        name: 'Concealed',
        zh: '門前清',
        fan: 1,
        locked: false,
        note: 'keep closed',
      });
    }

    if (!hasChiMeld) {
      hintItems.push({
        id: 'all_pongs',
        name: 'All Pongs',
        zh: '對對胡',
        fan: 3,
        locked: false,
        note: 'no chi',
      });
    }
    if (!hasPongOrKongMeld) {
      hintItems.push({
        id: 'common_hand',
        name: 'All Chows',
        zh: '平胡',
        fan: 1,
        locked: false,
        note: 'all chi',
      });
    }

    const numberedSuits = new Set();
    let hasHonor = false;
    const trackIdx = (idx) => {
      if (isNumberedSuit(idx)) numberedSuits.add(Math.floor(idx / 9));
      else if (isHonor(idx)) hasHonor = true;
    };
    for (const m of normalizedOpen) {
      for (const idx of m.indices) trackIdx(idx);
    }
    for (const t of playableClosed) {
      if (t && Number.isInteger(t.index)) trackIdx(t.index);
    }

    if (playableClosed.length > 0 || normalizedOpen.length > 0) {
      if (numberedSuits.size === 0 && hasHonor) {
        hintItems.push({
          id: 'all_honors',
          name: 'All Honors',
          zh: '字一色',
          fan: 10,
          locked: false,
          note: 'limit',
        });
      } else if (numberedSuits.size === 1 && !hasHonor) {
        hintItems.push({
          id: 'full_flush',
          name: 'Full Flush',
          zh: '清一色',
          fan: 7,
          locked: false,
          note: '1 suit',
        });
      } else if (numberedSuits.size === 1 && hasHonor) {
        hintItems.push({
          id: 'half_flush',
          name: 'Half Flush',
          zh: '混一色',
          fan: 3,
          locked: false,
          note: '1 suit+H',
        });
      }
    }
  }

  const rawLocked = limitLocked
    ? limitLocked.fan
    : lockedItems.reduce((sum, item) => sum + item.fan, 0);
  const lockedFan = Math.min(rawLocked, effectiveMax);

  return {
    lockedFan,
    minFan: effectiveMin,
    maxFan: effectiveMax,
    meetsMinFan: lockedFan >= effectiveMin,
    isLimit: Boolean(limitLocked),
    items: lockedItems.concat(hintItems),
  };
}

module.exports = {
  HK_PAYOUT_TABLE,
  HK_SCORING_GUIDE,
  STARTING_POINTS,
  isThirteenOrphans,
  evaluateHkHand,
  evaluateLiveHkFan,
  computeRoundPayout,
};
