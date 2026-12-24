'use strict';

const http = require('http');
const path = require('path');
const express = require('express');
const { Server } = require('socket.io');
const { TOTAL_TILES, KIND_COUNT } = require('./game/tiles');
const { HK_MIN_FAN_OPTIONS, HK_MAX_FAN_OPTIONS } = require('./game/rules');
const { HK_SCORING_GUIDE, HK_PAYOUT_TABLE, STARTING_POINTS } = require('./game/hkScoring');
const {
  FUZHOU_SCORING_GUIDE,
  STARTING_POINTS: FUZHOU_STARTING_POINTS,
  BASE_POINTS: FUZHOU_BASE_POINTS,
  BASE_RESERVED_WALL: FUZHOU_BASE_RESERVED_WALL,
} = require('./game/fuzhouScoring');
const { createEngine } = require('./game/engine');

const DEFAULT_PORT = 3000;
const SWEEP_INTERVAL_MS = 5 * 60 * 1000;
const ALLOWED_ACTION_TYPES = new Set(['win', 'kong', 'pong', 'chi', 'pass']);
const MAX_TOKEN_LENGTH = 128;

function isPlainObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function safeAck(ack, payload) {
  if (typeof ack === 'function') {
    ack(payload);
  }
}

function validateSeatPayload(payload) {
  if (!isPlainObject(payload)) return null;
  if (!Number.isInteger(payload.seat) || payload.seat < 0 || payload.seat > 3) return null;
  return payload.seat;
}

function validateActionPayload(payload) {
  if (!isPlainObject(payload)) return null;
  if (!Number.isInteger(payload.actionSeq) || payload.actionSeq < 0) return null;
  if (typeof payload.type !== 'string' || !ALLOWED_ACTION_TYPES.has(payload.type)) return null;

  let tileIndex;
  if (payload.tileIndex !== undefined) {
    if (!Number.isInteger(payload.tileIndex) || payload.tileIndex < 0 || payload.tileIndex >= KIND_COUNT) {
      return null;
    }
    tileIndex = payload.tileIndex;
  }

  let tileIds;
  if (payload.tileIds !== undefined) {
    if (!Array.isArray(payload.tileIds) || payload.tileIds.length < 1 || payload.tileIds.length > 4) {
      return null;
    }
    for (const id of payload.tileIds) {
      if (!Number.isInteger(id) || id < 0 || id >= TOTAL_TILES) return null;
    }
    tileIds = payload.tileIds;
  }

  return {
    actionSeq: payload.actionSeq,
    type: payload.type,
    tileIndex,
    tileIds,
  };
}

function createServerApp(options = {}) {
  const app = express();
  app.disable('x-powered-by');

  app.get('/healthz', (_req, res) => {
    res.status(200).json({ ok: true });
  });

  app.get('/api/guide/hk-old-style', (_req, res) => {
    res.status(200).json({
      guide: HK_SCORING_GUIDE,
      payoutTable: HK_PAYOUT_TABLE,
      minFanOptions: HK_MIN_FAN_OPTIONS,
      maxFanOptions: HK_MAX_FAN_OPTIONS,
      startingPoints: STARTING_POINTS,
    });
  });

  app.get('/api/guide/fuzhou', (_req, res) => {
    res.status(200).json({
      guide: FUZHOU_SCORING_GUIDE,
      startingPoints: FUZHOU_STARTING_POINTS,
      basePoints: FUZHOU_BASE_POINTS,
      baseReservedWall: FUZHOU_BASE_RESERVED_WALL,
    });
  });

  // Strictly expose only public/ — never repo root, game/, or docs/.
  app.use(
    express.static(path.join(__dirname, 'public'), {
      dotfiles: 'ignore',
      index: 'index.html',
    })
  );

  const server = http.createServer(app);
  const io = new Server(server);

  let engine;

  function emitRoomState(room) {
    if (!room) return;
    for (const seat of room.seats) {
      if (!seat || seat.isBot || !seat.connected || !seat.socketId) continue;
      const targetSocket = io.sockets.sockets.get(seat.socketId);
      if (!targetSocket) continue;
      targetSocket.emit('room:state', engine.buildSnapshotForSeat(room, seat.seat));
    }
  }

  engine = createEngine({
    ...(options.engineOptions || {}),
    onStateChange: (room) => {
      emitRoomState(room);
    },
  });

  const sweepIntervalMs = options.sweepIntervalMs || SWEEP_INTERVAL_MS;
  const sweepTimer = setInterval(() => {
    engine.sweepExpiredRooms();
  }, sweepIntervalMs);
  if (typeof sweepTimer.unref === 'function') {
    sweepTimer.unref();
  }

  io.on('connection', (socket) => {
    socket.on('room:create', (payload, ack) => {
      if (!isPlainObject(payload) || typeof payload.displayName !== 'string') {
        safeAck(ack, { ok: false, code: 'INVALID_INPUT', message: 'Invalid create room payload.' });
        return;
      }
      const res = engine.createRoom({
        socketId: socket.id,
        displayName: payload.displayName,
      });
      if (!res.ok) {
        safeAck(ack, res);
        return;
      }
      safeAck(ack, {
        ok: true,
        roomCode: res.roomCode,
        seat: res.seat,
        playerToken: res.playerToken,
      });
      emitRoomState(res.room);
    });

    socket.on('room:join', (payload, ack) => {
      if (!isPlainObject(payload) || typeof payload.roomCode !== 'string') {
        safeAck(ack, { ok: false, code: 'INVALID_INPUT', message: 'Invalid join room payload.' });
        return;
      }
      const hasToken = payload.playerToken !== undefined && payload.playerToken !== null;
      if (hasToken && (typeof payload.playerToken !== 'string' || payload.playerToken.length > MAX_TOKEN_LENGTH)) {
        safeAck(ack, { ok: false, code: 'INVALID_INPUT', message: 'Invalid player token.' });
        return;
      }
      if (payload.displayName !== undefined && typeof payload.displayName !== 'string') {
        safeAck(ack, { ok: false, code: 'INVALID_INPUT', message: 'Invalid display name.' });
        return;
      }

      const res = engine.joinRoom({
        socketId: socket.id,
        roomCode: payload.roomCode,
        displayName: payload.displayName,
        playerToken: hasToken ? payload.playerToken : undefined,
      });
      if (!res.ok) {
        safeAck(ack, res);
        return;
      }

      if (res.supersededSocketId) {
        const oldSocket = io.sockets.sockets.get(res.supersededSocketId);
        if (oldSocket) {
          oldSocket.emit('room:superseded', {
            message: 'Your seat was opened in another tab.',
          });
          oldSocket.disconnect(true);
        }
      }

      safeAck(ack, {
        ok: true,
        roomCode: res.roomCode,
        seat: res.seat,
        playerToken: res.playerToken,
        reconnected: res.reconnected,
      });
      emitRoomState(res.room);
    });

    socket.on('room:setConfig', (payload, ack) => {
      if (!isPlainObject(payload)) {
        safeAck(ack, { ok: false, code: 'INVALID_INPUT', message: 'Invalid config payload.' });
        return;
      }
      if (payload.variant !== undefined && typeof payload.variant !== 'string') {
        safeAck(ack, { ok: false, code: 'INVALID_CONFIG', message: 'Variant must be a string.' });
        return;
      }
      if (payload.minFan !== undefined && !Number.isInteger(payload.minFan)) {
        safeAck(ack, { ok: false, code: 'INVALID_CONFIG', message: 'minFan must be an integer.' });
        return;
      }
      if (payload.maxFan !== undefined && !Number.isInteger(payload.maxFan)) {
        safeAck(ack, { ok: false, code: 'INVALID_CONFIG', message: 'maxFan must be an integer.' });
        return;
      }
      const res = engine.setRoomConfig({
        socketId: socket.id,
        variant: payload.variant,
        minFan: payload.minFan,
        maxFan: payload.maxFan,
      });
      if (!res.ok) {
        safeAck(ack, res);
        return;
      }
      safeAck(ack, { ok: true, config: res.config });
      emitRoomState(res.room);
    });

    socket.on('room:leave', (payload, ack) => {
      if (payload !== undefined && payload !== null && !isPlainObject(payload)) {
        safeAck(ack, { ok: false, code: 'INVALID_INPUT', message: 'Invalid leave payload.' });
        return;
      }
      const res = engine.leaveRoom({ socketId: socket.id });
      if (!res.ok) {
        safeAck(ack, res);
        return;
      }
      safeAck(ack, { ok: true, roomCode: res.roomCode, deleted: res.deleted });
      if (res.room) {
        emitRoomState(res.room);
      }
    });

    socket.on('room:addBot', (payload, ack) => {
      const seat = validateSeatPayload(payload);
      if (seat === null) {
        safeAck(ack, { ok: false, code: 'INVALID_SEAT', message: 'Seat must be an integer 0..3.' });
        return;
      }
      const res = engine.addBot({ socketId: socket.id, seat });
      if (!res.ok) {
        safeAck(ack, res);
        return;
      }
      safeAck(ack, { ok: true });
      emitRoomState(res.room);
    });

    socket.on('room:removeBot', (payload, ack) => {
      const seat = validateSeatPayload(payload);
      if (seat === null) {
        safeAck(ack, { ok: false, code: 'INVALID_SEAT', message: 'Seat must be an integer 0..3.' });
        return;
      }
      const res = engine.removeBot({ socketId: socket.id, seat });
      if (!res.ok) {
        safeAck(ack, res);
        return;
      }
      safeAck(ack, { ok: true });
      emitRoomState(res.room);
    });

    socket.on('room:replaceWithBot', (payload, ack) => {
      const seat = validateSeatPayload(payload);
      if (seat === null) {
        safeAck(ack, { ok: false, code: 'INVALID_SEAT', message: 'Seat must be an integer 0..3.' });
        return;
      }
      const res = engine.replaceWithBot({ socketId: socket.id, seat });
      if (!res.ok) {
        safeAck(ack, res);
        return;
      }
      safeAck(ack, { ok: true });
      emitRoomState(res.room);
    });

    socket.on('room:start', (payload, ack) => {
      if (payload !== undefined && payload !== null && !isPlainObject(payload)) {
        safeAck(ack, { ok: false, code: 'INVALID_INPUT', message: 'Invalid start payload.' });
        return;
      }
      const res = engine.startGame({ socketId: socket.id });
      if (!res.ok) {
        safeAck(ack, res);
        return;
      }
      safeAck(ack, { ok: true });
      emitRoomState(res.room);
    });

    socket.on('room:playAgain', (payload, ack) => {
      if (payload !== undefined && payload !== null && !isPlainObject(payload)) {
        safeAck(ack, { ok: false, code: 'INVALID_INPUT', message: 'Invalid playAgain payload.' });
        return;
      }
      const res = engine.playAgain({ socketId: socket.id });
      if (!res.ok) {
        safeAck(ack, res);
        return;
      }
      safeAck(ack, { ok: true });
      emitRoomState(res.room);
    });

    socket.on('room:newMatch', (payload, ack) => {
      if (payload !== undefined && payload !== null && !isPlainObject(payload)) {
        safeAck(ack, { ok: false, code: 'INVALID_INPUT', message: 'Invalid newMatch payload.' });
        return;
      }
      const res = engine.newMatch({ socketId: socket.id });
      if (!res.ok) {
        safeAck(ack, res);
        return;
      }
      safeAck(ack, { ok: true });
      emitRoomState(res.room);
    });

    socket.on('room:returnToLobby', (payload, ack) => {
      if (payload !== undefined && payload !== null && !isPlainObject(payload)) {
        safeAck(ack, { ok: false, code: 'INVALID_INPUT', message: 'Invalid returnToLobby payload.' });
        return;
      }
      const res = engine.returnToLobby({ socketId: socket.id });
      if (!res.ok) {
        safeAck(ack, res);
        return;
      }
      safeAck(ack, { ok: true });
      emitRoomState(res.room);
    });

    socket.on('game:discard', (payload, ack) => {
      if (
        !isPlainObject(payload) ||
        !Number.isInteger(payload.actionSeq) ||
        payload.actionSeq < 0 ||
        !Number.isInteger(payload.tileId) ||
        payload.tileId < 0 ||
        payload.tileId >= TOTAL_TILES
      ) {
        safeAck(ack, { ok: false, code: 'INVALID_INPUT', message: 'Invalid discard payload.' });
        return;
      }
      const res = engine.discard({
        socketId: socket.id,
        actionSeq: payload.actionSeq,
        tileId: payload.tileId,
      });
      if (!res.ok) {
        safeAck(ack, res);
        return;
      }
      safeAck(ack, { ok: true });
      emitRoomState(res.room);
    });

    socket.on('game:action', (payload, ack) => {
      const parsed = validateActionPayload(payload);
      if (!parsed) {
        safeAck(ack, { ok: false, code: 'INVALID_INPUT', message: 'Invalid action payload.' });
        return;
      }
      const res = engine.action({
        socketId: socket.id,
        ...parsed,
      });
      if (!res.ok) {
        safeAck(ack, res);
        return;
      }
      safeAck(ack, { ok: true });
      emitRoomState(res.room);
    });

    socket.on('disconnect', () => {
      const room = engine.handleDisconnect(socket.id);
      if (room) {
        emitRoomState(room);
      }
    });
  });

  function shutdown() {
    clearInterval(sweepTimer);
    engine.destroy();
    return new Promise((resolve) => {
      io.close(() => resolve());
    });
  }

  return { app, server, io, engine, shutdown };
}

if (require.main === module) {
  const port = Number(process.env.PORT) || DEFAULT_PORT;
  const { server, shutdown } = createServerApp();

  let closing = false;
  function handleSignal() {
    if (closing) return;
    closing = true;
    const forceTimer = setTimeout(() => process.exit(0), 2000);
    if (typeof forceTimer.unref === 'function') forceTimer.unref();
    shutdown().finally(() => process.exit(0));
  }

  process.on('SIGINT', handleSignal);
  process.on('SIGTERM', handleSignal);

  server.listen(port, () => {
    console.log(`Mahjong server listening on http://localhost:${port}`);
  });
}

module.exports = { createServerApp };
