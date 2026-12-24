'use strict';

const { SUITED_KIND_COUNT, KIND_COUNT, countByIndex, isNumberedSuit, isFuzhouBonusTile } = require('./tiles');

const STARTING_POINTS = 500;
const BASE_POINTS = 3;
const BASE_RESERVED_WALL = 18; // Includes the flipped face-up Jin tile (17 left in wall)
const FUZHOU_HAND_SIZE = 16;

const WIN_DEFS = Object.freeze([
  Object.freeze({ id: 'jinlong', name: 'Golden Dragon', zh: '金龍', multiplier: 6, rank: 3, description: 'Self-draw valid 5-meld + 1-pair win using 3 Jin tiles strictly as their own natural triplet.' }),
  Object.freeze({ id: 'tianhu', name: 'Heavenly Hand', zh: '天胡', multiplier: 5, rank: 4, description: 'Dealer wins immediately on the initial 17-tile hand after flower replacement.' }),
  Object.freeze({ id: 'qiangjin', name: 'Robbing the Jin', zh: '搶金', multiplier: 5, rank: 2, description: 'Opening-turn win robbing the face-up Jin tile (or drawing a Jin on your first draw to win).' }),
  Object.freeze({ id: 'jinque', name: 'Golden Sparrow', zh: '金雀', multiplier: 4, rank: 1, description: 'Valid 5-meld + 1-pair win using 2 Jin tiles as the pair (eyes). Takes priority over normal discard wins.' }),
  Object.freeze({ id: 'sanjindao', name: 'Three Jins Down', zh: '三金倒', multiplier: 3, rank: 1, description: 'Self-draw win holding all 3 Jin tiles regardless of meld or pair structure.' }),
  Object.freeze({ id: 'self_draw', name: 'Self-Draw', zh: '自摸', multiplier: 2, rank: 0, description: 'Standard 5-meld + 1-pair win drawn from the wall.' }),
  Object.freeze({ id: 'pinghu', name: 'Common Hand', zh: '平胡', multiplier: 1, rank: 0, description: 'Standard 5-meld + 1-pair win claimed off another player’s discard.' }),
]);

const WIN_DEF_BY_ID = Object.freeze(
  WIN_DEFS.reduce((acc, def) => {
    acc[def.id] = def;
    return acc;
  }, {})
);

const BONUS_SCORE_DEFS = Object.freeze([
  Object.freeze({ id: 'base', name: 'Base Score', zh: '底分', value: BASE_POINTS, description: 'Flat baseline added to every winning hand before multiplying.' }),
  Object.freeze({ id: 'flower', name: 'Bonus / Honor Tile', zh: '花牌', value: 1, description: 'Each exposed Wind, Dragon, Flower, or Season tile (+1 each).' }),
  Object.freeze({ id: 'honor_quad', name: 'Four Identical Honors', zh: '四字同花', value: 2, description: 'All 4 copies of one Wind or Dragon count as 6 instead of 4 (+2 bonus, and +2 reserved wall).' }),
  Object.freeze({ id: 'bouquet', name: 'Complete Flower / Season Set', zh: '四花齊 / 四季齊', value: 2, description: 'All 4 Flowers (梅蘭菊竹) or all 4 Seasons (春夏秋冬) count as 6 instead of 4 (+2 bonus).' }),
  Object.freeze({ id: 'jin', name: 'Jin in Hand', zh: '金牌', value: 1, description: 'Each Jin wildcard tile held in the winning hand (+1 each).' }),
  Object.freeze({ id: 'open_kong', name: 'Open Kong', zh: '明槓', value: 1, description: 'Each discard or added Kong (+1 each, and +1 reserved wall).' }),
  Object.freeze({ id: 'concealed_kong', name: 'Concealed Kong', zh: '暗槓', value: 2, description: 'Each concealed Kong (+2 each, and +2 reserved wall).' }),
  Object.freeze({ id: 'lianzhuang', name: 'Dealer Streak', zh: '連莊', value: 1, description: '+1 per consecutive dealer retention when dealer wins.' }),
]);

const FUZHOU_SCORING_GUIDE = Object.freeze({
  winTiers: WIN_DEFS,
  bonuses: BONUS_SCORE_DEFS,
  notes: Object.freeze([
    `16-tile Mahjong: dealer starts with 17 tiles, non-dealers with 16; win with 5 melds + 1 pair (17 tiles).`,
    'All 28 Winds & Dragons plus 8 Flowers/Seasons (36 tiles total) act as bonus tiles and are replaced from the wall tail immediately.',
    'After initial replacements, 1 suited tile is flipped face-up from the tail as the Jin (金) wildcard; flipped bonus tiles go to the dealer.',
    'Jin substitutes for any suited tile in hand, but cannot be used in Chow/Pong/Kong claims off discards, and opponents cannot claim or win off a discarded Jin.',
    'If you discard a Jin (打金), you may only win by self-draw (自摸) for the rest of the round.',
    'No minimum fan is required. Total = (Base + Flowers + Jin + Kongs + Dealer Streak) × Win Multiplier.',
    'Payout: on self-draw (including Tianhu/Qiangjin/Sanjindao/Jinlong), each opponent pays 1× Total (winner gains 3×). On discard win, the discarder pays all 3 shares (包三家 = 3× Total).',
    `Exhaustive draw triggers when ${BASE_RESERVED_WALL} tiles remain (including the face-up Jin), plus +1 per open Kong and +2 per concealed Kong or 4 identical honors.`,
    'Dealer retains seat and increments the streak (連莊) on a dealer win or exhaustive draw; otherwise dealer rotates counter-clockwise.',
    `Starting points: ${STARTING_POINTS} per seat (balances may go negative).`,
  ]),
});

function isValidSuitedIndex(index) {
  return Number.isInteger(index) && index >= 0 && index < SUITED_KIND_COUNT;
}

/**
 * Counts how many complete 4-of-a-kind honor sets (indices 27..33) exist in flowers.
 * Each complete honor quad adds +2 to the reserved wall and +2 bonus flowers in scoring.
 * @param {Array<{index: number}>} flowers
 * @returns {number}
 */
function countHonorQuads(flowers) {
  if (!Array.isArray(flowers) || flowers.length === 0) return 0;
  const counts = new Array(KIND_COUNT).fill(0);
  for (let i = 0; i < flowers.length; i++) {
    const idx = flowers[i] ? flowers[i].index : -1;
    if (idx >= 27 && idx < KIND_COUNT) counts[idx] += 1;
  }
  let quads = 0;
  for (let idx = 27; idx < KIND_COUNT; idx++) {
    if (counts[idx] >= 4) quads += 1;
  }
  return quads;
}

/**
 * Computes flower points and extra bonus metadata for exposed Fuzhou bonus tiles.
 * @param {Array<{index: number, suit?: string}>} flowers
 * @returns {{ count: number, honorQuads: number, allFlowers: boolean, allSeasons: boolean, points: number }}
 */
function scoreFuzhouFlowers(flowers) {
  const list = Array.isArray(flowers) ? flowers : [];
  let count = 0;
  const flowerSet = new Set();
  const seasonSet = new Set();

  for (let i = 0; i < list.length; i++) {
    const t = list[i];
    if (!t) continue;
    const idx = t.index;
    const isIdxBonus = Number.isInteger(idx) && idx >= 27 && idx <= 41;
    if (!isFuzhouBonusTile(t) && !isIdxBonus) continue;
    count += 1;
    if (t.suit === 'flower' || (Number.isInteger(idx) && idx >= 34 && idx <= 37)) {
      flowerSet.add(idx);
    } else if (t.suit === 'season' || (Number.isInteger(idx) && idx >= 38 && idx <= 41)) {
      seasonSet.add(idx);
    }
  }

  const honorQuads = countHonorQuads(list);
  const allFlowers = flowerSet.size === 4;
  const allSeasons = seasonSet.size === 4;
  const points = count + honorQuads * 2 + (allFlowers ? 2 : 0) + (allSeasons ? 2 : 0);

  return { count, honorQuads, allFlowers, allSeasons, points };
}

/**
 * Computes the exact reserved (dead) wall count remaining in room.wall
 * (excludes the already-popped face-up jinTile, so base = 17 when jinTile is present).
 * @param {Array<{openMelds?: Array<object>, flowers?: Array<object>}|null>} seats
 * @param {boolean} [jinPresent=true]
 * @returns {number}
 */
function computeReservedWallCount(seats, jinPresent = true) {
  let reserved = jinPresent ? BASE_RESERVED_WALL - 1 : BASE_RESERVED_WALL;
  if (!Array.isArray(seats)) return reserved;
  for (let i = 0; i < seats.length; i++) {
    const s = seats[i];
    if (!s) continue;
    if (Array.isArray(s.openMelds)) {
      for (const m of s.openMelds) {
        if (m && m.type === 'kong') {
          reserved += m.kongKind === 'concealed' ? 2 : 1;
        }
      }
    }
    reserved += countHonorQuads(s.flowers) * 2;
  }
  return reserved;
}

/**
 * Canonical wildcard-aware meld solver over suited indices 0..26.
 * Guarantees finding a valid decomposition if one exists by covering the
 * smallest remaining non-zero index with either a triplet or any aligned sequence
 * (including sequences that spend Jin on i-1 / i-2 when those positions are empty).
 */
function canFormMeldsWithJins(counts, remainingMelds, jinsLeft) {
  if (remainingMelds === 0) {
    if (jinsLeft !== 0) return false;
    for (let i = 0; i < SUITED_KIND_COUNT; i++) {
      if (counts[i] !== 0) return false;
    }
    return true;
  }

  let i = -1;
  for (let k = 0; k < SUITED_KIND_COUNT; k++) {
    if (counts[k] > 0) {
      i = k;
      break;
    }
  }

  if (i === -1) {
    return jinsLeft === remainingMelds * 3;
  }

  // Optional pure-Jin triplet (ensures Jinlong-like splits are never missed)
  if (jinsLeft >= 3 && canFormMeldsWithJins(counts, remainingMelds - 1, jinsLeft - 3)) {
    return true;
  }

  // Option 1: Triplet on index i using min(3, counts[i]) real tiles + remaining as Jin
  {
    const usedReal = Math.min(3, counts[i]);
    const needJin = 3 - usedReal;
    if (needJin <= jinsLeft) {
      counts[i] -= usedReal;
      const ok = canFormMeldsWithJins(counts, remainingMelds - 1, jinsLeft - needJin);
      counts[i] += usedReal;
      if (ok) return true;
    }
  }

  // Option 2: Sequences covering i within its suit (pos = 0..8)
  const pos = i % 9;
  const seqStarts = [];
  if (pos <= 6) seqStarts.push(i);
  if (pos >= 1 && pos <= 7 && counts[i - 1] === 0) seqStarts.push(i - 1);
  if (pos >= 2 && counts[i - 2] === 0 && counts[i - 1] === 0) seqStarts.push(i - 2);

  for (let sIdx = 0; sIdx < seqStarts.length; sIdx++) {
    const start = seqStarts[sIdx];
    const used = [false, false, false];
    let needJin = 0;
    for (let d = 0; d < 3; d++) {
      if (counts[start + d] > 0) {
        used[d] = true;
      } else {
        needJin += 1;
      }
    }
    if (needJin > jinsLeft) continue;

    for (let d = 0; d < 3; d++) {
      if (used[d]) counts[start + d] -= 1;
    }
    const ok = canFormMeldsWithJins(counts, remainingMelds - 1, jinsLeft - needJin);
    for (let d = 0; d < 3; d++) {
      if (used[d]) counts[start + d] += 1;
    }
    if (ok) return true;
  }

  return false;
}

function splitNonJinCounts(closedCounts, jinIndex) {
  const nonJin = new Array(SUITED_KIND_COUNT).fill(0);
  let total = 0;
  for (let i = 0; i < SUITED_KIND_COUNT; i++) {
    const n = closedCounts[i] || 0;
    if (!Number.isInteger(n) || n < 0 || n > 4) return null;
    total += n;
    nonJin[i] = i === jinIndex ? 0 : n;
  }
  for (let i = SUITED_KIND_COUNT; i < KIND_COUNT; i++) {
    if ((closedCounts[i] || 0) !== 0) return null;
  }
  const jinCount = isValidSuitedIndex(jinIndex) ? (closedCounts[jinIndex] || 0) : 0;
  return { nonJin, jinCount, total };
}

/**
 * Checks whether the hand forms a valid 5-meld + 1-pair shape with Jin wildcards.
 * Also reports whether Jinlong (3 Jins as own natural triplet) or Jinque (2 Jins as pair) is achievable.
 */
function analyzeFuzhouHandShape(closedCounts, openMeldsCount, jinIndex) {
  if (!Array.isArray(closedCounts) || closedCounts.length !== KIND_COUNT) {
    return { validStandard: false, isJinlong: false, isJinque: false, isSanjindao: false, jinCount: 0 };
  }
  if (!Number.isInteger(openMeldsCount) || openMeldsCount < 0 || openMeldsCount > 5) {
    return { validStandard: false, isJinlong: false, isJinque: false, isSanjindao: false, jinCount: 0 };
  }

  const split = splitNonJinCounts(closedCounts, jinIndex);
  if (!split) {
    return { validStandard: false, isJinlong: false, isJinque: false, isSanjindao: false, jinCount: 0 };
  }

  const { nonJin, jinCount, total } = split;
  const neededMelds = 5 - openMeldsCount;

  if (total !== neededMelds * 3 + 2) {
    return { validStandard: false, isJinlong: false, isJinque: false, isSanjindao: false, jinCount };
  }

  const isSanjindao = jinCount >= 3;

  // 1. Check Jinlong: 3 Jin tiles used strictly as their own natural triplet,
  //    remaining (neededMelds - 1) melds + 1 pair formed with ZERO wildcards.
  let isJinlong = false;
  if (jinCount === 3 && neededMelds >= 1) {
    const work = nonJin.slice();
    for (let i = 0; i < SUITED_KIND_COUNT; i++) {
      if (work[i] >= 2) {
        work[i] -= 2;
        if (canFormMeldsWithJins(work, neededMelds - 1, 0)) {
          isJinlong = true;
          work[i] += 2;
          break;
        }
        work[i] += 2;
      }
    }
  }

  // 2. Check Jinque: 2 Jin tiles used strictly as the pair (eyes),
  //    remaining Jin (0 or 1) available as wildcard across neededMelds.
  let isJinque = false;
  if (jinCount >= 2) {
    const work = nonJin.slice();
    isJinque = canFormMeldsWithJins(work, neededMelds, jinCount - 2);
  }

  // 3. Check general valid 5-meld + 1-pair shape (any pair choice).
  let validStandard = isJinlong || isJinque;
  if (!validStandard) {
    const work = nonJin.slice();
    // Pair of 2 real tiles
    for (let i = 0; i < SUITED_KIND_COUNT; i++) {
      if (work[i] >= 2) {
        work[i] -= 2;
        if (canFormMeldsWithJins(work, neededMelds, jinCount)) {
          validStandard = true;
          work[i] += 2;
          break;
        }
        work[i] += 2;
      }
    }
  }
  if (!validStandard && jinCount >= 1) {
    const work = nonJin.slice();
    // Pair of 1 real tile + 1 Jin
    for (let i = 0; i < SUITED_KIND_COUNT; i++) {
      if (work[i] >= 1) {
        work[i] -= 1;
        if (canFormMeldsWithJins(work, neededMelds, jinCount - 1)) {
          validStandard = true;
          work[i] += 1;
          break;
        }
        work[i] += 1;
      }
    }
  }

  return { validStandard, isJinlong, isJinque, isSanjindao, jinCount };
}

/**
 * Returns true iff closedCounts + openMeldsCount is a legal Fuzhou winning hand.
 * @param {number[]} closedCounts
 * @param {number} openMeldsCount
 * @param {{ jinIndex?: number, winType?: string }} [ctx]
 * @returns {boolean}
 */
function isFuzhouWinningHand(closedCounts, openMeldsCount, ctx = {}) {
  const jinIndex = ctx && isValidSuitedIndex(ctx.jinIndex) ? ctx.jinIndex : -1;
  const shape = analyzeFuzhouHandShape(closedCounts, openMeldsCount, jinIndex);
  const allowSanjindao = !ctx || ctx.winType !== 'discard_win';
  return shape.validStandard || (allowSanjindao && shape.isSanjindao);
}

/**
 * Returns true iff closedTiles + openMeldsCount qualifies for Qiangjin:
 * a valid standard 5-meld + 1-pair shape holding at most 3 Jin tiles.
 * @param {Array<{index: number, suit?: string}>} closedTiles
 * @param {number} openMeldsCount
 * @param {number} jinIndex
 * @returns {boolean}
 */
function canWinQiangjin(closedTiles, openMeldsCount, jinIndex) {
  if (!Array.isArray(closedTiles) || !isValidSuitedIndex(jinIndex)) return false;
  const playable = closedTiles.filter((t) => !isFuzhouBonusTile(t));
  const counts = countByIndex(playable);
  const shape = analyzeFuzhouHandShape(counts, openMeldsCount, jinIndex);
  return Boolean(shape.validStandard && shape.jinCount <= 3);
}

/**
 * Full Fuzhou hand evaluation and score breakdown.
 */
function evaluateFuzhouHand({
  closedTiles = [],
  openMelds = [],
  flowers = [],
  jinIndex = -1,
  winType = 'self_draw',
  isTianhu = false,
  isQiangjin = false,
  isDealer = false,
  lianzhuangCount = 0,
}) {
  const playable = closedTiles.filter((t) => !isFuzhouBonusTile(t));
  const counts = countByIndex(playable);
  const shape = analyzeFuzhouHandShape(counts, openMelds.length, jinIndex);
  const isSelfDrawLike = winType === 'self_draw';
  const canWin = shape.validStandard || (isSelfDrawLike && shape.isSanjindao);

  if (!canWin) {
    return {
      valid: false,
      winId: null,
      winName: null,
      winZh: null,
      winRank: -1,
      baseSum: 0,
      multiplier: 0,
      unitScore: 0,
      breakdown: [],
      isSelfDrawLike,
    };
  }

  // Pick the highest-value win tier.
  let winDef = isSelfDrawLike ? WIN_DEF_BY_ID.self_draw : WIN_DEF_BY_ID.pinghu;
  const candidates = [winDef];
  if (isSelfDrawLike && shape.isSanjindao) candidates.push(WIN_DEF_BY_ID.sanjindao);
  if (shape.isJinque) candidates.push(WIN_DEF_BY_ID.jinque);
  if (isSelfDrawLike && isQiangjin && shape.validStandard && shape.jinCount <= 3) {
    candidates.push(WIN_DEF_BY_ID.qiangjin);
  }
  if (isTianhu) candidates.push(WIN_DEF_BY_ID.tianhu);
  if (isSelfDrawLike && shape.isJinlong) candidates.push(WIN_DEF_BY_ID.jinlong);

  for (const cand of candidates) {
    if (cand.multiplier > winDef.multiplier) {
      winDef = cand;
    }
  }

  const breakdown = [
    { id: 'base', name: 'Base Score', zh: '底分', value: BASE_POINTS, note: '' },
  ];
  let baseSum = BASE_POINTS;

  const flowerScore = scoreFuzhouFlowers(flowers);
  if (flowerScore.count > 0) {
    breakdown.push({
      id: 'flowers',
      name: 'Bonus / Honor Tiles',
      zh: '花牌',
      value: flowerScore.count,
      note: `${flowerScore.count} exposed`,
    });
    baseSum += flowerScore.count;
  }
  if (flowerScore.honorQuads > 0) {
    const val = flowerScore.honorQuads * 2;
    breakdown.push({
      id: 'honor_quad',
      name: 'Four Identical Honors',
      zh: '四字同花',
      value: val,
      note: `${flowerScore.honorQuads} set${flowerScore.honorQuads === 1 ? '' : 's'} (counts as 6 each)`,
    });
    baseSum += val;
  }
  if (flowerScore.allFlowers) {
    breakdown.push({
      id: 'all_flowers',
      name: 'All 4 Flowers',
      zh: '四花齊',
      value: 2,
      note: '梅蘭菊竹 (counts as 6)',
    });
    baseSum += 2;
  }
  if (flowerScore.allSeasons) {
    breakdown.push({
      id: 'all_seasons',
      name: 'All 4 Seasons',
      zh: '四季齊',
      value: 2,
      note: '春夏秋冬 (counts as 6)',
    });
    baseSum += 2;
  }

  if (shape.jinCount > 0) {
    breakdown.push({
      id: 'jin',
      name: 'Jin in Hand',
      zh: '金牌',
      value: shape.jinCount,
      note: `${shape.jinCount} × +1`,
    });
    baseSum += shape.jinCount;
  }

  let openKongs = 0;
  let concealedKongs = 0;
  for (const m of openMelds) {
    if (!m || m.type !== 'kong') continue;
    if (m.kongKind === 'concealed') concealedKongs += 1;
    else openKongs += 1;
  }
  if (openKongs > 0) {
    breakdown.push({
      id: 'open_kong',
      name: 'Open Kong',
      zh: '明槓',
      value: openKongs,
      note: `${openKongs} × +1`,
    });
    baseSum += openKongs;
  }
  if (concealedKongs > 0) {
    const val = concealedKongs * 2;
    breakdown.push({
      id: 'concealed_kong',
      name: 'Concealed Kong',
      zh: '暗槓',
      value: val,
      note: `${concealedKongs} × +2`,
    });
    baseSum += val;
  }

  const lz = Number.isInteger(lianzhuangCount) && lianzhuangCount > 0 ? lianzhuangCount : 0;
  if (isDealer && lz > 0) {
    breakdown.push({
      id: 'lianzhuang',
      name: 'Dealer Streak',
      zh: '連莊',
      value: lz,
      note: `${lz} consecutive`,
    });
    baseSum += lz;
  }

  const multiplier = winDef.multiplier;
  const unitScore = baseSum * multiplier;

  return {
    valid: true,
    winId: winDef.id,
    winName: winDef.name,
    winZh: winDef.zh,
    winRank: winDef.rank,
    baseSum,
    multiplier,
    unitScore,
    breakdown,
    isSelfDrawLike,
  };
}

/**
 * Computes zero-sum point deltas for Fuzhou Mahjong.
 * - Self-draw (including Tianhu, Qiangjin, Sanjindao, Jinlong): each opponent pays unitScore; winner gains 3× unitScore.
 * - Discard win (包三家): discarder pays all 3 shares (3× unitScore); winner gains 3× unitScore.
 * - Exhaustive draw: [0, 0, 0, 0].
 */
function computeFuzhouPayout({ winnerSeat, discarderSeat, winType, unitScore }) {
  const deltas = [0, 0, 0, 0];
  if (winType === 'draw' || !Number.isInteger(winnerSeat) || winnerSeat < 0 || winnerSeat > 3) {
    return deltas;
  }
  const unit = Math.max(0, Number(unitScore) || 0);
  if (unit === 0) return deltas;

  if (winType === 'self_draw' || (winType !== 'discard_win' && (discarderSeat === null || discarderSeat === undefined))) {
    for (let i = 0; i < 4; i++) {
      if (i === winnerSeat) deltas[i] += unit * 3;
      else deltas[i] -= unit;
    }
    return deltas;
  }

  if (
    winType === 'discard_win' &&
    Number.isInteger(discarderSeat) &&
    discarderSeat >= 0 &&
    discarderSeat <= 3 &&
    discarderSeat !== winnerSeat
  ) {
    deltas[winnerSeat] += unit * 3;
    deltas[discarderSeat] -= unit * 3;
  }
  return deltas;
}

/**
 * Returns live status summary for the player's own seat in Fuzhou mode.
 */
function evaluateLiveFuzhouStatus({
  closedTiles = [],
  openMelds = [],
  flowers = [],
  jinIndex = -1,
  isDealer = false,
  lianzhuangCount = 0,
  hasDiscardedJin = false,
  reservedWallCount = BASE_RESERVED_WALL - 1,
}) {
  const flowerScore = scoreFuzhouFlowers(flowers);
  let jinCount = 0;
  for (const t of closedTiles) {
    if (t && t.index === jinIndex) jinCount += 1;
  }
  let openKongs = 0;
  let concealedKongs = 0;
  for (const m of openMelds) {
    if (!m || m.type !== 'kong') continue;
    if (m.kongKind === 'concealed') concealedKongs += 1;
    else openKongs += 1;
  }
  const lz = isDealer && lianzhuangCount > 0 ? lianzhuangCount : 0;
  const currentBase = BASE_POINTS + flowerScore.points + jinCount + openKongs + concealedKongs * 2 + lz;

  return {
    basePoints: BASE_POINTS,
    currentBase,
    flowerCount: flowerScore.count,
    flowerPoints: flowerScore.points,
    honorQuads: flowerScore.honorQuads,
    allFlowers: flowerScore.allFlowers,
    allSeasons: flowerScore.allSeasons,
    jinCount,
    openKongs,
    concealedKongs,
    lianzhuangBonus: lz,
    hasDiscardedJin: Boolean(hasDiscardedJin),
    reservedWallCount,
  };
}

module.exports = {
  STARTING_POINTS,
  BASE_POINTS,
  BASE_RESERVED_WALL,
  FUZHOU_HAND_SIZE,
  WIN_DEFS,
  BONUS_SCORE_DEFS,
  FUZHOU_SCORING_GUIDE,
  isValidSuitedIndex,
  countHonorQuads,
  scoreFuzhouFlowers,
  computeReservedWallCount,
  analyzeFuzhouHandShape,
  isFuzhouWinningHand,
  canWinQiangjin,
  evaluateFuzhouHand,
  computeFuzhouPayout,
  evaluateLiveFuzhouStatus,
};
