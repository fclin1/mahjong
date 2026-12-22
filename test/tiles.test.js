'use strict';

const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const {
  TOTAL_TILES,
  KIND_COUNT,
  TILE_DEFS,
  createDeck,
  shuffle,
  sortTiles,
  countByIndex,
  isNumberedSuit,
  suitOfIndex,
} = require('../game/tiles');

describe('game/tiles', () => {
  it('exposes correct constants and 34 tile definitions', () => {
    assert.equal(TOTAL_TILES, 136);
    assert.equal(KIND_COUNT, 34);
    assert.equal(TILE_DEFS.length, 34);

    assert.deepEqual(TILE_DEFS[0], { index: 0, suit: 'wan', value: 1, code: 'm1', label: '1W' });
    assert.deepEqual(TILE_DEFS[8], { index: 8, suit: 'wan', value: 9, code: 'm9', label: '9W' });
    assert.deepEqual(TILE_DEFS[9], { index: 9, suit: 'tong', value: 1, code: 'p1', label: '1P' });
    assert.deepEqual(TILE_DEFS[17], { index: 17, suit: 'tong', value: 9, code: 'p9', label: '9P' });
    assert.deepEqual(TILE_DEFS[18], { index: 18, suit: 'suo', value: 1, code: 's1', label: '1S' });
    assert.deepEqual(TILE_DEFS[26], { index: 26, suit: 'suo', value: 9, code: 's9', label: '9S' });
    assert.deepEqual(TILE_DEFS[27], { index: 27, suit: 'wind', value: 1, code: 'E', label: 'E' });
    assert.deepEqual(TILE_DEFS[28], { index: 28, suit: 'wind', value: 2, code: 'S', label: 'S' });
    assert.deepEqual(TILE_DEFS[29], { index: 29, suit: 'wind', value: 3, code: 'W', label: 'W' });
    assert.deepEqual(TILE_DEFS[30], { index: 30, suit: 'wind', value: 4, code: 'N', label: 'N' });
    assert.deepEqual(TILE_DEFS[31], { index: 31, suit: 'dragon', value: 1, code: 'RD', label: 'C' });
    assert.deepEqual(TILE_DEFS[32], { index: 32, suit: 'dragon', value: 2, code: 'GD', label: 'F' });
    assert.deepEqual(TILE_DEFS[33], { index: 33, suit: 'dragon', value: 3, code: 'WD', label: 'B' });

    assert.equal(Object.isFrozen(TILE_DEFS), true);
    assert.equal(Object.isFrozen(TILE_DEFS[0]), true);
  });

  it('suitOfIndex and isNumberedSuit classify indices accurately', () => {
    for (let i = 0; i <= 8; i++) {
      assert.equal(suitOfIndex(i), 'wan');
      assert.equal(isNumberedSuit(i), true);
    }
    for (let i = 9; i <= 17; i++) {
      assert.equal(suitOfIndex(i), 'tong');
      assert.equal(isNumberedSuit(i), true);
    }
    for (let i = 18; i <= 26; i++) {
      assert.equal(suitOfIndex(i), 'suo');
      assert.equal(isNumberedSuit(i), true);
    }
    for (let i = 27; i <= 30; i++) {
      assert.equal(suitOfIndex(i), 'wind');
      assert.equal(isNumberedSuit(i), false);
    }
    for (let i = 31; i <= 33; i++) {
      assert.equal(suitOfIndex(i), 'dragon');
      assert.equal(isNumberedSuit(i), false);
    }
    assert.equal(isNumberedSuit(-1), false);
    assert.equal(isNumberedSuit(34), false);
    assert.equal(isNumberedSuit(1.5), false);
    assert.throws(() => suitOfIndex(-1), RangeError);
    assert.throws(() => suitOfIndex(34), RangeError);
    assert.throws(() => suitOfIndex(2.5), RangeError);
  });

  it('createDeck creates 136 unique tiles with 4 copies per index 0..33', () => {
    const deck = createDeck();
    assert.equal(deck.length, 136);

    const ids = new Set();
    const counts = new Array(34).fill(0);

    for (const tile of deck) {
      assert.equal(ids.has(tile.id), false);
      ids.add(tile.id);
      assert.equal(tile.index, Math.floor(tile.id / 4));
      assert.equal(tile.suit, TILE_DEFS[tile.index].suit);
      assert.equal(tile.value, TILE_DEFS[tile.index].value);
      assert.equal(tile.code, TILE_DEFS[tile.index].code);
      assert.equal(tile.label, TILE_DEFS[tile.index].label);
      counts[tile.index] += 1;
    }

    assert.equal(ids.size, 136);
    assert.deepEqual(counts, new Array(34).fill(4));
  });

  it('shuffle preserves multiset without mutating input and supports injected randInt', () => {
    const deck = createDeck();
    const snapshot = deck.map((t) => t.id);

    const shuffled = shuffle(deck);
    assert.notEqual(shuffled, deck);
    assert.deepEqual(deck.map((t) => t.id), snapshot);
    assert.equal(shuffled.length, 136);
    assert.deepEqual(
      shuffled.map((t) => t.id).sort((a, b) => a - b),
      snapshot,
    );

    // Deterministic Fisher-Yates using injected randInt returning min (0) always
    const small = [0, 1, 2, 3];
    const det = shuffle(small, (min) => min);
    assert.deepEqual(small, [0, 1, 2, 3]);
    assert.deepEqual(det, [1, 2, 3, 0]);
  });

  it('sortTiles sorts deterministically by index then id without mutating input', () => {
    const deck = createDeck();
    const hand = [deck[36], deck[1], deck[0], deck[135], deck[37], deck[2]];
    const originalIds = hand.map((t) => t.id);

    const sorted = sortTiles(hand);
    assert.notEqual(sorted, hand);
    assert.deepEqual(hand.map((t) => t.id), originalIds);
    assert.deepEqual(sorted.map((t) => t.id), [0, 1, 2, 36, 37, 135]);
  });

  it('countByIndex returns a 34-element count array', () => {
    const deck = createDeck();
    const counts = countByIndex([deck[0], deck[1], deck[4], deck[135]]);
    assert.equal(counts.length, 34);
    assert.equal(counts[0], 2);
    assert.equal(counts[1], 1);
    assert.equal(counts[33], 1);
    assert.equal(counts.reduce((sum, n) => sum + n, 0), 4);
  });
});
