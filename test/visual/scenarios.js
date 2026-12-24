'use strict';

const { createDeck } = require('../../game/tiles');
const { createEngine } = require('../../game/engine');

const FIXED_NOW_MS = 1_700_000_000_000;

function createManualRuntime(startMs = FIXED_NOW_MS) {
  let currentMs = startMs;
  let nextId = 1;
  const tasks = new Map();
  return {
    now: () => currentMs,
    setTimeout(fn, ms) {
      const id = nextId++;
      tasks.set(id, { id, fn, fireAt: currentMs + Math.max(0, ms) });
      return id;
    },
    clearTimeout(id) {
      tasks.delete(id);
    },
    advanceBy(ms) {
      const target = currentMs + ms;
      while (true) {
        let earliest = null;
        for (const task of tasks.values()) {
          if (task.fireAt <= target) {
            if (!earliest || task.fireAt < earliest.fireAt || (task.fireAt === earliest.fireAt && task.id < earliest.id)) {
              earliest = task;
            }
          }
        }
        if (!earliest) break;
        tasks.delete(earliest.id);
        currentMs = earliest.fireAt;
        earliest.fn();
      }
      currentMs = target;
    },
  };
}

function buildRiggedDeck({ includeBonus = false, hands, dealerDraw, wallHeadIndices = [], wallTailIndices = [] }) {
  const full = createDeck({ includeBonus });
  const kindCount = includeBonus ? 42 : 34;
  const buckets = Array.from({ length: kindCount }, () => []);
  for (const tile of full) {
    buckets[tile.index].push(tile);
  }
  const take = (index) => {
    const tile = buckets[index].shift();
    if (!tile) {
      throw new Error(`Ran out of tiles for index ${index} (includeBonus=${includeBonus})`);
    }
    return tile;
  };

  const prefix = [];
  const handSize = hands[0].length;
  for (let round = 0; round < handSize; round += 1) {
    for (let seat = 0; seat < 4; seat += 1) {
      prefix.push(take(hands[seat][round]));
    }
  }
  prefix.push(take(dealerDraw));

  const head = wallHeadIndices.map(take);
  const tail = wallTailIndices.map(take);

  const rest = [];
  for (let idx = 0; idx < kindCount; idx += 1) {
    rest.push(...buckets[idx]);
  }

  return [...prefix, ...head, ...rest, ...tail];
}

function buildRiggedFuzhouDeck({ hands, bonusReplacements = [], tailBonus = [], jinIndex = 0, dealerExtraIndex = 1 }) {
  const full = createDeck({ includeBonus: true });
  const used = new Set();
  const pick = (idx) => {
    const tile = full.find((t) => t.index === idx && !used.has(t.id));
    if (!tile) throw new Error(`No unused Fuzhou tile for index ${idx}`);
    used.add(tile.id);
    return tile;
  };

  const head = [];
  for (let r = 0; r < 16; r += 1) {
    for (let s = 0; s < 4; s += 1) {
      head.push(pick(hands[s][r]));
    }
  }
  head.push(pick(dealerExtraIndex));

  const jinTile = pick(jinIndex);
  const tailPopOrder = [...bonusReplacements.map(pick), ...tailBonus.map(pick), jinTile];
  const tail = tailPopOrder.slice().reverse();
  const rest = full.filter((t) => !used.has(t.id));
  return [...head, ...rest, ...tail];
}

function setupRoom({ variant = 'barebones', minFan = 3, maxFan = 10, deckFactory }) {
  const rt = createManualRuntime();
  const engine = createEngine({
    now: rt.now,
    setTimeout: rt.setTimeout,
    clearTimeout: rt.clearTimeout,
    randInt: (min) => min,
    deckFactory,
  });

  const names = ['Alice', 'Bob', 'Carol', 'Dave'];
  const r0 = engine.createRoom({ socketId: 's0', displayName: names[0] });
  if (!r0.ok) throw new Error(r0.message);
  const code = r0.roomCode;
  for (let i = 1; i < 4; i += 1) {
    const res = engine.joinRoom({ socketId: `s${i}`, roomCode: code, displayName: names[i] });
    if (!res.ok) throw new Error(res.message);
  }
  if (variant !== 'barebones') {
    const cfg = { socketId: 's0', variant };
    if (variant === 'hk-old-style') {
      cfg.minFan = minFan;
      cfg.maxFan = maxFan;
    }
    const res = engine.setRoomConfig(cfg);
    if (!res.ok) throw new Error(res.message);
  }
  return { engine, rt, room: r0.room };
}

function clearNonMatchingHands(room, keepSeats = []) {
  const keep = new Set(keepSeats);
  const pool = createDeck({ includeBonus: false }).filter((t) => t.index >= 27 && t.index <= 30);
  for (let i = 0; i < 4; i += 1) {
    if (keep.has(i)) continue;
    room.seats[i].hand = pool.slice(i * 3, i * 3 + 13);
  }
}

// High-fan winning hands reused from engine tests
const ALL_HONORS_13 = [27, 27, 27, 28, 28, 28, 29, 29, 29, 30, 30, 30, 31];
const SAFE_HAND_A = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12];
const SAFE_HAND_B = [13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24, 25];
const SAFE_HAND_C = [0, 1, 2, 3, 4, 5, 6, 7, 8, 12, 13, 14, 15];

function makeRoundEndFromSelfDraw(variant, seatToView) {
  const includeBonus = variant === 'hk-old-style';
  const deck = buildRiggedDeck({
    includeBonus,
    hands: [ALL_HONORS_13, SAFE_HAND_A, SAFE_HAND_B, SAFE_HAND_C],
    dealerDraw: 31,
  });
  const { engine, room } = setupRoom({ variant, deckFactory: () => deck });
  engine.startGame({ socketId: 's0' });
  const prevState = engine.buildSnapshotForSeat(room, seatToView);
  const res = engine.action({ socketId: 's0', actionSeq: room.actionSeq, type: 'win' });
  if (!res.ok) throw new Error(`Self-draw win failed (${variant}): ${res.message}`);
  const state = engine.buildSnapshotForSeat(room, seatToView);
  return { prevState, state };
}

function makeRoundEndFromDiscard(variant, seatToView) {
  const includeBonus = variant === 'hk-old-style';
  const dealerHand = [31, 0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11];
  const deck = buildRiggedDeck({
    includeBonus,
    hands: [dealerHand, ALL_HONORS_13, SAFE_HAND_B, SAFE_HAND_C],
    dealerDraw: 25,
  });
  const { engine, room } = setupRoom({ variant, deckFactory: () => deck });
  engine.startGame({ socketId: 's0' });
  const discardTile = room.seats[0].hand.find((t) => t.index === 31);
  engine.discard({ socketId: 's0', actionSeq: room.actionSeq, tileId: discardTile.id });
  const prevState = engine.buildSnapshotForSeat(room, seatToView);
  const res = engine.action({ socketId: 's1', actionSeq: room.actionSeq, type: 'win' });
  if (!res.ok) throw new Error(`Discard win failed (${variant}): ${res.message}`);
  const state = engine.buildSnapshotForSeat(room, seatToView);
  return { prevState, state };
}

function makeExhaustiveDraw(variant) {
  const includeBonus = variant === 'hk-old-style';
  const deck = buildRiggedDeck({
    includeBonus,
    hands: [SAFE_HAND_A, SAFE_HAND_B, SAFE_HAND_C, [27, 27, 28, 28, 29, 29, 30, 30, 31, 32, 33, 6, 7]],
    dealerDraw: 26,
  });
  const { engine, room } = setupRoom({ variant, deckFactory: () => deck });
  engine.startGame({ socketId: 's0' });
  clearNonMatchingHands(room, [0]);
  room.wall = [];
  const prevState = engine.buildSnapshotForSeat(room, 0);
  const tileToDiscard = room.seats[0].hand[0];
  const res = engine.discard({ socketId: 's0', actionSeq: room.actionSeq, tileId: tileToDiscard.id });
  if (!res.ok) throw new Error(`Exhaustive draw failed (${variant}): ${res.message}`);
  if (room.phase !== 'ROUND_END' || room.roundResult.type !== 'draw') {
    throw new Error(`Expected draw phase for ${variant}, got ${room.phase}/${room.roundResult && room.roundResult.type}`);
  }
  const state = engine.buildSnapshotForSeat(room, 0);
  return { prevState, state };
}

function makeHkMatchComplete() {
  const deck = buildRiggedDeck({
    includeBonus: true,
    hands: [
      [31, 0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11],
      ALL_HONORS_13,
      SAFE_HAND_B,
      SAFE_HAND_C,
    ],
    dealerDraw: 25,
  });
  const { engine, room } = setupRoom({ variant: 'hk-old-style', deckFactory: () => deck });
  engine.startGame({ socketId: 's0' });
  // Place room at South-4 with realistic prior scores and seat 3 as dealer so non-dealer win ends match
  room.roundWind = 1;
  room.roundNumber = 4;
  room.dealerSeat = 3;
  room.seats[0].score = 1850;
  room.seats[1].score = 2120;
  room.seats[2].score = 1015;
  room.seats[3].score = 1015;
  const tileToDiscard = room.seats[0].hand.find((t) => t.index === 31);
  engine.discard({ socketId: 's0', actionSeq: room.actionSeq, tileId: tileToDiscard.id });
  const prevState = engine.buildSnapshotForSeat(room, 1);
  const res = engine.action({ socketId: 's1', actionSeq: room.actionSeq, type: 'win' });
  if (!res.ok) throw new Error(`HK matchComplete failed: ${res.message}`);
  const state = engine.buildSnapshotForSeat(room, 1);
  return { prevState, state };
}

function makeFuzhouSelfDraw(seatToView) {
  // 16-tile hand with 16th draw completing 5 melds + pair (jinIndex = 0 acts as wildcard).
  const winHand16 = [1, 2, 3, 4, 5, 6, 9, 10, 11, 12, 13, 14, 18, 19, 20, 27];
  const fillerA = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15];
  const fillerB = [16, 17, 18, 19, 20, 21, 22, 23, 24, 25, 26, 28, 28, 29, 29, 30];
  const fillerC = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15];
  const deck = buildRiggedFuzhouDeck({
    hands: [winHand16, fillerA, fillerB, fillerC],
    jinIndex: 8, // 9m is Jin so we keep plenty of other suited tiles
    dealerExtraIndex: 27, // pairs with 27 (East)
  });
  const { engine, room } = setupRoom({ variant: 'fuzhou', deckFactory: () => deck });
  engine.startGame({ socketId: 's0' });
  const prevState = engine.buildSnapshotForSeat(room, seatToView);
  const snap0 = engine.buildSnapshotForSeat(room, 0);
  if (!snap0.availableActions.canWin) {
    throw new Error(`Fuzhou self-draw hand was not winning: ${JSON.stringify(snap0.availableActions)}`);
  }
  const res = engine.action({ socketId: 's0', actionSeq: room.actionSeq, type: 'win' });
  if (!res.ok) throw new Error(`Fuzhou self-draw failed: ${res.message}`);
  const state = engine.buildSnapshotForSeat(room, seatToView);
  return { prevState, state };
}

function makeFuzhouDraw() {
  const fillerA = [1, 2, 3, 4, 5, 6, 7, 9, 10, 11, 12, 13, 14, 15, 16, 17];
  const fillerB = [18, 19, 20, 21, 22, 23, 24, 25, 26, 27, 27, 28, 28, 29, 29, 30];
  const fillerC = [1, 2, 3, 4, 5, 6, 7, 9, 10, 11, 12, 13, 14, 15, 16, 17];
  const fillerD = [18, 19, 20, 21, 22, 23, 24, 25, 26, 27, 27, 28, 28, 29, 29, 30];
  const deck = buildRiggedFuzhouDeck({
    hands: [fillerA, fillerB, fillerC, fillerD],
    jinIndex: 0,
    dealerExtraIndex: 31,
  });
  const { engine, room } = setupRoom({ variant: 'fuzhou', deckFactory: () => deck });
  engine.startGame({ socketId: 's0' });
  // Exhaust playable wall down to reserved tail count
  const reserved = engine.buildSnapshotForSeat(room, 0).fuzhou.reservedWallCount;
  room.wall = room.wall.slice(0, reserved);
  clearNonMatchingHands(room, [0]);
  const prevState = engine.buildSnapshotForSeat(room, 0);
  const tileToDiscard = room.seats[0].hand.find((t) => t.index !== 0);
  const res = engine.discard({ socketId: 's0', actionSeq: room.actionSeq, tileId: tileToDiscard.id });
  if (!res.ok) throw new Error(`Fuzhou draw failed: ${res.message}`);
  if (room.phase !== 'ROUND_END' || room.roundResult.type !== 'draw') {
    throw new Error(`Expected Fuzhou draw, got ${room.phase}/${room.roundResult && room.roundResult.type}`);
  }
  const state = engine.buildSnapshotForSeat(room, 0);
  return { prevState, state };
}

function makeLobby(variant = 'hk-old-style') {
  const { engine, room } = setupRoom({
    variant,
    deckFactory: () => createDeck({ includeBonus: variant !== 'barebones' }),
  });
  return { prevState: null, state: engine.buildSnapshotForSeat(room, 0) };
}

function makeGameStart(variant = 'hk-old-style') {
  const deck = variant === 'fuzhou'
    ? buildRiggedFuzhouDeck({
      hands: [
        [1, 2, 3, 4, 5, 6, 9, 10, 11, 12, 13, 14, 18, 19, 20, 27],
        [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15],
        [16, 17, 18, 19, 20, 21, 22, 23, 24, 25, 26, 28, 28, 29, 29, 30],
        [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15],
      ],
      jinIndex: 8,
      dealerExtraIndex: 27,
    })
    : buildRiggedDeck({
      includeBonus: variant === 'hk-old-style',
      hands: [SAFE_HAND_A, SAFE_HAND_B, SAFE_HAND_C, ALL_HONORS_13],
      dealerDraw: 26,
    });
  const { engine, room } = setupRoom({ variant, deckFactory: () => deck });
  const prevState = engine.buildSnapshotForSeat(room, 0);
  engine.startGame({ socketId: 's0' });
  const state = engine.buildSnapshotForSeat(room, 0);
  return { prevState, state };
}

function makeClaimWindow() {
  const deck = buildRiggedDeck({
    includeBonus: true,
    hands: [
      [31, 0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11],
      ALL_HONORS_13,
      SAFE_HAND_B,
      SAFE_HAND_C,
    ],
    dealerDraw: 25,
  });
  const { engine, room } = setupRoom({ variant: 'hk-old-style', deckFactory: () => deck });
  engine.startGame({ socketId: 's0' });
  const discardTile = room.seats[0].hand.find((t) => t.index === 31);
  engine.discard({ socketId: 's0', actionSeq: room.actionSeq, tileId: discardTile.id });
  // Ensure seat 1 snapshot displays live claim window with 12s remaining
  const state = engine.buildSnapshotForSeat(room, 1);
  state.claimDeadlineMs = state.serverNowMs + 12000;
  return { prevState: null, state };
}

function makeFlowerDraw() {
  const deck = buildRiggedDeck({
    includeBonus: true,
    hands: [SAFE_HAND_A, SAFE_HAND_B, SAFE_HAND_C, [27, 27, 28, 28, 29, 29, 30, 30, 31, 32, 33, 6, 7]],
    dealerDraw: 26,
  });
  const { engine, room } = setupRoom({ variant: 'hk-old-style', deckFactory: () => deck });
  engine.startGame({ socketId: 's0' });
  const prevState = engine.buildSnapshotForSeat(room, 0);
  const bonusDeck = createDeck({ includeBonus: true });
  const f1 = bonusDeck.find((t) => t.index === 34);
  const s1 = bonusDeck.find((t) => t.index === 38);
  const state = engine.buildSnapshotForSeat(room, 0);
  state.seats[0].flowers = [f1, s1];
  state.actionSeq += 1;
  return { prevState, state };
}

function makeCalloutPong() {
  const deck = buildRiggedDeck({
    includeBonus: true,
    hands: [
      [27, 0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11],
      [27, 27, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22],
      SAFE_HAND_B,
      SAFE_HAND_C,
    ],
    dealerDraw: 26,
  });
  const { engine, room } = setupRoom({ variant: 'hk-old-style', deckFactory: () => deck });
  engine.startGame({ socketId: 's0' });
  const tile = room.seats[0].hand.find((t) => t.index === 27);
  engine.discard({ socketId: 's0', actionSeq: room.actionSeq, tileId: tile.id });
  const prevState = engine.buildSnapshotForSeat(room, 1);
  const res = engine.action({ socketId: 's1', actionSeq: room.actionSeq, type: 'pong' });
  if (!res.ok) throw new Error(`Callout pong failed: ${res.message}`);
  const state = engine.buildSnapshotForSeat(room, 1);
  return { prevState, state };
}

/**
 * Catalog of deterministic visual scenarios.
 * `kind`:
 *   - 'lobby'       -> #lobby-view visible
 *   - 'table'       -> #table-view visible (settled)
 *   - 'game-start'  -> #game-start-overlay animated (gs-*)
 *   - 'flower-draw' -> #flower-draw-overlay animated (fd-*)
 *   - 'callout'     -> .callout-badge animated (callout-pop)
 *   - 'round-end'   -> supports view=overlay (#win-overlay) and view=modal (#round-end-modal)
 */
const SCENARIOS = [
  { id: 'lobby-hk', label: 'Lobby (HK)', kind: 'lobby', build: () => makeLobby('hk-old-style') },
  {
    id: 'game-start-hk',
    label: 'Game Start (HK)',
    kind: 'game-start',
    settledTimeMs: 700,
    keyframeTimes: [0, 200, 500, 950, 1400],
    build: () => makeGameStart('hk-old-style'),
  },
  {
    id: 'game-start-fuzhou',
    label: 'Game Start (Fuzhou)',
    kind: 'game-start',
    settledTimeMs: 700,
    keyframeTimes: [0, 200, 500, 950, 1400],
    build: () => makeGameStart('fuzhou'),
  },
  { id: 'claim-window-hk', label: 'Claim Window (HK)', kind: 'table', build: () => makeClaimWindow() },
  {
    id: 'flower-draw-hk',
    label: 'Flower Draw ×2 (HK)',
    kind: 'flower-draw',
    settledTimeMs: 900,
    keyframeTimes: [0, 220, 550, 1100, 1800],
    build: () => makeFlowerDraw(),
  },
  {
    id: 'callout-pong',
    label: 'Callout PONG',
    kind: 'callout',
    settledTimeMs: 400,
    keyframeTimes: [0, 120, 300, 650, 1000],
    build: () => makeCalloutPong(),
  },

  // Barebones round-end
  { id: 'barebones-self-draw-win', label: 'Barebones · Self-Draw Win', kind: 'round-end', expectedTheme: 'gold', keyframeTimes: [0, 180, 450, 900, 1600], build: () => makeRoundEndFromSelfDraw('barebones', 0) },
  { id: 'barebones-self-draw-loss', label: 'Barebones · Self-Draw Loss', kind: 'round-end', expectedTheme: 'loser', keyframeTimes: [0, 180, 450, 900, 1600], build: () => makeRoundEndFromSelfDraw('barebones', 1) },
  { id: 'barebones-discard-win', label: 'Barebones · Discard Win', kind: 'round-end', expectedTheme: 'gold', keyframeTimes: [0, 180, 450, 900, 1600], build: () => makeRoundEndFromDiscard('barebones', 1) },
  { id: 'barebones-discard-loss', label: 'Barebones · Discard Loss', kind: 'round-end', expectedTheme: 'loser', keyframeTimes: [0, 180, 450, 900, 1600], build: () => makeRoundEndFromDiscard('barebones', 0) },
  { id: 'barebones-other-win', label: 'Barebones · Other Won', kind: 'round-end', expectedTheme: 'other', keyframeTimes: [0, 180, 450, 900, 1600], build: () => makeRoundEndFromDiscard('barebones', 2) },
  { id: 'barebones-draw', label: 'Barebones · Exhaustive Draw', kind: 'round-end', expectedTheme: 'other', keyframeTimes: [0, 180, 450, 900, 1600], build: () => makeExhaustiveDraw('barebones') },

  // HK Old Style round-end
  { id: 'hk-self-draw-win', label: 'HK · Self-Draw Win (Limit)', kind: 'round-end', expectedTheme: 'gold', keyframeTimes: [0, 180, 450, 900, 1600], build: () => makeRoundEndFromSelfDraw('hk-old-style', 0) },
  { id: 'hk-self-draw-loss', label: 'HK · Self-Draw Loss', kind: 'round-end', expectedTheme: 'loser', keyframeTimes: [0, 180, 450, 900, 1600], build: () => makeRoundEndFromSelfDraw('hk-old-style', 1) },
  { id: 'hk-discard-win', label: 'HK · Discard Win', kind: 'round-end', expectedTheme: 'gold', keyframeTimes: [0, 180, 450, 900, 1600], build: () => makeRoundEndFromDiscard('hk-old-style', 1) },
  { id: 'hk-discard-loss', label: 'HK · Discard Loss', kind: 'round-end', expectedTheme: 'loser', keyframeTimes: [0, 180, 450, 900, 1600], build: () => makeRoundEndFromDiscard('hk-old-style', 0) },
  { id: 'hk-other-win', label: 'HK · Other Won', kind: 'round-end', expectedTheme: 'other', keyframeTimes: [0, 180, 450, 900, 1600], build: () => makeRoundEndFromDiscard('hk-old-style', 2) },
  { id: 'hk-draw', label: 'HK · Exhaustive Draw', kind: 'round-end', expectedTheme: 'other', keyframeTimes: [0, 180, 450, 900, 1600], build: () => makeExhaustiveDraw('hk-old-style') },
  { id: 'hk-match-complete', label: 'HK · Match Complete', kind: 'round-end', expectedTheme: 'gold', keyframeTimes: [0, 180, 450, 900, 1600], build: () => makeHkMatchComplete() },

  // Fuzhou round-end
  { id: 'fuzhou-self-draw-win', label: 'Fuzhou · Self-Draw Win', kind: 'round-end', expectedTheme: 'gold', keyframeTimes: [0, 180, 450, 900, 1600], build: () => makeFuzhouSelfDraw(0) },
  { id: 'fuzhou-self-draw-loss', label: 'Fuzhou · Self-Draw Loss', kind: 'round-end', expectedTheme: 'loser', keyframeTimes: [0, 180, 450, 900, 1600], build: () => makeFuzhouSelfDraw(1) },
  { id: 'fuzhou-draw', label: 'Fuzhou · Exhaustive Draw', kind: 'round-end', expectedTheme: 'other', keyframeTimes: [0, 180, 450, 900, 1600], build: () => makeFuzhouDraw() },
];

function getScenarioMeta(id) {
  return SCENARIOS.find((s) => s.id === id) || null;
}

function listScenarioMeta() {
  return SCENARIOS.map(({ id, label, kind, expectedTheme, settledTimeMs, keyframeTimes }) => ({
    id,
    label,
    kind,
    expectedTheme: expectedTheme || null,
    settledTimeMs: typeof settledTimeMs === 'number' ? settledTimeMs : (kind === 'round-end' ? 900 : null),
    keyframeTimes: keyframeTimes || [],
  }));
}

function buildScenario(id) {
  const entry = getScenarioMeta(id);
  if (!entry) {
    throw new Error(`Unknown visual scenario: ${id}`);
  }
  const { prevState, state } = entry.build();
  return {
    id: entry.id,
    label: entry.label,
    kind: entry.kind,
    expectedTheme: entry.expectedTheme || null,
    keyframeTimes: entry.keyframeTimes || [],
    prevState,
    state,
  };
}

module.exports = {
  SCENARIOS,
  listScenarioMeta,
  getScenarioMeta,
  buildScenario,
  buildRiggedDeck,
  buildRiggedFuzhouDeck,
};
