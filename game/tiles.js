'use strict';

const crypto = require('node:crypto');

const TOTAL_TILES = 136;
const KIND_COUNT = 34;
const BONUS_KIND_COUNT = 8;
const TOTAL_TILES_HK = TOTAL_TILES + BONUS_KIND_COUNT;
const TOTAL_TILES_FUZHOU = TOTAL_TILES_HK;
const SUITED_KIND_COUNT = 27;

function buildTileDefs() {
  const defs = [];
  const numberedSuits = [
    { suit: 'wan', codePrefix: 'm', labelSuffix: 'W' },
    { suit: 'tong', codePrefix: 'p', labelSuffix: 'P' },
    { suit: 'suo', codePrefix: 's', labelSuffix: 'S' },
  ];

  let index = 0;
  for (const { suit, codePrefix, labelSuffix } of numberedSuits) {
    for (let value = 1; value <= 9; value++) {
      defs.push(Object.freeze({
        index,
        suit,
        value,
        code: `${codePrefix}${value}`,
        label: `${value}${labelSuffix}`,
      }));
      index += 1;
    }
  }

  const winds = ['E', 'S', 'W', 'N'];
  for (let i = 0; i < winds.length; i++) {
    defs.push(Object.freeze({
      index,
      suit: 'wind',
      value: i + 1,
      code: winds[i],
      label: winds[i],
    }));
    index += 1;
  }

  const dragons = [
    { code: 'RD', label: 'C' },
    { code: 'GD', label: 'F' },
    { code: 'WD', label: 'B' },
  ];
  for (let i = 0; i < dragons.length; i++) {
    defs.push(Object.freeze({
      index,
      suit: 'dragon',
      value: i + 1,
      code: dragons[i].code,
      label: dragons[i].label,
    }));
    index += 1;
  }

  return Object.freeze(defs);
}

const TILE_DEFS = buildTileDefs();

function buildBonusDefs() {
  const flowers = ['梅', '蘭', '菊', '竹'];
  const seasons = ['春', '夏', '秋', '冬'];
  const defs = [];
  let index = KIND_COUNT;

  for (let i = 0; i < flowers.length; i++) {
    defs.push(Object.freeze({
      index,
      suit: 'flower',
      value: i + 1,
      code: `F${i + 1}`,
      label: `F${i + 1}`,
      glyph: flowers[i],
    }));
    index += 1;
  }

  for (let i = 0; i < seasons.length; i++) {
    defs.push(Object.freeze({
      index,
      suit: 'season',
      value: i + 1,
      code: `S${i + 1}`,
      label: `S${i + 1}`,
      glyph: seasons[i],
    }));
    index += 1;
  }

  return Object.freeze(defs);
}

const BONUS_DEFS = buildBonusDefs();
const ALL_TILE_DEFS = Object.freeze([...TILE_DEFS, ...BONUS_DEFS]);

/**
 * Returns true iff tile is a Flower or Season bonus tile.
 * @param {{suit?: string}|null|undefined} tile
 * @returns {boolean}
 */
function isBonusTile(tile) {
  return Boolean(tile && (tile.suit === 'flower' || tile.suit === 'season'));
}

/**
 * Returns true iff tile is a Wind or Dragon honor tile.
 * @param {{suit?: string}|null|undefined} tile
 * @returns {boolean}
 */
function isHonorTile(tile) {
  return Boolean(tile && (tile.suit === 'wind' || tile.suit === 'dragon'));
}

/**
 * Returns true iff tile counts as a bonus (replacement/flower) tile in Fuzhou Mahjong.
 * All 36 honors (Winds/Dragons) and Flowers/Seasons are replaced immediately.
 * @param {{suit?: string}|null|undefined} tile
 * @returns {boolean}
 */
function isFuzhouBonusTile(tile) {
  return isBonusTile(tile) || isHonorTile(tile);
}

/**
 * Returns the suit name for a tile kind index (0..33).
 * @param {number} index
 * @returns {'wan'|'tong'|'suo'|'wind'|'dragon'}
 */
function suitOfIndex(index) {
  if (!Number.isInteger(index) || index < 0 || index >= KIND_COUNT) {
    throw new RangeError(`Invalid tile index: ${index}`);
  }
  return TILE_DEFS[index].suit;
}

/**
 * Returns true iff index refers to a numbered suit (wan 0..8, tong 9..17, suo 18..26).
 * @param {number} index
 * @returns {boolean}
 */
function isNumberedSuit(index) {
  return Number.isInteger(index) && index >= 0 && index <= 26;
}

/**
 * Creates the standard 136-tile deck (4 copies of each of the 34 tile kinds),
 * or the 144-tile Hong Kong deck when options.includeBonus is true.
 * @param {{ includeBonus?: boolean }} [options]
 * @returns {Array<{id: number, index: number, suit: string, value: number, code: string, label: string, glyph?: string}>}
 */
function createDeck(options = {}) {
  const includeBonus = Boolean(options && options.includeBonus);
  const deck = new Array(includeBonus ? TOTAL_TILES_HK : TOTAL_TILES);
  for (let id = 0; id < TOTAL_TILES; id++) {
    const index = Math.floor(id / 4);
    const def = TILE_DEFS[index];
    deck[id] = {
      id,
      index,
      suit: def.suit,
      value: def.value,
      code: def.code,
      label: def.label,
    };
  }
  if (includeBonus) {
    for (let i = 0; i < BONUS_KIND_COUNT; i++) {
      const def = BONUS_DEFS[i];
      const id = TOTAL_TILES + i;
      deck[id] = {
        id,
        index: def.index,
        suit: def.suit,
        value: def.value,
        code: def.code,
        label: def.label,
        glyph: def.glyph,
      };
    }
  }
  return deck;
}

/**
 * Returns a Fisher-Yates shuffled copy of tiles without mutating the input array.
 * @template T
 * @param {T[]} tiles
 * @param {(min: number, max: number) => number} [randInt]
 * @returns {T[]}
 */
function shuffle(tiles, randInt = crypto.randomInt) {
  const copy = tiles.slice();
  for (let i = copy.length - 1; i > 0; i--) {
    const j = randInt(0, i + 1);
    const tmp = copy[i];
    copy[i] = copy[j];
    copy[j] = tmp;
  }
  return copy;
}

/**
 * Returns a copy of tiles sorted deterministically by index then id.
 * @param {Array<{id: number, index: number}>} tiles
 * @returns {Array<{id: number, index: number}>}
 */
function sortTiles(tiles) {
  return tiles.slice().sort((a, b) => a.index - b.index || a.id - b.id);
}

/**
 * Builds a 34-element frequency array indexed by tile.index.
 * Bonus tiles (Flower/Season, index 34..41) are ignored.
 * @param {Array<{index: number, suit?: string}>} tiles
 * @returns {number[]}
 */
function countByIndex(tiles) {
  const counts = new Array(KIND_COUNT).fill(0);
  for (let i = 0; i < tiles.length; i++) {
    const tile = tiles[i];
    if (isBonusTile(tile)) continue;
    const idx = tile.index;
    if (!Number.isInteger(idx) || idx < 0 || idx >= KIND_COUNT + BONUS_KIND_COUNT) {
      throw new RangeError(`Invalid tile index: ${idx}`);
    }
    if (idx >= KIND_COUNT) continue;
    counts[idx] += 1;
  }
  return counts;
}

module.exports = {
  TOTAL_TILES,
  TOTAL_TILES_HK,
  TOTAL_TILES_FUZHOU,
  KIND_COUNT,
  SUITED_KIND_COUNT,
  BONUS_KIND_COUNT,
  TILE_DEFS,
  BONUS_DEFS,
  ALL_TILE_DEFS,
  createDeck,
  shuffle,
  sortTiles,
  countByIndex,
  isNumberedSuit,
  suitOfIndex,
  isBonusTile,
  isHonorTile,
  isFuzhouBonusTile,
};
