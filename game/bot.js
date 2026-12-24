'use strict';

const { KIND_COUNT, countByIndex, isNumberedSuit, isBonusTile, isFuzhouBonusTile } = require('./tiles');

const WIND_MAP = Object.freeze({ E: 0, S: 1, W: 2, N: 3 });

function isFuzhouCtx(ctx) {
  return Boolean(ctx && ctx.variant === 'fuzhou');
}

function fuzhouJinIndex(ctx) {
  if (!isFuzhouCtx(ctx)) return -1;
  return Number.isInteger(ctx.jinIndex) && ctx.jinIndex >= 0 && ctx.jinIndex <= 26
    ? ctx.jinIndex
    : -1;
}

function parseWindIdx(wind) {
  if (Number.isInteger(wind) && wind >= 0 && wind <= 3) return wind;
  if (typeof wind === 'string' && Object.prototype.hasOwnProperty.call(WIND_MAP, wind)) {
    return WIND_MAP[wind];
  }
  return -1;
}

function hkHonorValue(idx, ctx) {
  if (!ctx || ctx.variant !== 'hk-old-style') return 0;
  if (idx >= 31 && idx <= 33) return 1;
  if (idx >= 27 && idx <= 30) {
    const w = idx - 27;
    let value = 0;
    if (w === parseWindIdx(ctx.seatWind)) value += 1;
    if (w === parseWindIdx(ctx.roundWind)) value += 1;
    return value;
  }
  return 0;
}

const OPEN_MELD_SCORE = 300;
const CONCEALED_MELD_SCORE = 325;
const FIRST_PAIR_BONUS = 50;
const SUIT_PAIR_SCORE = 110;
const HONOR_PAIR_SCORE = 105;
const OPEN_WAIT_SCORE = 65;
const EDGE_WAIT_SCORE = 42;
const GAP_WAIT_SCORE = 38;
const PONG_CLAIM_MIN_GAIN = 30;
const CHI_CLAIM_MIN_GAIN = 40;

const EMPTY_VISIBLE = Object.freeze(new Array(KIND_COUNT).fill(0));

function isolatedSuitValue(pos, visibleCount, inHandCount) {
  let base;
  if (pos === 0 || pos === 8) base = 6;
  else if (pos === 1 || pos === 7) base = 12;
  else if (pos === 2 || pos === 6) base = 18;
  else base = 20;

  const live = Math.max(0, 4 - visibleCount - inHandCount);
  return base + live * 0.5;
}

function isolatedHonorValue(visibleCount, inHandCount) {
  const live = Math.max(0, 4 - visibleCount - inHandCount);
  if (live === 0) return -10;
  return live - 4;
}

function encodeSuitKey(counts, base) {
  let key = 0;
  for (let i = 0; i < 9; i++) {
    key = key * 5 + counts[base + i];
  }
  return key;
}

function bestSuitScore(counts, base, visibleCounts, origCounts, memo) {
  let first = -1;
  for (let p = 0; p < 9; p++) {
    if (counts[base + p] > 0) {
      first = p;
      break;
    }
  }
  if (first === -1) return { score: 0, pairs: 0 };

  const key = encodeSuitKey(counts, base);
  const cached = memo.get(key);
  if (cached !== undefined) return cached;

  const idx = base + first;
  let best = { score: -Infinity, pairs: 0 };

  const consider = (candScore, candPairs) => {
    if (candScore > best.score) {
      best = { score: candScore, pairs: candPairs };
    }
  };

  if (counts[idx] >= 3) {
    counts[idx] -= 3;
    const sub = bestSuitScore(counts, base, visibleCounts, origCounts, memo);
    counts[idx] += 3;
    consider(CONCEALED_MELD_SCORE + sub.score, sub.pairs);
  }

  if (first <= 6 && counts[idx + 1] > 0 && counts[idx + 2] > 0) {
    counts[idx] -= 1;
    counts[idx + 1] -= 1;
    counts[idx + 2] -= 1;
    const sub = bestSuitScore(counts, base, visibleCounts, origCounts, memo);
    counts[idx] += 1;
    counts[idx + 1] += 1;
    counts[idx + 2] += 1;
    consider(CONCEALED_MELD_SCORE + sub.score, sub.pairs);
  }

  if (counts[idx] >= 2) {
    const live = Math.max(0, 4 - (visibleCounts[idx] || 0) - origCounts[idx]);
    counts[idx] -= 2;
    const sub = bestSuitScore(counts, base, visibleCounts, origCounts, memo);
    counts[idx] += 2;
    consider(SUIT_PAIR_SCORE + live * 2 + sub.score, sub.pairs + 1);
  }

  if (first <= 7 && counts[idx + 1] > 0) {
    const openEnded = first >= 1 && first <= 6;
    counts[idx] -= 1;
    counts[idx + 1] -= 1;
    const sub = bestSuitScore(counts, base, visibleCounts, origCounts, memo);
    counts[idx] += 1;
    counts[idx + 1] += 1;
    consider((openEnded ? OPEN_WAIT_SCORE : EDGE_WAIT_SCORE) + sub.score, sub.pairs);
  }

  if (first <= 6 && counts[idx + 2] > 0) {
    counts[idx] -= 1;
    counts[idx + 2] -= 1;
    const sub = bestSuitScore(counts, base, visibleCounts, origCounts, memo);
    counts[idx] += 1;
    counts[idx + 2] += 1;
    consider(GAP_WAIT_SCORE + sub.score, sub.pairs);
  }

  {
    const singleVal = isolatedSuitValue(first, visibleCounts[idx] || 0, origCounts[idx]);
    counts[idx] -= 1;
    const sub = bestSuitScore(counts, base, visibleCounts, origCounts, memo);
    counts[idx] += 1;
    consider(singleVal + sub.score, sub.pairs);
  }

  memo.set(key, best);
  return best;
}

function scoreHandCounts(counts, openMeldsCount, visibleCounts, ctx) {
  const work = counts.slice();
  const visible = visibleCounts || EMPTY_VISIBLE;
  const jinIdx = fuzhouJinIndex(ctx);
  let jinCount = 0;
  if (jinIdx >= 0) {
    jinCount = work[jinIdx] || 0;
    work[jinIdx] = 0;
  }
  let score = openMeldsCount * OPEN_MELD_SCORE;
  let pairs = 0;

  if (jinCount > 0) {
    score += jinCount * 350 + (jinCount >= 2 ? 200 : 0);
  }

  for (const base of [0, 9, 18]) {
    const res = bestSuitScore(work, base, visible, counts, new Map());
    score += res.score;
    pairs += res.pairs;
  }

  for (let idx = 27; idx < KIND_COUNT; idx++) {
    const c = work[idx];
    if (c === 0) continue;
    const vis = visible[idx] || 0;
    const live = Math.max(0, 4 - vis - c);
    const hkVal = hkHonorValue(idx, ctx);
    if (c === 4) {
      score += CONCEALED_MELD_SCORE + 25 + hkVal * 40;
    } else if (c === 3) {
      score += CONCEALED_MELD_SCORE + hkVal * 40;
    } else if (c === 2) {
      score += HONOR_PAIR_SCORE + live * 2 + hkVal * 25;
      pairs += 1;
    } else {
      const baseHonor = isolatedHonorValue(vis, c);
      score += live > 0 ? baseHonor + hkVal * 11 : baseHonor;
    }
  }

  if (pairs >= 1) {
    score += FIRST_PAIR_BONUS;
  }
  return score;
}

function discardTieBreak(index) {
  if (!isNumberedSuit(index)) return 0;
  const pos = index % 9;
  const distFromEdge = Math.min(pos, 8 - pos);
  return 1 + distFromEdge;
}

function bestPostClaimScore(countsAfterClaim, openMeldsCount, visibleCounts, ctx) {
  const jinIdx = fuzhouJinIndex(ctx);
  let best = -Infinity;
  for (let idx = 0; idx < KIND_COUNT; idx++) {
    if (countsAfterClaim[idx] <= 0) continue;
    if (idx === jinIdx) continue;
    countsAfterClaim[idx] -= 1;
    const s = scoreHandCounts(countsAfterClaim, openMeldsCount, visibleCounts, ctx);
    countsAfterClaim[idx] += 1;
    if (s > best) best = s;
  }
  if (best === -Infinity) {
    if (jinIdx >= 0 && countsAfterClaim[jinIdx] > 0) {
      countsAfterClaim[jinIdx] -= 1;
      const forced = scoreHandCounts(countsAfterClaim, openMeldsCount, visibleCounts, ctx);
      countsAfterClaim[jinIdx] += 1;
      return forced;
    }
    return scoreHandCounts(countsAfterClaim, openMeldsCount, visibleCounts, ctx);
  }
  return best;
}

/**
 * Chooses a self-turn action (Win or Kong) or null to proceed to discard.
 *
 * @param {object} params
 * @param {Array<{id: number, index: number}>} params.handTiles
 * @param {Array<object>} [params.openMelds]
 * @param {{ canWin: boolean, kongOptions: Array<{kind: string, index: number, tileIds: number[]}> }} params.selfActions
 * @returns {{ type: 'win' } | { type: 'kong', kind: string, index: number, tileIds: number[] } | null}
 */
function chooseSelfAction({ selfActions }) {
  if (!selfActions) return null;
  if (selfActions.canWin) {
    return { type: 'win' };
  }
  const kongOptions = selfActions.kongOptions;
  if (Array.isArray(kongOptions) && kongOptions.length > 0) {
    const added = kongOptions.find((opt) => opt.kind === 'added');
    const chosen = added || kongOptions[0];
    return {
      type: 'kong',
      kind: chosen.kind,
      index: chosen.index,
      tileIds: chosen.tileIds.slice(),
    };
  }
  return null;
}

/**
 * Chooses a claim response to another player's discard.
 * Always takes Win; declares discard Kong when eligible; selectively takes
 * Pong or Chi only when post-discard hand shape improves meaningfully.
 *
 * @param {object} params
 * @param {Array<{id: number, index: number}>} params.handTiles
 * @param {Array<object>} [params.openMelds]
 * @param {{ canWin: boolean, kongOption: object|null, canPong: boolean, chiOptions: Array<{tileIds: number[], indices: number[]}> }} params.claims
 * @param {{ id: number, index: number }} params.discardedTile
 * @param {number[]} [params.visibleCounts]
 * @returns {{ type: 'win'|'kong'|'pong'|'chi'|'pass', kind?: string, index?: number, tileIds?: number[] }}
 */
function chooseClaim({ handTiles, openMelds = [], claims, discardedTile, visibleCounts, ctx }) {
  if (!claims) return { type: 'pass' };
  if (claims.canWin) return { type: 'win' };

  const fuzhou = isFuzhouCtx(ctx);
  const bonusFn = fuzhou ? isFuzhouBonusTile : isBonusTile;
  const jinIdx = fuzhouJinIndex(ctx);
  const playableHand = handTiles.filter((t) => !bonusFn(t));
  const handIdToIndex = new Map();
  for (let i = 0; i < playableHand.length; i++) {
    handIdToIndex.set(playableHand[i].id, playableHand[i].index);
  }

  if (fuzhou && discardedTile && discardedTile.index === jinIdx) {
    return { type: 'pass' };
  }

  if (
    claims.kongOption &&
    (!fuzhou || claims.kongOption.index !== jinIdx) &&
    Array.isArray(claims.kongOption.tileIds) &&
    claims.kongOption.tileIds.length === 3 &&
    claims.kongOption.tileIds.every((id) => handIdToIndex.has(id))
  ) {
    return {
      type: 'kong',
      kind: claims.kongOption.kind,
      index: claims.kongOption.index,
      tileIds: claims.kongOption.tileIds.slice(),
    };
  }

  const counts = countByIndex(playableHand);
  const openCount = openMelds.length;
  const baseScore = scoreHandCounts(counts, openCount, visibleCounts, ctx);
  let bestChoice = { type: 'pass' };
  let bestGain = -Infinity;

  if (claims.canPong && discardedTile && !bonusFn(discardedTile) && discardedTile.index !== jinIdx && counts[discardedTile.index] >= 2) {
    const nextCounts = counts.slice();
    nextCounts[discardedTile.index] -= 2;
    const afterScore = bestPostClaimScore(nextCounts, openCount + 1, visibleCounts, ctx);
    const gain = afterScore - baseScore;
    if (gain >= PONG_CLAIM_MIN_GAIN && gain > bestGain) {
      bestGain = gain;
      bestChoice = { type: 'pong' };
    }
  }

  if (Array.isArray(claims.chiOptions) && claims.chiOptions.length > 0) {
    for (const opt of claims.chiOptions) {
      if (!Array.isArray(opt.tileIds) || opt.tileIds.length !== 2) continue;
      if (opt.tileIds[0] === opt.tileIds[1]) continue;
      const idxA = handIdToIndex.get(opt.tileIds[0]);
      const idxB = handIdToIndex.get(opt.tileIds[1]);
      if (idxA === undefined || idxB === undefined) continue;
      if (idxA === jinIdx || idxB === jinIdx) continue;

      const nextCounts = counts.slice();
      nextCounts[idxA] -= 1;
      nextCounts[idxB] -= 1;
      const afterScore = bestPostClaimScore(nextCounts, openCount + 1, visibleCounts, ctx);
      const gain = afterScore - baseScore;
      if (gain >= CHI_CLAIM_MIN_GAIN && gain > bestGain) {
        bestGain = gain;
        bestChoice = { type: 'chi', tileIds: opt.tileIds.slice() };
      }
    }
  }

  return bestChoice;
}

/**
 * Picks a tileId from handTiles to discard, discarding isolated winds/dragons
 * and terminals first while preserving pairs, triplets, and adjacent suited tiles.
 * In hk-old-style, dragons and seat/round winds receive a modest keep bonus.
 *
 * @param {object} params
 * @param {Array<{id: number, index: number, suit?: string}>} params.handTiles
 * @param {Array<object>} [params.openMelds]
 * @param {number[]} [params.visibleCounts]
 * @param {object} [params.ctx]
 * @returns {number} tileId present in handTiles
 */
function chooseDiscard({ handTiles, openMelds = [], visibleCounts, ctx }) {
  if (!Array.isArray(handTiles) || handTiles.length === 0) {
    throw new Error('Cannot choose discard from an empty hand');
  }
  const fuzhou = isFuzhouCtx(ctx);
  const bonusFn = fuzhou ? isFuzhouBonusTile : isBonusTile;
  const jinIdx = fuzhouJinIndex(ctx);
  const playableHand = handTiles.filter((t) => !bonusFn(t));
  if (playableHand.length === 0) {
    return handTiles[0].id;
  }
  if (playableHand.length === 1) {
    return playableHand[0].id;
  }

  const nonJinHand = jinIdx >= 0 ? playableHand.filter((t) => t.index !== jinIdx) : playableHand;
  const candidateHand = nonJinHand.length > 0 ? nonJinHand : playableHand;

  const counts = countByIndex(playableHand);
  const openCount = openMelds.length;
  const bestTileByIndex = new Map();

  for (let i = 0; i < candidateHand.length; i++) {
    const t = candidateHand[i];
    const prev = bestTileByIndex.get(t.index);
    if (prev === undefined || t.id < prev) {
      bestTileByIndex.set(t.index, t.id);
    }
  }

  let bestScore = -Infinity;
  let bestTie = Infinity;
  let bestTileId = candidateHand[0].id;

  for (const [idx, tileId] of bestTileByIndex.entries()) {
    counts[idx] -= 1;
    const remainingScore = scoreHandCounts(counts, openCount, visibleCounts, ctx);
    counts[idx] += 1;

    const tie = discardTieBreak(idx);
    if (
      remainingScore > bestScore ||
      (remainingScore === bestScore && tie < bestTie) ||
      (remainingScore === bestScore && tie === bestTie && tileId < bestTileId)
    ) {
      bestScore = remainingScore;
      bestTie = tie;
      bestTileId = tileId;
    }
  }

  return bestTileId;
}

module.exports = {
  chooseSelfAction,
  chooseClaim,
  chooseDiscard,
};
