'use strict';

const { KIND_COUNT, countByIndex, isNumberedSuit, isBonusTile } = require('./tiles');
const { isThirteenOrphans, evaluateHkHand } = require('./hkScoring');

const RULES_ID = 'barebones-v1';
const VALID_VARIANTS = Object.freeze(['barebones-v1', 'hk-old-style']);
const DEFAULT_HK_CONFIG = Object.freeze({ variant: 'hk-old-style', minFan: 3, maxFan: 10 });
const HK_MIN_FAN_OPTIONS = Object.freeze([0, 1, 2, 3, 4, 5]);
const HK_MAX_FAN_OPTIONS = Object.freeze([8, 10, 13]);

const PRIORITY = Object.freeze({
  pass: 0,
  chi: 1,
  pong: 2,
  kong: 2,
  win: 3,
});

function canFormMelds(counts, remainingMelds, startIdx) {
  if (remainingMelds === 0) return true;

  let i = startIdx;
  while (i < KIND_COUNT && counts[i] === 0) {
    i += 1;
  }
  if (i >= KIND_COUNT) return false;

  if (counts[i] >= 3) {
    counts[i] -= 3;
    const ok = canFormMelds(counts, remainingMelds - 1, i);
    counts[i] += 3;
    if (ok) return true;
  }

  if (
    isNumberedSuit(i) &&
    (i % 9) <= 6 &&
    counts[i + 1] > 0 &&
    counts[i + 2] > 0
  ) {
    counts[i] -= 1;
    counts[i + 1] -= 1;
    counts[i + 2] -= 1;
    const ok = canFormMelds(counts, remainingMelds - 1, i);
    counts[i] += 1;
    counts[i + 1] += 1;
    counts[i + 2] += 1;
    if (ok) return true;
  }

  return false;
}

/**
 * Checks whether closedCounts + openMeldsCount forms a valid winning hand.
 * In barebones-v1: 4 melds + 1 pair (sequences only within 0..8, 9..17, 18..26).
 * In hk-old-style: 4 melds + 1 pair OR Thirteen Orphans.
 *
 * @param {number[]} closedCounts - Length-34 array of tile counts (not mutated).
 * @param {number} openMeldsCount - Number of locked open/concealed melds (0..4).
 * @param {{ variant?: string }} [ctx]
 * @returns {boolean}
 */
function isWinningHand(closedCounts, openMeldsCount, ctx) {
  if (!Array.isArray(closedCounts) || closedCounts.length !== KIND_COUNT) {
    return false;
  }
  if (!Number.isInteger(openMeldsCount) || openMeldsCount < 0 || openMeldsCount > 4) {
    return false;
  }

  if (ctx && ctx.variant === 'hk-old-style' && isThirteenOrphans(closedCounts, openMeldsCount)) {
    return true;
  }

  const neededMelds = 4 - openMeldsCount;
  const counts = closedCounts.slice();
  let total = 0;

  for (let i = 0; i < KIND_COUNT; i++) {
    const n = counts[i];
    if (!Number.isInteger(n) || n < 0 || n > 4) {
      return false;
    }
    total += n;
  }

  if (total !== neededMelds * 3 + 2) return false;

  for (let i = 0; i < KIND_COUNT; i++) {
    if (counts[i] >= 2) {
      counts[i] -= 2;
      const ok = canFormMelds(counts, neededMelds, 0);
      counts[i] += 2;
      if (ok) return true;
    }
  }
  return false;
}

function groupTileIdsByIndex(handTiles) {
  const byIndex = Array.from({ length: KIND_COUNT }, () => []);
  for (let i = 0; i < handTiles.length; i++) {
    const tile = handTiles[i];
    if (isBonusTile(tile) || tile.index < 0 || tile.index >= KIND_COUNT) continue;
    byIndex[tile.index].push(tile.id);
  }
  for (let i = 0; i < KIND_COUNT; i++) {
    if (byIndex[i].length > 1) {
      byIndex[i].sort((a, b) => a - b);
    }
  }
  return byIndex;
}

/**
 * Evaluates all legal claims a non-discarder seat can make on a discarded tile.
 * On the final river-bottom discard (wallRemaining === 0), only Win is allowed.
 * In hk-old-style, canWin also requires meeting ctx.minFan.
 *
 * @param {object} params
 * @param {number} params.seat
 * @param {number} params.discarder
 * @param {{id: number, index: number, suit?: string}} params.tile
 * @param {Array<{id: number, index: number, suit?: string}>} params.handTiles
 * @param {Array<object>} [params.openMelds]
 * @param {number} params.wallRemaining
 * @param {object} [params.ctx]
 * @returns {{ canWin: boolean, kongOption: object|null, canPong: boolean, chiOptions: Array<{tileIds: number[], indices: number[]}> }}
 */
function getDiscardClaims({ seat, discarder, tile, handTiles, openMelds = [], wallRemaining, ctx }) {
  if (seat === discarder || !tile || isBonusTile(tile)) {
    return { canWin: false, kongOption: null, canPong: false, chiOptions: [] };
  }

  const playableHand = handTiles.filter((t) => !isBonusTile(t));
  const counts = countByIndex(playableHand);
  const countsWithTile = counts.slice();
  countsWithTile[tile.index] += 1;

  let canWin = isWinningHand(countsWithTile, openMelds.length, ctx);
  if (canWin && ctx && ctx.variant === 'hk-old-style') {
    const minFan = Number.isInteger(ctx.minFan) ? ctx.minFan : DEFAULT_HK_CONFIG.minFan;
    const maxFan = Number.isInteger(ctx.maxFan) ? ctx.maxFan : DEFAULT_HK_CONFIG.maxFan;
    const hkRes = evaluateHkHand({
      closedTiles: playableHand,
      openMelds,
      winningTile: tile,
      flowers: ctx.flowers || [],
      winType: 'discard_win',
      seatWind: ctx.seatWind,
      roundWind: ctx.roundWind,
      isLastTile: wallRemaining <= 0,
      isKongReplacement: false,
      isFirstTurn: Boolean(ctx.isFirstTurn),
      isDealer: Boolean(ctx.isDealer),
      maxFan,
    });
    canWin = hkRes.valid && hkRes.rawFan >= minFan;
  }

  if (wallRemaining <= 0) {
    return { canWin, kongOption: null, canPong: false, chiOptions: [] };
  }

  const byIndex = groupTileIdsByIndex(playableHand);
  const matchIds = byIndex[tile.index];

  const kongOption = matchIds.length === 3
    ? { kind: 'discard', index: tile.index, tileIds: matchIds.slice(0, 3) }
    : null;

  const canPong = matchIds.length >= 2;
  const chiOptions = [];

  if (seat === (discarder + 1) % 4 && isNumberedSuit(tile.index)) {
    const pos = tile.index % 9;
    const candidates = [];
    if (pos >= 2) candidates.push([tile.index - 2, tile.index - 1]);
    if (pos >= 1 && pos <= 7) candidates.push([tile.index - 1, tile.index + 1]);
    if (pos <= 6) candidates.push([tile.index + 1, tile.index + 2]);

    for (const [idxA, idxB] of candidates) {
      if (byIndex[idxA].length > 0 && byIndex[idxB].length > 0) {
        chiOptions.push({
          tileIds: [byIndex[idxA][0], byIndex[idxB][0]],
          indices: [idxA, idxB],
        });
      }
    }
  }

  return { canWin, kongOption, canPong, chiOptions };
}

/**
 * Evaluates all legal self-turn actions (self-draw Win, concealed Kong, added Kong).
 * All Kong declarations are disabled when wallRemaining === 0.
 * Bonus tiles are ignored if present in handTiles.
 * In hk-old-style, canWin also requires meeting ctx.minFan.
 *
 * @param {object} params
 * @param {Array<{id: number, index: number, suit?: string}>} params.handTiles
 * @param {Array<{type: string, index?: number, tiles?: Array<{index: number}>}>} [params.openMelds]
 * @param {number} params.wallRemaining
 * @param {object} [params.ctx]
 * @returns {{ canWin: boolean, kongOptions: Array<{kind: 'concealed'|'added', index: number, tileIds: number[]}> }}
 */
function getSelfActions({ handTiles, openMelds = [], wallRemaining, ctx }) {
  const playableHand = handTiles.filter((t) => !isBonusTile(t));
  const counts = countByIndex(playableHand);
  let canWin = isWinningHand(counts, openMelds.length, ctx);
  if (canWin && ctx && ctx.variant === 'hk-old-style') {
    const minFan = Number.isInteger(ctx.minFan) ? ctx.minFan : DEFAULT_HK_CONFIG.minFan;
    const maxFan = Number.isInteger(ctx.maxFan) ? ctx.maxFan : DEFAULT_HK_CONFIG.maxFan;
    const hkRes = evaluateHkHand({
      closedTiles: playableHand,
      openMelds,
      winningTile: ctx.winningTile || null,
      flowers: ctx.flowers || [],
      winType: 'self_draw',
      seatWind: ctx.seatWind,
      roundWind: ctx.roundWind,
      isLastTile: wallRemaining <= 0,
      isKongReplacement: Boolean(ctx.isKongReplacement),
      isFirstTurn: Boolean(ctx.isFirstTurn),
      isDealer: Boolean(ctx.isDealer),
      maxFan,
    });
    canWin = hkRes.valid && hkRes.rawFan >= minFan;
  }

  const kongOptions = [];

  if (wallRemaining > 0) {
    const byIndex = groupTileIdsByIndex(playableHand);

    for (let index = 0; index < KIND_COUNT; index++) {
      if (byIndex[index].length === 4) {
        kongOptions.push({
          kind: 'concealed',
          index,
          tileIds: byIndex[index].slice(0, 4),
        });
      }
    }

    const seenAdded = new Set();
    for (let i = 0; i < openMelds.length; i++) {
      const meld = openMelds[i];
      if (meld.type !== 'pong') continue;
      const idx = meld.index !== undefined
        ? meld.index
        : (meld.tiles && meld.tiles[0] ? meld.tiles[0].index : undefined);
      if (idx === undefined || seenAdded.has(idx)) continue;
      if (byIndex[idx] && byIndex[idx].length >= 1) {
        seenAdded.add(idx);
        kongOptions.push({
          kind: 'added',
          index: idx,
          tileIds: [byIndex[idx][0]],
        });
      }
    }
  }

  return { canWin, kongOptions };
}

/**
 * Compares two claim submissions relative to the discarder seat.
 * Returns negative if `a` beats `b`, positive if `b` beats `a`, 0 if tied.
 * Double-Win ties break by smallest counter-clockwise distance from discarder.
 *
 * @param {{type: string, seat: number}} a
 * @param {{type: string, seat: number}} b
 * @param {number} discarder
 * @returns {number}
 */
function compareClaims(a, b, discarder) {
  const pa = PRIORITY[a.type] ?? 0;
  const pb = PRIORITY[b.type] ?? 0;
  if (pa !== pb) {
    return pb - pa;
  }
  if (a.type === 'win' && b.type === 'win') {
    const da = (a.seat - discarder + 4) % 4;
    const db = (b.seat - discarder + 4) % 4;
    return da - db;
  }
  return 0;
}

module.exports = {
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
};
