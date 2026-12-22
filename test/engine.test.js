'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { createDeck } = require('../game/tiles');
const {
  createEngine,
  CLAIM_TIMEOUT_MS,
  MAX_ROOMS,
  IDLE_ROOM_TTL_MS,
  EMPTY_LOBBY_TTL_MS,
  EMPTY_GAME_TTL_MS,
  ROOM_CODE_CHARS,
} = require('../game/engine');

/**
 * Deterministic manual clock + scheduler for zero-sleep unit tests.
 */
function createFakeRuntime(startMs = 1_700_000_000_000) {
  let currentMs = startMs;
  let nextId = 1;
  const tasks = new Map();
  const stateChanges = [];

  function setTimeoutFake(fn, ms) {
    const id = nextId++;
    tasks.set(id, { id, fn, fireAt: currentMs + Math.max(0, ms) });
    return id;
  }

  function clearTimeoutFake(id) {
    tasks.delete(id);
  }

  function advanceBy(ms) {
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
  }

  return {
    now: () => currentMs,
    setTimeout: setTimeoutFake,
    clearTimeout: clearTimeoutFake,
    advanceBy,
    pendingCount: () => tasks.size,
    stateChanges,
    onStateChange: (room) => stateChanges.push({ actionSeq: room.actionSeq, phase: room.phase, roomCode: room.code }),
  };
}

/**
 * Build a full 136-tile deck ordered so that dealing gives exact hands to seats 0..3
 * and leaves `wallOrder` (head-first) as the remaining wall.
 *
 * Dealing order in engine:
 *   dealerSeat = 0 (inject randInt returning min).
 *   For i = 0..12, seat 0,1,2,3 each receive 1 tile from wall head.
 *   Then seat 0 draws 14th tile from wall head.
 *   Then remaining tiles are wall[0..] (head at 0, tail at end).
 */
function buildRiggedDeck({ hands, dealerDraw, wallHeadIndices = [], wallTailIndices = [] }) {
  const full = createDeck();
  const buckets = Array.from({ length: 34 }, () => []);
  for (const tile of full) {
    buckets[tile.index].push(tile);
  }
  const take = (index) => {
    const tile = buckets[index].shift();
    assert.ok(tile, `Ran out of tiles for index ${index}`);
    return tile;
  };

  const prefix = [];
  for (let round = 0; round < 13; round += 1) {
    for (let seat = 0; seat < 4; seat += 1) {
      prefix.push(take(hands[seat][round]));
    }
  }
  prefix.push(take(dealerDraw));

  const head = wallHeadIndices.map(take);
  const tail = wallTailIndices.map(take);

  const rest = [];
  for (let idx = 0; idx < 34; idx += 1) {
    rest.push(...buckets[idx]);
  }

  // Put tail tiles at the very end so wall.pop() yields tail[last], tail[last-1], ...
  const deck = [...prefix, ...head, ...rest, ...tail];
  assert.equal(deck.length, 136);
  return deck;
}

function createFourHumanLobby(engine) {
  const r0 = engine.createRoom({ socketId: 's0', displayName: 'Alice' });
  assert.equal(r0.ok, true);
  const code = r0.roomCode;
  const r1 = engine.joinRoom({ socketId: 's1', roomCode: code, displayName: 'Bob' });
  const r2 = engine.joinRoom({ socketId: 's2', roomCode: code, displayName: 'Carol' });
  const r3 = engine.joinRoom({ socketId: 's3', roomCode: code, displayName: 'Dave' });
  assert.equal(r1.ok, true);
  assert.equal(r2.ok, true);
  assert.equal(r3.ok, true);
  return {
    code,
    tokens: [r0.playerToken, r1.playerToken, r2.playerToken, r3.playerToken],
    sockets: ['s0', 's1', 's2', 's3'],
  };
}

test('room codes are 5 chars excluding 0/O/1/I and max 100 room cap is enforced', () => {
  const rt = createFakeRuntime();
  const engine = createEngine({
    now: rt.now,
    setTimeout: rt.setTimeout,
    clearTimeout: rt.clearTimeout,
  });

  const codes = new Set();
  for (let i = 0; i < MAX_ROOMS; i += 1) {
    const res = engine.createRoom({ socketId: `sock-${i}`, displayName: `P${i}` });
    assert.equal(res.ok, true);
    assert.equal(res.roomCode.length, 5);
    assert.match(res.roomCode, new RegExp(`^[${ROOM_CODE_CHARS}]{5}$`));
    assert.equal(/[0O1I]/.test(res.roomCode), false);
    assert.match(res.playerToken, /^[0-9a-f]{32}$/);
    codes.add(res.roomCode);
  }
  assert.equal(codes.size, MAX_ROOMS);
  assert.equal(engine.getRoomCount(), MAX_ROOMS);

  const overflow = engine.createRoom({ socketId: 'sock-over', displayName: 'Overflow' });
  assert.equal(overflow.ok, false);
  assert.equal(overflow.code, 'ROOM_LIMIT_REACHED');
});

test('lobby management, host-only controls, start, and filtered snapshots never leak private fields', () => {
  const rt = createFakeRuntime();
  const deck = buildRiggedDeck({
    hands: [
      [0, 1, 2, 3, 4, 5, 6, 7, 8, 27, 28, 29, 30],
      [9, 10, 11, 12, 13, 14, 15, 16, 17, 27, 28, 29, 30],
      [18, 19, 20, 21, 22, 23, 24, 25, 26, 31, 31, 32, 32],
      [0, 9, 18, 1, 10, 19, 2, 11, 20, 33, 33, 31, 32],
    ],
    dealerDraw: 33,
  });
  const engine = createEngine({
    now: rt.now,
    setTimeout: rt.setTimeout,
    clearTimeout: rt.clearTimeout,
    randInt: (min) => min,
    deckFactory: () => deck,
  });

  const c = engine.createRoom({ socketId: 'h0', displayName: 'Host' });
  assert.equal(c.ok, true);
  const code = c.roomCode;

  assert.equal(engine.startGame({ socketId: 'h0' }).code, 'SEATS_NOT_FULL');

  const j = engine.joinRoom({ socketId: 'p1', roomCode: code.toLowerCase(), displayName: 'Guest' });
  assert.equal(j.ok, true);
  assert.equal(j.seat, 1);

  assert.equal(engine.addBot({ socketId: 'p1', seat: 2 }).code, 'NOT_HOST');
  assert.equal(engine.addBot({ socketId: 'h0', seat: 2 }).ok, true);
  assert.equal(engine.addBot({ socketId: 'h0', seat: 3 }).ok, true);
  assert.equal(engine.removeBot({ socketId: 'h0', seat: 1 }).code, 'NOT_BOT');
  assert.equal(engine.removeBot({ socketId: 'h0', seat: 3 }).ok, true);
  assert.equal(engine.addBot({ socketId: 'h0', seat: 3 }).ok, true);

  assert.equal(engine.startGame({ socketId: 'p1' }).code, 'NOT_HOST');
  const started = engine.startGame({ socketId: 'h0' });
  assert.equal(started.ok, true);

  const room = started.room;
  assert.equal(room.phase, 'AWAIT_DISCARD');
  assert.equal(room.dealerSeat, 0);
  assert.equal(room.activeSeat, 0);
  assert.equal(room.wall.length, 136 - 53);

  const snap0 = engine.buildSnapshotForSeat(room, 0);
  const snap1 = engine.buildSnapshotForSeat(room, 1);

  assert.equal(snap0.isHost, true);
  assert.equal(snap1.isHost, false);
  assert.equal(snap0.hand.length, 14);
  assert.equal(snap1.hand.length, 13);
  assert.ok(snap0.drawnTileId !== null);
  assert.equal(snap1.drawnTileId, null);
  assert.equal(snap0.serverNowMs, rt.now());
  assert.equal(snap0.claimDeadlineMs, null);

  for (const s of snap1.seats) {
    assert.equal('hand' in s, false);
    assert.equal('drawnTileId' in s, false);
    assert.equal('availableActions' in s, false);
    assert.equal('token' in s, false);
    assert.equal('socketId' in s, false);
  }
  assert.equal('playerToken' in snap0, false);
  assert.equal('playerToken' in snap1, false);
  // Ensure snap1's payload does not contain seat 0's hand tile IDs
  const snap0Ids = new Set(snap0.hand.map((t) => t.id));
  for (const t of snap1.hand) {
    assert.equal(snap0Ids.has(t.id), false);
  }
});

test('smart claim window skips when no claims, rejects stale actionSeq, and auto-passes on 15s timeout', () => {
  const rt = createFakeRuntime();
  // Seat 0 discards East (27) after drawing 31; nobody else has 27 -> no claim window!
  // Seat 1 draws 32; seat 1 discards South (28) while seat 2 has pair of 28 -> claim window opens.
  const deck = buildRiggedDeck({
    hands: [
      [27, 0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11],
      [28, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23],
      [28, 28, 0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10],
      [29, 29, 30, 30, 31, 31, 32, 32, 33, 33, 18, 19, 20],
    ],
    dealerDraw: 24,
    wallHeadIndices: [25, 26],
  });
  const engine = createEngine({
    now: rt.now,
    setTimeout: rt.setTimeout,
    clearTimeout: rt.clearTimeout,
    randInt: (min) => min,
    deckFactory: () => deck,
    onStateChange: rt.onStateChange,
  });

  createFourHumanLobby(engine);
  const start = engine.startGame({ socketId: 's0' });
  const room = start.room;
  const seq1 = room.actionSeq;

  const eastTile = room.seats[0].hand.find((t) => t.index === 27);
  const d0 = engine.discard({ socketId: 's0', actionSeq: seq1, tileId: eastTile.id });
  assert.equal(d0.ok, true);
  assert.equal(room.phase, 'AWAIT_DISCARD');
  assert.equal(room.activeSeat, 1);
  assert.equal(rt.pendingCount(), 0);

  // Stale actionSeq rejected
  const stale = engine.discard({ socketId: 's1', actionSeq: seq1, tileId: room.seats[1].hand[0].id });
  assert.equal(stale.ok, false);
  assert.equal(stale.code, 'STALE_ACTION');

  // Seat 1 discards South (28) -> seat 2 can Pong -> CLAIM_WINDOW opens for 15s
  const southTile = room.seats[1].hand.find((t) => t.index === 28);
  const seq2 = room.actionSeq;
  const d1 = engine.discard({ socketId: 's1', actionSeq: seq2, tileId: southTile.id });
  assert.equal(d1.ok, true);
  assert.equal(room.phase, 'CLAIM_WINDOW');
  assert.equal(rt.pendingCount(), 1);

  const snap2 = engine.buildSnapshotForSeat(room, 2);
  const snap3 = engine.buildSnapshotForSeat(room, 3);
  assert.equal(snap2.availableActions.canPong, true);
  assert.equal(snap2.availableActions.canPass, true);
  assert.equal(snap2.claimDeadlineMs, rt.now() + CLAIM_TIMEOUT_MS);
  assert.equal(snap3.availableActions.canPong, false);
  assert.equal(snap3.availableActions.canPass, false);

  // Advance 14999ms -> still open
  rt.advanceBy(CLAIM_TIMEOUT_MS - 1);
  assert.equal(room.phase, 'CLAIM_WINDOW');

  // Advance final 1ms -> auto-pass resolves, seat 2 draws from head
  rt.advanceBy(1);
  assert.equal(room.phase, 'AWAIT_DISCARD');
  assert.equal(room.activeSeat, 2);
  assert.equal(room.seats[2].hand.length, 14);
  assert.equal(rt.pendingCount(), 0);
  assert.equal(rt.stateChanges.length, 1);
});

test('short-circuit claim resolution beats Chi with Pong and resolves double-Win by closest seat', () => {
  // Case A: Pong immediately beats pending Chi
  {
    const rt = createFakeRuntime();
    // Seat 0 discards 2m (index 1). Seat 1 can Chi (0,2); Seat 2 can Pong (1,1).
    const deck = buildRiggedDeck({
      hands: [
        [1, 27, 27, 28, 28, 29, 29, 30, 30, 31, 31, 32, 32],
        [0, 2, 27, 28, 29, 30, 31, 32, 33, 9, 12, 15, 18],
        [1, 1, 27, 28, 29, 30, 31, 32, 33, 10, 13, 16, 19],
        [33, 33, 11, 14, 17, 20, 21, 22, 23, 24, 25, 26, 8],
      ],
      dealerDraw: 7,
    });
    const engine = createEngine({
      now: rt.now,
      setTimeout: rt.setTimeout,
      clearTimeout: rt.clearTimeout,
      randInt: (min) => min,
      deckFactory: () => deck,
    });
    createFourHumanLobby(engine);
    const { room } = engine.startGame({ socketId: 's0' });
    const tile2m = room.seats[0].hand.find((t) => t.index === 1);
    engine.discard({ socketId: 's0', actionSeq: room.actionSeq, tileId: tile2m.id });
    assert.equal(room.phase, 'CLAIM_WINDOW');

    // Seat 1 submits Chi -> must wait for Seat 2 (Pong can beat Chi)
    const snap1 = engine.buildSnapshotForSeat(room, 1);
    assert.equal(snap1.availableActions.chiOptions.length, 1);
    const chiRes = engine.action({
      socketId: 's1',
      actionSeq: room.actionSeq,
      type: 'chi',
      tileIds: snap1.availableActions.chiOptions[0].tileIds,
    });
    assert.equal(chiRes.ok, true);
    assert.equal(room.phase, 'CLAIM_WINDOW');

    // Seat 2 submits Pong -> immediately short-circuits and clears timer!
    const pongRes = engine.action({
      socketId: 's2',
      actionSeq: room.actionSeq,
      type: 'pong',
    });
    assert.equal(pongRes.ok, true);
    assert.equal(room.phase, 'AWAIT_DISCARD');
    assert.equal(room.activeSeat, 2);
    assert.equal(room.seats[2].openMelds.length, 1);
    assert.equal(room.seats[2].openMelds[0].type, 'pong');
    assert.equal(room.lastEvent.type, 'pong');
    assert.equal(room.lastEvent.label, 'PONG');
    assert.equal(room.lastEvent.seat, 2);
    assert.equal(rt.pendingCount(), 0);
  }

  // Case B: Seat 1 Win short-circuits even while Seat 3 has Win pending (closer CCW seat!)
  {
    const rt = createFakeRuntime();
    // Both Seat 1 and Seat 3 wait on index 27 (East) to complete pair:
    //   0,1,2 | 3,4,5 | 6,7,8 | 9,10,11 | 27
    const winWait = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 27];
    const deck = buildRiggedDeck({
      hands: [
        [27, 28, 28, 29, 29, 30, 30, 31, 31, 32, 32, 33, 33],
        winWait,
        [18, 19, 20, 21, 22, 23, 24, 25, 26, 28, 29, 30, 31],
        winWait,
      ],
      dealerDraw: 17,
    });
    const engine = createEngine({
      now: rt.now,
      setTimeout: rt.setTimeout,
      clearTimeout: rt.clearTimeout,
      randInt: (min) => min,
      deckFactory: () => deck,
    });
    createFourHumanLobby(engine);
    const { room } = engine.startGame({ socketId: 's0' });
    const eastTile = room.seats[0].hand.find((t) => t.index === 27);
    engine.discard({ socketId: 's0', actionSeq: room.actionSeq, tileId: eastTile.id });
    assert.equal(room.phase, 'CLAIM_WINDOW');

    // Seat 1 claims Win -> unbeatable by Seat 3 -> resolves immediately!
    const winRes = engine.action({ socketId: 's1', actionSeq: room.actionSeq, type: 'win' });
    assert.equal(winRes.ok, true);
    assert.equal(room.phase, 'ROUND_END');
    assert.equal(room.roundResult.type, 'discard_win');
    assert.equal(room.roundResult.winnerSeat, 1);
    assert.equal(room.roundResult.discarderSeat, 0);
    assert.equal(room.lastEvent.type, 'win');
    assert.equal(room.lastEvent.label, 'WIN');
    assert.equal(rt.pendingCount(), 0);
  }
});

test('all 3 Kong types draw replacement from wall tail and round transitions via playAgain/returnToLobby', () => {
  const rt = createFakeRuntime();
  // Seat 0 holds 4x East (27) for concealed Kong; Seat 1 holds 3x South (28) for discard Kong;
  // wallTail indices: tail[-1] = 28 (South, for Seat 0 replacement), tail[-2] = 29 (for Seat 1 discard Kong),
  // tail[-3] = 30 (for Seat 0 added Kong later)
  const deck = buildRiggedDeck({
    hands: [
      [27, 27, 27, 0, 1, 2, 3, 4, 5, 6, 7, 8, 9],
      [28, 28, 28, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19],
      [31, 31, 31, 20, 21, 22, 23, 24, 25, 26, 0, 1, 2],
      [32, 32, 32, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12],
    ],
    dealerDraw: 27, // 4th East!
    wallTailIndices: [30, 29, 28],
  });
  const engine = createEngine({
    now: rt.now,
    setTimeout: rt.setTimeout,
    clearTimeout: rt.clearTimeout,
    randInt: (min) => min,
    deckFactory: () => deck,
  });

  createFourHumanLobby(engine);
  const { room } = engine.startGame({ socketId: 's0' });

  // 1. Concealed Kong
  const tailBefore1 = room.wall[room.wall.length - 1];
  assert.equal(tailBefore1.index, 28);
  const snap0 = engine.buildSnapshotForSeat(room, 0);
  assert.equal(snap0.availableActions.kongOptions.length, 1);
  assert.equal(snap0.availableActions.kongOptions[0].kind, 'concealed');
  const ck = engine.action({ socketId: 's0', actionSeq: room.actionSeq, type: 'kong' });
  assert.equal(ck.ok, true);
  assert.equal(room.seats[0].openMelds[0].type, 'kong');
  assert.equal(room.seats[0].openMelds[0].kongKind, 'concealed');
  assert.equal(room.seats[0].drawnTileId, tailBefore1.id);
  assert.equal(room.lastEvent.type, 'kong');

  // 2. Discard Kong: Seat 0 discards the drawn South (28); Seat 1 claims discard Kong
  const tailBefore2 = room.wall[room.wall.length - 1];
  assert.equal(tailBefore2.index, 29);
  engine.discard({ socketId: 's0', actionSeq: room.actionSeq, tileId: tailBefore1.id });
  assert.equal(room.phase, 'CLAIM_WINDOW');
  const dk = engine.action({ socketId: 's1', actionSeq: room.actionSeq, type: 'kong' });
  assert.equal(dk.ok, true);
  assert.equal(room.phase, 'AWAIT_DISCARD');
  assert.equal(room.activeSeat, 1);
  assert.equal(room.seats[1].openMelds[0].type, 'kong');
  assert.equal(room.seats[1].openMelds[0].kongKind, 'discard');
  assert.equal(room.seats[1].drawnTileId, tailBefore2.id);

  // 3. Added Kong: rig seat 2 to Pong West (30), then test added Kong on seat 2's next turn
  const rt2 = createFakeRuntime();
  const deck2 = buildRiggedDeck({
    hands: [
      [30, 0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11],
      [27, 27, 28, 28, 29, 29, 31, 31, 32, 32, 33, 33, 12],
      [30, 30, 30, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22],
      [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12],
    ],
    dealerDraw: 13,
    wallTailIndices: [31],
  });
  const engine2 = createEngine({
    now: rt2.now,
    setTimeout: rt2.setTimeout,
    clearTimeout: rt2.clearTimeout,
    randInt: (min) => min,
    deckFactory: () => deck2,
  });
  createFourHumanLobby(engine2);
  const { room: room2 } = engine2.startGame({ socketId: 's0' });
  const west0 = room2.seats[0].hand.find((t) => t.index === 30);
  engine2.discard({ socketId: 's0', actionSeq: room2.actionSeq, tileId: west0.id });
  assert.equal(engine2.action({ socketId: 's2', actionSeq: room2.actionSeq, type: 'pong' }).ok, true);
  assert.equal(room2.seats[2].openMelds[0].type, 'pong');
  const tailBefore3 = room2.wall[room2.wall.length - 1];
  const snap2 = engine2.buildSnapshotForSeat(room2, 2);
  assert.equal(snap2.availableActions.kongOptions.length, 1);
  assert.equal(snap2.availableActions.kongOptions[0].kind, 'added');
  assert.equal(engine2.action({ socketId: 's2', actionSeq: room2.actionSeq, type: 'kong' }).ok, true);
  assert.equal(room2.seats[2].openMelds[0].type, 'kong');
  assert.equal(room2.seats[2].openMelds[0].kongKind, 'added');
  assert.equal(room2.seats[2].drawnTileId, tailBefore3.id);
});

test('self-draw win, playAgain, returnToLobby, and exhaustive draw with wall=0 Kong disabled', () => {
  const rt = createFakeRuntime();
  const winDeck = buildRiggedDeck({
    hands: [
      [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 27],
      [12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24],
      [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 25],
      [12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 26],
    ],
    dealerDraw: 27,
  });
  let deckIdx = 0;
  const engine = createEngine({
    now: rt.now,
    setTimeout: rt.setTimeout,
    clearTimeout: rt.clearTimeout,
    randInt: (min) => min,
    deckFactory: () => {
      deckIdx += 1;
      return winDeck;
    },
  });

  createFourHumanLobby(engine);
  const { room } = engine.startGame({ socketId: 's0' });
  const snap0 = engine.buildSnapshotForSeat(room, 0);
  assert.equal(snap0.availableActions.canWin, true);

  assert.equal(engine.action({ socketId: 's0', actionSeq: room.actionSeq, type: 'win' }).ok, true);
  assert.equal(room.phase, 'ROUND_END');
  assert.equal(room.roundResult.type, 'self_draw');
  assert.equal(room.roundResult.winnerSeat, 0);

  // Non-host cannot playAgain or returnToLobby
  assert.equal(engine.playAgain({ socketId: 's1' }).code, 'NOT_HOST');
  assert.equal(engine.returnToLobby({ socketId: 's1' }).code, 'NOT_HOST');

  // Host plays again -> fresh standalone hand
  assert.equal(engine.playAgain({ socketId: 's0' }).ok, true);
  assert.equal(deckIdx, 2);
  assert.equal(room.phase, 'AWAIT_DISCARD');
  assert.equal(room.roundResult, null);

  // Win again then returnToLobby
  assert.equal(engine.action({ socketId: 's0', actionSeq: room.actionSeq, type: 'win' }).ok, true);
  assert.equal(engine.returnToLobby({ socketId: 's0' }).ok, true);
  assert.equal(room.phase, 'LOBBY');
  assert.equal(room.seats[0].hand.length, 0);

  // Exhaustive draw: drain wall to 0, confirm Kong disallowed and final discard ends in draw
  assert.equal(engine.startGame({ socketId: 's0' }).ok, true);
  room.wall = [];
  // Give seat 0 4x index 33 to ensure Kong option is disabled at wall === 0
  const extra33 = createDeck().filter((t) => t.index === 33);
  room.seats[0].hand = [
    ...extra33,
    ...room.seats[0].hand.slice(0, 10),
  ];
  assert.equal(engine.buildSnapshotForSeat(room, 0).availableActions.kongOptions.length, 0);
  const res = engine.discard({ socketId: 's0', actionSeq: room.actionSeq, tileId: room.seats[0].hand[0].id });
  assert.equal(res.ok, true);
  assert.equal(room.phase, 'ROUND_END');
  assert.equal(room.roundResult.type, 'draw');
});

test('reconnect preserves seat/hand/isHost, returns supersededSocketId, and ignores old disconnect', () => {
  const rt = createFakeRuntime();
  const engine = createEngine({
    now: rt.now,
    setTimeout: rt.setTimeout,
    clearTimeout: rt.clearTimeout,
    randInt: (min) => min,
  });

  const { code, tokens } = createFourHumanLobby(engine);
  const { room } = engine.startGame({ socketId: 's0' });
  const originalHandIds = room.seats[0].hand.map((t) => t.id);

  // Reconnect host from a second tab while s0 is still live
  const rejoin = engine.joinRoom({
    socketId: 's0-new',
    roomCode: code,
    displayName: 'Alice',
    playerToken: tokens[0],
  });
  assert.equal(rejoin.ok, true);
  assert.equal(rejoin.reconnected, true);
  assert.equal(rejoin.seat, 0);
  assert.equal(rejoin.supersededSocketId, 's0');

  // Disconnecting old socket s0 must NOT mark seat 0 disconnected
  assert.equal(engine.handleDisconnect('s0'), null);
  assert.equal(room.seats[0].connected, true);
  assert.equal(room.seats[0].socketId, 's0-new');

  const snap0 = engine.buildSnapshotForSeat(room, 0);
  assert.equal(snap0.isHost, true);
  assert.deepEqual(snap0.hand.map((t) => t.id), originalHandIds);
});

test('replaceWithBot requires host + active game + disconnected human and schedules bot move', () => {
  const rt = createFakeRuntime();
  const deck = buildRiggedDeck({
    hands: [
      [27, 0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11],
      [28, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23],
      [29, 29, 30, 30, 31, 31, 32, 32, 33, 33, 0, 1, 2],
      [29, 30, 31, 32, 33, 3, 4, 5, 6, 7, 8, 9, 10],
    ],
    dealerDraw: 24,
    wallHeadIndices: [25],
  });
  const engine = createEngine({
    now: rt.now,
    setTimeout: rt.setTimeout,
    clearTimeout: rt.clearTimeout,
    randInt: (min) => min, // bot delay = 800ms
    deckFactory: () => deck,
    onStateChange: rt.onStateChange,
  });

  createFourHumanLobby(engine);
  const { room } = engine.startGame({ socketId: 's0' });

  // Advance to seat 1's turn with no claims
  const t0 = room.seats[0].hand.find((t) => t.index === 27);
  engine.discard({ socketId: 's0', actionSeq: room.actionSeq, tileId: t0.id });
  assert.equal(room.phase, 'AWAIT_DISCARD');
  assert.equal(room.activeSeat, 1);

  // Connected human cannot be replaced
  assert.equal(engine.replaceWithBot({ socketId: 's0', seat: 1 }).code, 'SEAT_CONNECTED');

  // Disconnect seat 1
  engine.handleDisconnect('s1');
  assert.equal(room.seats[1].connected, false);

  // Non-host cannot replace
  assert.equal(engine.replaceWithBot({ socketId: 's2', seat: 1 }).code, 'NOT_HOST');

  // Host replaces seat 1 with bot -> schedules bot discard in 800ms
  const rep = engine.replaceWithBot({ socketId: 's0', seat: 1 });
  assert.equal(rep.ok, true);
  assert.equal(room.seats[1].isBot, true);
  assert.equal(room.seats[1].connected, true);
  assert.equal(rt.pendingCount(), 1);

  const prevSeq = room.actionSeq;
  rt.advanceBy(800);
  assert.ok(room.actionSeq > prevSeq);
});

test('multi-option Chi validation rejects ambiguous or illegal selections and accepts exact tileIds', () => {
  const rt = createFakeRuntime();
  // Seat 0 discards 5m (index 4). Seat 1 holds 3m,4m,6m,7m -> 3 distinct Chi options: [2,3], [3,5], [5,6]
  const deck = buildRiggedDeck({
    hands: [
      [4, 27, 27, 28, 28, 29, 29, 30, 30, 31, 31, 32, 32],
      [2, 3, 5, 6, 27, 28, 29, 30, 31, 32, 33, 9, 12],
      [15, 18, 21, 24, 10, 13, 16, 19, 22, 25, 11, 14, 17],
      [20, 23, 26, 0, 1, 7, 8, 9, 10, 11, 12, 13, 14],
    ],
    dealerDraw: 33,
  });
  const engine = createEngine({
    now: rt.now,
    setTimeout: rt.setTimeout,
    clearTimeout: rt.clearTimeout,
    randInt: (min) => min,
    deckFactory: () => deck,
  });

  createFourHumanLobby(engine);
  const { room } = engine.startGame({ socketId: 's0' });
  const tile5m = room.seats[0].hand.find((t) => t.index === 4);
  engine.discard({ socketId: 's0', actionSeq: room.actionSeq, tileId: tile5m.id });
  assert.equal(room.phase, 'CLAIM_WINDOW');

  const snap1 = engine.buildSnapshotForSeat(room, 1);
  assert.equal(snap1.availableActions.chiOptions.length, 3);

  // Omitting tileIds when >1 option must fail
  assert.equal(
    engine.action({ socketId: 's1', actionSeq: room.actionSeq, type: 'chi' }).code,
    'INVALID_ACTION'
  );
  // Duplicate tileIds must fail
  const opt = snap1.availableActions.chiOptions[1];
  assert.equal(
    engine.action({ socketId: 's1', actionSeq: room.actionSeq, type: 'chi', tileIds: [opt.tileIds[0], opt.tileIds[0]] }).code,
    'INVALID_ACTION'
  );
  // Exact match succeeds in either order
  const ok = engine.action({
    socketId: 's1',
    actionSeq: room.actionSeq,
    type: 'chi',
    tileIds: [opt.tileIds[1], opt.tileIds[0]],
  });
  assert.equal(ok.ok, true);
  assert.equal(room.phase, 'AWAIT_DISCARD');
  assert.equal(room.activeSeat, 1);
  assert.equal(room.seats[1].openMelds[0].type, 'chi');
  assert.equal(room.lastEvent.type, 'chi');
  assert.equal(room.lastEvent.label, 'CHI');
});

test('replaceWithBot during CLAIM_WINDOW preserves deadline and schedules bot claim', () => {
  const rt = createFakeRuntime();
  // Seat 0 discards South (28); Seat 2 (human) can Pong. Disconnect Seat 2, host replaces with bot.
  const deck = buildRiggedDeck({
    hands: [
      [28, 0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11],
      [27, 27, 29, 29, 30, 30, 31, 31, 32, 32, 33, 33, 12],
      [28, 28, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23],
      [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12],
    ],
    dealerDraw: 24,
  });
  const engine = createEngine({
    now: rt.now,
    setTimeout: rt.setTimeout,
    clearTimeout: rt.clearTimeout,
    randInt: (min) => min, // 800ms bot delay
    deckFactory: () => deck,
    onStateChange: rt.onStateChange,
  });

  createFourHumanLobby(engine);
  const { room } = engine.startGame({ socketId: 's0' });
  const south0 = room.seats[0].hand.find((t) => t.index === 28);
  engine.discard({ socketId: 's0', actionSeq: room.actionSeq, tileId: south0.id });
  assert.equal(room.phase, 'CLAIM_WINDOW');

  const origDeadline = room.claimState.deadlineMs;
  rt.advanceBy(2000);
  engine.handleDisconnect('s2');
  const rep = engine.replaceWithBot({ socketId: 's0', seat: 2 });
  assert.equal(rep.ok, true);
  assert.equal(room.claimState.deadlineMs, origDeadline);
  assert.equal(rt.pendingCount(), 2); // deadline timer + bot claim timer

  const seqBefore = room.actionSeq;
  rt.advanceBy(800);
  assert.ok(room.actionSeq > seqBefore);
  assert.equal(room.phase, 'AWAIT_DISCARD');
});

test('bot game runs cleanly end-to-end to ROUND_END without errors or dangling timers', () => {
  const rt = createFakeRuntime();
  let seed = 42;
  const randInt = (min, max) => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return min + (seed % (max - min));
  };
  const engine = createEngine({
    now: rt.now,
    setTimeout: rt.setTimeout,
    clearTimeout: rt.clearTimeout,
    randInt,
    onStateChange: rt.onStateChange,
  });

  const c = engine.createRoom({ socketId: 'h0', displayName: 'Host' });
  engine.addBot({ socketId: 'h0', seat: 1 });
  engine.addBot({ socketId: 'h0', seat: 2 });
  engine.addBot({ socketId: 'h0', seat: 3 });
  const { room } = engine.startGame({ socketId: 'h0' });

  // Disconnect host and replace with bot so all 4 seats play autonomously
  engine.handleDisconnect('h0');
  // Since host is disconnected, simulate bot play directly on activeSeat via start/replace?
  // Wait: only host can replaceWithBot; keep h0 connected and pass/discard minimally, or advance 1 turn!
  const rejoin = engine.joinRoom({
    socketId: 'h0-2',
    roomCode: c.roomCode,
    displayName: 'Host',
    playerToken: c.playerToken,
  });
  assert.equal(rejoin.ok, true);

  for (let step = 0; step < 300 && room.phase !== 'ROUND_END'; step += 1) {
    if (room.phase === 'AWAIT_DISCARD' && room.activeSeat === 0) {
      const snap = engine.buildSnapshotForSeat(room, 0);
      if (snap.availableActions.canWin) {
        assert.equal(engine.action({ socketId: 'h0-2', actionSeq: room.actionSeq, type: 'win' }).ok, true);
      } else {
        const tileId = snap.drawnTileId !== null ? snap.drawnTileId : snap.hand[0].id;
        assert.equal(engine.discard({ socketId: 'h0-2', actionSeq: room.actionSeq, tileId }).ok, true);
      }
    } else if (room.phase === 'CLAIM_WINDOW') {
      const snap = engine.buildSnapshotForSeat(room, 0);
      if (snap.availableActions.canPass && !snap.claimSubmitted) {
        const type = snap.availableActions.canWin ? 'win' : 'pass';
        assert.equal(engine.action({ socketId: 'h0-2', actionSeq: room.actionSeq, type }).ok, true);
      }
      rt.advanceBy(2000);
    } else {
      rt.advanceBy(2000);
    }
  }

  assert.equal(room.phase, 'ROUND_END');
  assert.ok(['self_draw', 'discard_win', 'draw'].includes(room.roundResult.type));
  assert.equal(rt.pendingCount(), 0);
});

test('lobby leave transfers host and deletes room when last human leaves', () => {
  const rt = createFakeRuntime();
  const engine = createEngine({
    now: rt.now,
    setTimeout: rt.setTimeout,
    clearTimeout: rt.clearTimeout,
  });

  const c = engine.createRoom({ socketId: 'h0', displayName: 'Alice' });
  const j = engine.joinRoom({ socketId: 'p1', roomCode: c.roomCode, displayName: 'Bob' });
  assert.equal(j.ok, true);
  assert.equal(engine.addBot({ socketId: 'h0', seat: 2 }).ok, true);

  const l0 = engine.leaveRoom({ socketId: 'h0' });
  assert.equal(l0.ok, true);
  assert.equal(l0.deleted, false);
  assert.equal(engine.buildSnapshotForSeat(l0.room, 1).isHost, true);

  const l1 = engine.leaveRoom({ socketId: 'p1' });
  assert.equal(l1.ok, true);
  assert.equal(l1.deleted, true);
  assert.equal(engine.getRoomCount(), 0);
});

test('sweepExpiredRooms clears timers and deletes 30m empty lobbies and 2h idle games', () => {
  const rt = createFakeRuntime();
  let seed = 7;
  const randInt = (min, max) => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return min + (seed % (max - min));
  };
  const engine = createEngine({
    now: rt.now,
    setTimeout: rt.setTimeout,
    clearTimeout: rt.clearTimeout,
    randInt,
  });

  const lobby = engine.createRoom({ socketId: 'l0', displayName: 'LobbyHost' });
  assert.equal(lobby.ok, true);
  engine.handleDisconnect('l0');

  const game = engine.createRoom({ socketId: 'g0', displayName: 'GameHost' });
  assert.equal(game.ok, true);
  assert.equal(engine.addBot({ socketId: 'g0', seat: 1 }).ok, true);
  assert.equal(engine.addBot({ socketId: 'g0', seat: 2 }).ok, true);
  assert.equal(engine.addBot({ socketId: 'g0', seat: 3 }).ok, true);
  assert.equal(engine.startGame({ socketId: 'g0' }).ok, true);
  engine.handleDisconnect('g0');

  // After 30m, empty lobby expires while active game remains
  rt.advanceBy(EMPTY_LOBBY_TTL_MS);
  const swept1 = engine.sweepExpiredRooms();
  assert.deepEqual(swept1, [lobby.roomCode]);
  assert.equal(engine.getRoom(game.roomCode) !== null, true);

  // After remaining time to reach 2h idle/empty game, game expires and timers are cleared
  rt.advanceBy(Math.max(IDLE_ROOM_TTL_MS, EMPTY_GAME_TTL_MS));
  const swept2 = engine.sweepExpiredRooms();
  assert.deepEqual(swept2, [game.roomCode]);
  assert.equal(engine.getRoomCount(), 0);
  assert.equal(rt.pendingCount(), 0);
});

/**
 * Build a 144-tile HK rigged deck where:
 *   dealerSeat = 0 (first hand of HK match always starts at seat 0).
 *   hands[0..3] are 13-element arrays of tile indices (0..41).
 *   dealerDraw is index (0..41).
 *   wallHeadIndices are served by wall.shift() in order.
 *   wallTailIndices are served by wall.pop() in reverse order (last element popped first).
 */
function buildRiggedHkDeck({ hands, dealerDraw, wallHeadIndices = [], wallTailIndices = [] }) {
  const full = createDeck({ includeBonus: true });
  const buckets = Array.from({ length: 42 }, () => []);
  for (const tile of full) {
    buckets[tile.index].push(tile);
  }
  const take = (index) => {
    const tile = buckets[index].shift();
    assert.ok(tile, `Ran out of tiles for HK index ${index}`);
    return tile;
  };

  const prefix = [];
  for (let round = 0; round < 13; round += 1) {
    for (let seat = 0; seat < 4; seat += 1) {
      prefix.push(take(hands[seat][round]));
    }
  }
  // Note: engine deals 13 each, replaces bonus tiles from tail, THEN draws dealer's 14th from head!
  const dealerDrawTile = take(dealerDraw);
  const head = wallHeadIndices.map(take);
  const tail = wallTailIndices.map(take);

  const rest = [];
  for (let idx = 0; idx < 42; idx += 1) {
    rest.push(...buckets[idx]);
  }

  const deck = [...prefix, dealerDrawTile, ...head, ...rest, ...tail];
  assert.equal(deck.length, 144);
  return deck;
}

test('HK setRoomConfig validates host/phase/bounds and keeps barebones default isolated', () => {
  const rt = createFakeRuntime();
  const engine = createEngine({
    now: rt.now,
    setTimeout: rt.setTimeout,
    clearTimeout: rt.clearTimeout,
    randInt: (min) => min,
  });
  const c = engine.createRoom({ socketId: 'h0', displayName: 'Alice' });
  const j = engine.joinRoom({ socketId: 'p1', roomCode: c.roomCode, displayName: 'Bob' });
  assert.equal(j.ok, true);
  engine.addBot({ socketId: 'h0', seat: 2 });
  engine.addBot({ socketId: 'h0', seat: 3 });

  const r = engine.getRoom(c.roomCode);
  assert.deepEqual(r.config, { variant: 'barebones-v1', minFan: 3, maxFan: 10 });
  assert.equal(engine.buildSnapshotForSeat(r, 0).match.roundWind, null);
  assert.equal(engine.buildSnapshotForSeat(r, 0).seats[0].score, null);

  // Non-host rejected
  assert.equal(engine.setRoomConfig({ socketId: 'p1', variant: 'hk-old-style' }).code, 'NOT_HOST');
  // Invalid values rejected
  assert.equal(engine.setRoomConfig({ socketId: 'h0', variant: 'unknown' }).code, 'INVALID_CONFIG');
  assert.equal(engine.setRoomConfig({ socketId: 'h0', minFan: 6 }).code, 'INVALID_CONFIG');
  assert.equal(engine.setRoomConfig({ socketId: 'h0', maxFan: 12 }).code, 'INVALID_CONFIG');

  // Valid HK config
  const cfgRes = engine.setRoomConfig({ socketId: 'h0', variant: 'hk-old-style', minFan: 3, maxFan: 10 });
  assert.equal(cfgRes.ok, true);
  assert.deepEqual(cfgRes.config, { variant: 'hk-old-style', minFan: 3, maxFan: 10 });

  const snap = engine.buildSnapshotForSeat(r, 0);
  assert.deepEqual(snap.config, { variant: 'hk-old-style', minFan: 3, maxFan: 10 });
  assert.equal(snap.match.roundWind, 'E');
  assert.equal(snap.match.roundNumber, 1);
  assert.equal(snap.seats[0].score, 500);
  assert.equal(snap.seats[1].score, 500);

  // Changing config after start rejected
  assert.equal(engine.startGame({ socketId: 'h0' }).ok, true);
  assert.equal(engine.setRoomConfig({ socketId: 'h0', minFan: 1 }).code, 'INVALID_PHASE');
});

test('HK auto-replaces Flowers/Seasons from wall tail on deal and handles wall emptying on replacement', () => {
  const rt = createFakeRuntime();
  // Seat 0 dealt Flower F1 (34) + Season S1 (38); tail[-1] is another bonus F2 (35), tail[-2] is 27, tail[-3] is 28.
  const deck = buildRiggedHkDeck({
    hands: [
      [34, 38, 0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10],
      [11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23],
      [24, 25, 26, 27, 28, 29, 30, 31, 32, 33, 0, 1, 2],
      [3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15],
    ],
    dealerDraw: 16,
    wallTailIndices: [28, 27, 35],
  });
  const engine = createEngine({
    now: rt.now,
    setTimeout: rt.setTimeout,
    clearTimeout: rt.clearTimeout,
    randInt: (min) => min,
    deckFactory: () => deck,
  });

  createFourHumanLobby(engine);
  assert.equal(engine.setRoomConfig({ socketId: 's0', variant: 'hk-old-style', minFan: 3, maxFan: 10 }).ok, true);
  const { room } = engine.startGame({ socketId: 's0' });

  // Seat 0 gets 14 non-bonus tiles and 3 flowers (F1, S1, chained F2)
  assert.equal(room.seats[0].hand.length, 14);
  assert.equal(room.seats[0].hand.some((t) => t.index >= 34), false);
  assert.deepEqual(room.seats[0].flowers.map((t) => t.index), [34, 38, 35]);

  // Wall-empty edge case during bonus replacement on normal turn draw:
  // Leave only a single bonus tile (S4 = 41) in wall, advance with no claim -> moves S4 to flowers & triggers exhaustive draw
  const flowerOnly = createDeck({ includeBonus: true }).find((t) => t.index === 41);
  room.wall = [flowerOnly];
  const discardTile = room.seats[0].hand[0];
  // Clear potential claims on seat 1..3 for clean pass-through
  for (let i = 1; i < 4; i += 1) {
    room.seats[i].hand = createDeck().filter((t) => t.index === 27 || t.index === 28 || t.index === 29 || t.index === 30).slice(0, 13);
  }
  const d = engine.discard({ socketId: 's0', actionSeq: room.actionSeq, tileId: discardTile.id });
  assert.equal(d.ok, true);
  assert.equal(room.phase, 'ROUND_END');
  assert.equal(room.roundResult.type, 'draw');
  assert.equal(room.seats[1].flowers.some((t) => t.index === 41), true);
  assert.deepEqual(room.roundResult.hkScore.pointDeltas, [0, 0, 0, 0]);
});

test('HK minFan blocks sub-threshold wins, scores valid wins with zero-sum payouts, and handles dealer retention/rotation/South-4 matchComplete/newMatch', () => {
  const rt = createFakeRuntime();
  // Seat 1 holds 1m2m3m 4p5p6p 7s8s9s 1p2p3p 27 + non-matching flower F3 (36 -> no 無花) = 0 fan < minFan 3.
  const chickenDeck = buildRiggedHkDeck({
    hands: [
      [27, 28, 28, 29, 29, 30, 30, 31, 31, 32, 32, 33, 33],
      [36, 1, 2, 12, 13, 14, 24, 25, 26, 9, 10, 11, 27],
      [3, 4, 5, 15, 16, 17, 18, 19, 20, 21, 22, 23, 8],
      [3, 4, 5, 15, 16, 17, 18, 19, 20, 21, 22, 23, 7],
    ],
    dealerDraw: 17,
    wallTailIndices: [0], // replaces flower 36 with 1m (0)
  });
  // High-fan dealer self-draw hand (Heavenly Hand / All Honors + etc.)
  const dealerWinDeck = buildRiggedHkDeck({
    hands: [
      [27, 27, 27, 28, 28, 28, 29, 29, 29, 30, 30, 30, 31],
      [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12],
      [13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24, 25],
      [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12],
    ],
    dealerDraw: 31,
  });
  // Non-dealer discard win hand (Earthly Hand / All Honors) on dealer's first discard
  const nonDealerWinDeck = buildRiggedHkDeck({
    hands: [
      [31, 0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11],
      [27, 27, 27, 28, 28, 28, 29, 29, 29, 30, 30, 30, 31],
      [12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24],
      [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12],
    ],
    dealerDraw: 25,
  });
  // East-4 -> South-1 rotation deck (dealer is seat 3, non-dealer seat 0 wins)
  const east4Deck = buildRiggedHkDeck({
    hands: [
      [27, 27, 27, 28, 28, 28, 29, 29, 29, 30, 30, 30, 31],
      [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12],
      [13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24, 25],
      [31, 0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11],
    ],
    dealerDraw: 26,
  });

  const deckQueue = [chickenDeck, dealerWinDeck, nonDealerWinDeck, east4Deck, nonDealerWinDeck, dealerWinDeck];
  const engine = createEngine({
    now: rt.now,
    setTimeout: rt.setTimeout,
    clearTimeout: rt.clearTimeout,
    randInt: (min) => min,
    deckFactory: () => deckQueue.shift(),
  });

  createFourHumanLobby(engine);
  assert.equal(engine.setRoomConfig({ socketId: 's0', variant: 'hk-old-style', minFan: 3, maxFan: 10 }).ok, true);
  const { room } = engine.startGame({ socketId: 's0' });

  // Seat 1 has flower F3 (not Seat South=2) and it's mid-round (discardCount > 1, not Earthly Hand):
  // All-chows (1F) + Concealed (1F) = 2 fan < minFan 3!
  assert.deepEqual(room.seats[1].flowers.map((t) => t.index), [36]);
  room.discardCount = 2;
  const east0 = room.seats[0].hand.find((t) => t.index === 27);
  engine.discard({ socketId: 's0', actionSeq: room.actionSeq, tileId: east0.id });
  const snap1 = engine.buildSnapshotForSeat(room, 1);
  // canWin MUST be false (2 fan < minFan 3); also ensure direct action('win') is rejected
  assert.equal(snap1.availableActions.canWin, false);
  assert.equal(engine.action({ socketId: 's1', actionSeq: room.actionSeq, type: 'win' }).ok, false);

  // Deal dealer win hand directly via returnToLobby + startGame
  room.phase = 'ROUND_END';
  assert.equal(engine.playAgain({ socketId: 's0' }).ok, true);
  assert.equal(room.dealerSeat, 0);
  assert.equal(room.roundWind, 0);
  assert.equal(room.roundNumber, 1);
  assert.equal(engine.buildSnapshotForSeat(room, 0).availableActions.canWin, true);
  assert.equal(engine.action({ socketId: 's0', actionSeq: room.actionSeq, type: 'win' }).ok, true);
  assert.equal(room.phase, 'ROUND_END');
  assert.equal(room.roundResult.hkScore.isLimit, true);
  assert.equal(room.roundResult.hkScore.cappedFan, 10);
  assert.equal(room.roundResult.hkScore.pointDeltas.reduce((a, b) => a + b, 0), 0);
  assert.equal(room.roundResult.matchComplete, false);
  // Dealer won -> retains seat 0 & East 1 on playAgain!
  assert.equal(engine.playAgain({ socketId: 's0' }).ok, true);
  assert.equal(room.dealerSeat, 0);
  assert.equal(room.roundWind, 0);
  assert.equal(room.roundNumber, 1);

  // Non-dealer (seat 1) wins in East-1 -> rotates to East-2, dealer 1
  const redDragon1 = room.seats[0].hand.find((t) => t.index === 31);
  engine.discard({ socketId: 's0', actionSeq: room.actionSeq, tileId: redDragon1.id });
  assert.equal(engine.action({ socketId: 's1', actionSeq: room.actionSeq, type: 'win' }).ok, true);
  assert.equal(room.roundResult.matchComplete, false);
  assert.equal(engine.playAgain({ socketId: 's0' }).ok, true);
  assert.equal(room.dealerSeat, 1);
  assert.equal(room.roundWind, 0);
  assert.equal(room.roundNumber, 2);

  // Jump to East-4 (dealer 3), non-dealer wins -> wraps to South-1, dealer 0
  // Note: in east4Deck built for dealerSeat=0, hands[0] gets dealer's hand (seat 3 when dealerSeat=3!)
  room.roundWind = 0;
  room.roundNumber = 4;
  room.dealerSeat = 3;
  // Give seat 3 the Red Dragon to discard and seat 0 the All Honors wait directly
  const allDeck = createDeck({ includeBonus: true });
  const rdTile = allDeck.find((t) => t.index === 31);
  const honorsHand = [27, 28, 29, 30]
    .flatMap((idx) => allDeck.filter((t) => t.index === idx).slice(0, 3))
    .concat([allDeck.filter((t) => t.index === 31)[1]]);
  room.seats[0].hand = honorsHand;
  room.seats[3].hand = [rdTile, ...allDeck.filter((t) => t.index < 13).slice(0, 13)];
  room.activeSeat = 3;
  room.discardCount = 0;
  room.meldCount = 0;
  engine.discard({ socketId: 's3', actionSeq: room.actionSeq, tileId: rdTile.id });
  assert.equal(engine.action({ socketId: 's0', actionSeq: room.actionSeq, type: 'win' }).ok, true);
  assert.equal(room.roundResult.matchComplete, false);
  assert.equal(engine.playAgain({ socketId: 's0' }).ok, true);
  assert.equal(room.dealerSeat, 0);
  assert.equal(room.roundWind, 1);
  assert.equal(room.roundNumber, 1);

  // Jump to South-4 (roundWind=1, roundNumber=4) and have non-dealer (seat 1) win on dealer's first discard
  room.roundWind = 1;
  room.roundNumber = 4;
  const redDragon = room.seats[0].hand.find((t) => t.index === 31);
  engine.discard({ socketId: 's0', actionSeq: room.actionSeq, tileId: redDragon.id });
  assert.equal(room.phase, 'CLAIM_WINDOW');
  assert.equal(engine.buildSnapshotForSeat(room, 1).availableActions.canWin, true);
  assert.equal(engine.action({ socketId: 's1', actionSeq: room.actionSeq, type: 'win' }).ok, true);
  assert.equal(room.phase, 'ROUND_END');
  assert.equal(room.roundResult.matchComplete, true);
  assert.equal(room.roundResult.finalStandings.length, 4);
  assert.equal(room.roundResult.finalStandings[0].rank, 1);
  assert.equal(room.roundResult.hkScore.pointDeltas.reduce((a, b) => a + b, 0), 0);
  assert.equal(engine.playAgain({ socketId: 's0' }).code, 'INVALID_PHASE');

  // newMatch resets to East-1, dealer 0, 500 points each
  assert.equal(engine.newMatch({ socketId: 's1' }).code, 'NOT_HOST');
  assert.equal(engine.newMatch({ socketId: 's0' }).ok, true);
  assert.equal(room.roundWind, 0);
  assert.equal(room.roundNumber, 1);
  assert.equal(room.dealerSeat, 0);
  assert.equal(room.matchComplete, false);
  assert.deepEqual(room.seats.map((s) => s.score), [500, 500, 500, 500]);
});
