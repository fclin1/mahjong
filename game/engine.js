'use strict';

const crypto = require('crypto');
const {
  createDeck,
  shuffle,
  sortTiles,
  TOTAL_TILES,
  TOTAL_TILES_HK,
  TOTAL_TILES_FUZHOU,
  KIND_COUNT,
  countByIndex,
  isBonusTile,
  isFuzhouBonusTile,
} = require('./tiles');
const {
  RULES_ID,
  VALID_VARIANTS,
  DEFAULT_HK_CONFIG,
  HK_MIN_FAN_OPTIONS,
  HK_MAX_FAN_OPTIONS,
  getDiscardClaims,
  getSelfActions,
  compareClaims,
} = require('./rules');
const {
  STARTING_POINTS,
  evaluateHkHand,
  evaluateLiveHkFan,
  computeRoundPayout,
} = require('./hkScoring');
const {
  STARTING_POINTS: FUZHOU_STARTING_POINTS,
  FUZHOU_HAND_SIZE,
  computeReservedWallCount,
  analyzeFuzhouHandShape,
  evaluateFuzhouHand,
  computeFuzhouPayout,
  evaluateLiveFuzhouStatus,
} = require('./fuzhouScoring');
const { chooseSelfAction, chooseClaim, chooseDiscard } = require('./bot');

const ROOM_CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const ROOM_CODE_LENGTH = 5;
const MAX_ROOMS = 100;
const CLAIM_TIMEOUT_MS = 15000;
const BOT_DELAY_MIN_MS = 800;
const BOT_DELAY_RANGE_MS = 701; // 800..1500ms inclusive
const IDLE_ROOM_TTL_MS = 2 * 60 * 60 * 1000;
const EMPTY_LOBBY_TTL_MS = 30 * 60 * 1000;
const EMPTY_GAME_TTL_MS = 2 * 60 * 60 * 1000;
const DISPLAY_NAME_MIN = 1;
const DISPLAY_NAME_MAX = 20;
const MAX_CODE_ATTEMPTS = 1000;

const ROUND_WIND_LABELS = Object.freeze(['E', 'S']);
const DEFAULT_ROOM_CONFIG = Object.freeze({
  variant: RULES_ID,
  minFan: DEFAULT_HK_CONFIG.minFan,
  maxFan: DEFAULT_HK_CONFIG.maxFan,
});

const EVENT_LABELS = Object.freeze({
  pong: 'PONG',
  chi: 'CHI',
  kong: 'KONG',
  win: 'WIN',
});

const DEFAULT_BOT_NAMES = Object.freeze(['Bot 1', 'Bot 2', 'Bot 3', 'Bot 4']);
const VALID_ACTION_TYPES = new Set(['win', 'kong', 'pong', 'chi', 'pass']);
const VALID_VARIANT_SET = new Set(VALID_VARIANTS);
const VALID_MIN_FAN_SET = new Set(HK_MIN_FAN_OPTIONS);
const VALID_MAX_FAN_SET = new Set(HK_MAX_FAN_OPTIONS);

function err(code, message) {
  return { ok: false, code, message };
}

function cloneTile(tile) {
  const copy = {
    id: tile.id,
    index: tile.index,
    suit: tile.suit,
    value: tile.value,
    code: tile.code,
    label: tile.label,
  };
  if (tile.glyph !== undefined) copy.glyph = tile.glyph;
  return copy;
}

function cloneKongOption(opt) {
  return {
    kind: opt.kind,
    index: opt.index,
    tileIds: opt.tileIds.slice(),
  };
}

function cloneChiOption(opt) {
  return {
    tileIds: opt.tileIds.slice(),
    indices: opt.indices.slice(),
  };
}

function cloneMeld(meld) {
  const copy = {
    type: meld.type,
    tiles: meld.tiles.map(cloneTile),
  };
  if (meld.kongKind !== undefined) copy.kongKind = meld.kongKind;
  if (meld.fromSeat !== undefined) copy.fromSeat = meld.fromSeat;
  return copy;
}

function cloneHkScore(hkScore) {
  return {
    rawFan: hkScore.rawFan,
    cappedFan: hkScore.cappedFan,
    isLimit: hkScore.isLimit,
    minFan: hkScore.minFan,
    maxFan: hkScore.maxFan,
    breakdown: hkScore.breakdown.map((entry) => ({ ...entry })),
    pointDeltas: hkScore.pointDeltas.slice(),
    updatedScores: hkScore.updatedScores.slice(),
  };
}

function cloneFinalStandings(standings) {
  return standings.map((row) => ({ ...row }));
}

function cloneFuzhouScore(fzScore) {
  return {
    winId: fzScore.winId,
    winName: fzScore.winName,
    winZh: fzScore.winZh,
    baseSum: fzScore.baseSum,
    multiplier: fzScore.multiplier,
    unitScore: fzScore.unitScore,
    breakdown: fzScore.breakdown.map((entry) => ({ ...entry })),
    pointDeltas: fzScore.pointDeltas.slice(),
    updatedScores: fzScore.updatedScores.slice(),
  };
}

function cloneRoundResult(result) {
  const copy = {
    type: result.type,
    winnerSeat: result.winnerSeat,
    discarderSeat: result.discarderSeat,
    winningTile: result.winningTile ? cloneTile(result.winningTile) : null,
    winningHand: result.winningHand ? result.winningHand.map(cloneTile) : null,
    winningMelds: result.winningMelds ? result.winningMelds.map(cloneMeld) : null,
  };
  if (result.hkScore !== undefined) {
    copy.hkScore = result.hkScore ? cloneHkScore(result.hkScore) : null;
  }
  if (result.fuzhouScore !== undefined) {
    copy.fuzhouScore = result.fuzhouScore ? cloneFuzhouScore(result.fuzhouScore) : null;
  }
  if (result.matchComplete !== undefined) {
    copy.matchComplete = Boolean(result.matchComplete);
  }
  if (result.finalStandings !== undefined) {
    copy.finalStandings = result.finalStandings ? cloneFinalStandings(result.finalStandings) : null;
  }
  return copy;
}

function normalizeDisplayName(raw) {
  if (typeof raw !== 'string') return null;
  const cleaned = raw.replace(/[\u0000-\u001f\u007f]/g, '').trim();
  if (cleaned.length < DISPLAY_NAME_MIN || cleaned.length > DISPLAY_NAME_MAX) {
    return null;
  }
  return cleaned;
}

function normalizeRoomCode(raw) {
  if (typeof raw !== 'string') return null;
  const cleaned = raw.trim().toUpperCase();
  if (!/^[A-Z0-9]{5,6}$/.test(cleaned)) {
    return null;
  }
  return cleaned;
}

function isValidSeat(seat) {
  return Number.isInteger(seat) && seat >= 0 && seat <= 3;
}

function isHkRoom(room) {
  return room.config.variant === 'hk-old-style';
}

function isFuzhouRoom(room) {
  return room.config.variant === 'fuzhou';
}

function isScoredRoom(room) {
  return isHkRoom(room) || isFuzhouRoom(room);
}

function playableWallCount(room) {
  if (!isFuzhouRoom(room)) return room.wall.length;
  const reserved = computeReservedWallCount(room.seats, Boolean(room.jinTile));
  return Math.max(0, room.wall.length - reserved);
}

function seatWindOf(room, seatIndex) {
  return (seatIndex - room.dealerSeat + 4) % 4;
}

function sameIdSet(a, b) {
  if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length) {
    return false;
  }
  const seenA = new Set(a);
  const seenB = new Set(b);
  if (seenA.size !== a.length || seenB.size !== b.length) return false;
  for (const id of seenB) {
    if (!seenA.has(id)) return false;
  }
  return true;
}

function createEmptyActions() {
  return {
    canWin: false,
    winKind: null,
    canPong: false,
    canPass: false,
    kongOptions: [],
    chiOptions: [],
  };
}

function hasAnyClaim(claims) {
  return Boolean(
    claims &&
    (claims.canWin || claims.kongOption || claims.canPong || (claims.chiOptions && claims.chiOptions.length > 0))
  );
}

/**
 * Create a room/game state-machine engine with injectable clock, timers, and RNG.
 *
 * @param {object} [options]
 * @param {() => number} [options.now]
 * @param {(fn: () => void, ms: number) => any} [options.setTimeout]
 * @param {(handle: any) => void} [options.clearTimeout]
 * @param {(min: number, max: number) => number} [options.randInt] - half-open [min, max)
 * @param {() => string} [options.generateToken]
 * @param {(config?: object) => Array<object>} [options.deckFactory]
 * @param {(room: object) => void} [options.onStateChange] - called on async timer-driven transitions
 */
function createEngine(options = {}) {
  const now = options.now || (() => Date.now());
  const scheduleTimeout = options.setTimeout || ((fn, ms) => setTimeout(fn, ms));
  const cancelTimeout = options.clearTimeout || ((handle) => clearTimeout(handle));
  const randInt = options.randInt || ((min, max) => crypto.randomInt(min, max));
  const generateToken = options.generateToken || (() => crypto.randomBytes(16).toString('hex'));
  const deckFactory =
    options.deckFactory ||
    ((cfg) =>
      shuffle(
        createDeck({
          includeBonus: Boolean(cfg && (cfg.variant === 'hk-old-style' || cfg.variant === 'fuzhou')),
        }),
        randInt
      ));
  const onStateChange = typeof options.onStateChange === 'function' ? options.onStateChange : () => {};

  /** @type {Map<string, object>} */
  const rooms = new Map();
  /** @type {Map<string, string>} */
  const socketToRoom = new Map();

  function clearRoomTimers(room) {
    if (room.timer !== null) {
      cancelTimeout(room.timer);
      room.timer = null;
    }
    if (room.botTimers.length > 0) {
      for (const handle of room.botTimers) {
        cancelTimeout(handle);
      }
      room.botTimers = [];
    }
  }

  function touchActivity(room) {
    room.lastActivityAt = now();
  }

  function updateNoHumansSince(room) {
    let connectedHumans = 0;
    for (const s of room.seats) {
      if (s && !s.isBot && s.connected) connectedHumans += 1;
    }
    if (connectedHumans > 0) {
      room.noHumansSince = null;
    } else if (room.noHumansSince === null) {
      room.noHumansSince = now();
    }
  }

  function generateRoomCode() {
    for (let attempt = 0; attempt < MAX_CODE_ATTEMPTS; attempt += 1) {
      let code = '';
      for (let i = 0; i < ROOM_CODE_LENGTH; i += 1) {
        code += ROOM_CODE_CHARS[randInt(0, ROOM_CODE_CHARS.length)];
      }
      if (!rooms.has(code)) return code;
    }
    return null;
  }

  function findSeatBySocket(room, socketId) {
    for (const s of room.seats) {
      if (s && !s.isBot && s.socketId === socketId) return s;
    }
    return null;
  }

  function getRoomAndSeatBySocket(socketId) {
    if (typeof socketId !== 'string' || socketId.length === 0) return null;
    const roomCode = socketToRoom.get(socketId);
    if (!roomCode) return null;
    const room = rooms.get(roomCode);
    if (!room) {
      socketToRoom.delete(socketId);
      return null;
    }
    const seat = findSeatBySocket(room, socketId);
    if (!seat) {
      socketToRoom.delete(socketId);
      return null;
    }
    return { room, seat };
  }

  function isHostSeat(room, seat) {
    return Boolean(seat && !seat.isBot && seat.token === room.hostToken);
  }

  function recordEvent(room, type, seat) {
    const label = EVENT_LABELS[type];
    if (!label) return;
    room.eventSeq += 1;
    room.lastEvent = {
      id: room.eventSeq,
      type,
      seat,
      label,
    };
  }

  function botDelayMs() {
    return BOT_DELAY_MIN_MS + randInt(0, BOT_DELAY_RANGE_MS);
  }

  function computeVisibleCounts(room) {
    const counts = new Array(KIND_COUNT).fill(0);
    if (isFuzhouRoom(room) && room.jinTile && room.jinTile.index < KIND_COUNT) {
      counts[room.jinTile.index] += 1;
    }
    for (const s of room.seats) {
      if (!s) continue;
      for (const tile of s.discards) {
        if (tile.index < KIND_COUNT) counts[tile.index] += 1;
      }
      for (const meld of s.openMelds) {
        for (const tile of meld.tiles) {
          if (tile.index < KIND_COUNT) counts[tile.index] += 1;
        }
      }
    }
    return counts;
  }

  function buildRulesContext(room, seatIndex, extras = {}) {
    if (isFuzhouRoom(room)) {
      const seat = room.seats[seatIndex];
      return {
        variant: 'fuzhou',
        jinIndex: room.jinTile ? room.jinTile.index : -1,
        jinTile: room.jinTile || null,
        flowers: seat ? seat.flowers.slice() : [],
        winType: extras.winType || 'self_draw',
        hasDiscardedJin: Boolean(seat && seat.discardedJin),
        isDealer: seatIndex === room.dealerSeat,
        lianzhuangCount: room.lianzhuangCount || 0,
        isLastTile: extras.isLastTile !== undefined ? Boolean(extras.isLastTile) : playableWallCount(room) <= 0,
        isKongReplacement: Boolean(extras.isKongReplacement),
        isFirstTurn: Boolean(extras.isFirstTurn),
        isFirstDrawForSeat: Boolean(extras.isFirstDrawForSeat),
        winningTile: extras.winningTile || null,
      };
    }
    if (!isHkRoom(room)) {
      return { variant: 'barebones-v1' };
    }
    const seat = room.seats[seatIndex];
    return {
      variant: 'hk-old-style',
      minFan: room.config.minFan,
      maxFan: room.config.maxFan,
      flowers: seat ? seat.flowers.slice() : [],
      winType: extras.winType || 'self_draw',
      seatWind: seatWindOf(room, seatIndex),
      roundWind: room.roundWind,
      isLastTile: extras.isLastTile !== undefined ? Boolean(extras.isLastTile) : room.wall.length === 0,
      isKongReplacement: Boolean(extras.isKongReplacement),
      isFirstTurn: Boolean(extras.isFirstTurn),
      isDealer: seatIndex === room.dealerSeat,
    };
  }

  function removeTileFromHandById(seat, tileId) {
    const idx = seat.hand.findIndex((t) => t.id === tileId);
    if (idx === -1) return null;
    return seat.hand.splice(idx, 1)[0];
  }

  function removeTilesFromHandByIds(seat, tileIds) {
    const idSet = new Set(tileIds);
    const removed = [];
    const remaining = [];
    for (const tile of seat.hand) {
      if (idSet.has(tile.id)) {
        removed.push(tile);
      } else {
        remaining.push(tile);
      }
    }
    if (removed.length !== idSet.size) return null;
    seat.hand = sortTiles(remaining);
    return sortTiles(removed);
  }

  function removeDiscardById(discarderSeat, tileId) {
    for (let i = discarderSeat.discards.length - 1; i >= 0; i -= 1) {
      if (discarderSeat.discards[i].id === tileId) {
        return discarderSeat.discards.splice(i, 1)[0];
      }
    }
    return null;
  }

  /**
   * Draw one non-bonus playable tile. Initial draw comes from head (or tail if fromTail=true).
   * In hk-old-style, any Flower/Season drawn is moved to seat.flowers and immediately replaced
   * from wall tail until a non-bonus tile is drawn or the wall empties (returns null).
   * In fuzhou, completing an honor quad on the final drawable tile can expand reserved wall
   * past room.wall.length; playableWallCount clamps to 0 and this returns null to trigger an
   * exhaustive draw with all 144 tiles conserved.
   */
  function drawPlayableTile(room, seat, fromTail = false) {
    let takeFromTail = Boolean(fromTail);
    const fuzhou = isFuzhouRoom(room);
    const hk = isHkRoom(room);
    while (fuzhou ? playableWallCount(room) > 0 : room.wall.length > 0) {
      const tile = takeFromTail ? room.wall.pop() : room.wall.shift();
      if (fuzhou && isFuzhouBonusTile(tile)) {
        seat.flowers.push(tile);
        takeFromTail = true;
        continue;
      }
      if (hk && isBonusTile(tile)) {
        seat.flowers.push(tile);
        takeFromTail = true;
        continue;
      }
      return tile;
    }
    return null;
  }

  function drawIntoHand(room, seat, fromTail) {
    const tile = drawPlayableTile(room, seat, fromTail);
    if (!tile) return null;
    seat.hand = sortTiles([...seat.hand, tile]);
    seat.drawnTileId = tile.id;
    return tile;
  }

  function buildFinalStandings(room) {
    const rows = room.seats.map((s) => ({
      seat: s.seat,
      name: s.name,
      isBot: s.isBot,
      seatWind: seatWindOf(room, s.seat),
      score: s.score,
    }));
    rows.sort((a, b) => (b.score - a.score) || (a.seat - b.seat));
    let lastScore = null;
    let lastRank = 0;
    return rows.map((row, idx) => {
      const rank = idx > 0 && row.score === lastScore ? lastRank : idx + 1;
      lastScore = row.score;
      lastRank = rank;
      return { ...row, rank };
    });
  }

  function finishExhaustiveDraw(room) {
    clearRoomTimers(room);
    room.claimState = null;
    room.isKongReplacement = false;
    room.phase = 'ROUND_END';

    const result = {
      type: 'draw',
      winnerSeat: null,
      discarderSeat: null,
      winningTile: null,
      winningHand: null,
      winningMelds: null,
    };

    if (isHkRoom(room)) {
      const pointDeltas = computeRoundPayout({
        winnerSeat: null,
        discarderSeat: null,
        winType: 'draw',
        cappedFan: 0,
      });
      const updatedScores = room.seats.map((s) => s.score);
      result.hkScore = {
        rawFan: 0,
        cappedFan: 0,
        isLimit: false,
        minFan: room.config.minFan,
        maxFan: room.config.maxFan,
        breakdown: [],
        pointDeltas,
        updatedScores,
      };
      result.matchComplete = false;
      result.finalStandings = null;
      // Exhaustive draw retains dealer seat & round.
      room.advanceOnPlayAgain = false;
    } else if (isFuzhouRoom(room)) {
      const pointDeltas = computeFuzhouPayout({
        winnerSeat: null,
        discarderSeat: null,
        winType: 'draw',
        unitScore: 0,
      });
      const updatedScores = room.seats.map((s) => s.score);
      result.fuzhouScore = {
        winId: 'draw',
        winName: 'Exhaustive Draw',
        winZh: '流局',
        baseSum: 0,
        multiplier: 0,
        unitScore: 0,
        breakdown: [],
        pointDeltas,
        updatedScores,
      };
      result.matchComplete = false;
      result.finalStandings = null;
      room.advanceOnPlayAgain = false;
      room.incrementLianzhuangOnPlayAgain = true;
    }

    room.roundResult = result;
    room.actionSeq += 1;
    touchActivity(room);
  }

  function applyFuzhouWinResult(room, result, { winnerSeat, discarderSeat, winType, closedTiles, openMelds, isTianhu, isQiangjin }) {
    const winner = room.seats[winnerSeat];
    const evalResult = evaluateFuzhouHand({
      closedTiles,
      openMelds,
      flowers: winner.flowers,
      jinIndex: room.jinTile ? room.jinTile.index : -1,
      winType,
      isTianhu,
      isQiangjin,
      isDealer: winnerSeat === room.dealerSeat,
      lianzhuangCount: room.lianzhuangCount || 0,
    });

    const pointDeltas = computeFuzhouPayout({
      winnerSeat,
      discarderSeat,
      winType,
      unitScore: evalResult.unitScore,
    });

    for (let i = 0; i < 4; i += 1) {
      room.seats[i].score += pointDeltas[i];
    }
    const updatedScores = room.seats.map((s) => s.score);

    result.fuzhouScore = {
      winId: evalResult.winId,
      winName: evalResult.winName,
      winZh: evalResult.winZh,
      baseSum: evalResult.baseSum,
      multiplier: evalResult.multiplier,
      unitScore: evalResult.unitScore,
      breakdown: evalResult.breakdown,
      pointDeltas,
      updatedScores,
    };
    result.matchComplete = false;
    result.finalStandings = null;

    if (winnerSeat === room.dealerSeat) {
      room.advanceOnPlayAgain = false;
      room.incrementLianzhuangOnPlayAgain = true;
    } else {
      room.advanceOnPlayAgain = true;
      room.incrementLianzhuangOnPlayAgain = false;
    }
  }

  function applyHkWinResult(room, result, { winnerSeat, discarderSeat, winType, winningTile, closedTiles, openMelds, isFirstTurn, isKongReplacement, isLastTile }) {
    const winner = room.seats[winnerSeat];
    const evalResult = evaluateHkHand({
      closedTiles,
      openMelds,
      winningTile,
      flowers: winner.flowers,
      winType,
      seatWind: seatWindOf(room, winnerSeat),
      roundWind: room.roundWind,
      isLastTile,
      isKongReplacement,
      isFirstTurn,
      isDealer: winnerSeat === room.dealerSeat,
      maxFan: room.config.maxFan,
    });

    const pointDeltas = computeRoundPayout({
      winnerSeat,
      discarderSeat,
      winType,
      cappedFan: evalResult.cappedFan,
    });

    for (let i = 0; i < 4; i += 1) {
      room.seats[i].score += pointDeltas[i];
    }
    const updatedScores = room.seats.map((s) => s.score);

    result.hkScore = {
      rawFan: evalResult.rawFan,
      cappedFan: evalResult.cappedFan,
      isLimit: evalResult.isLimit,
      minFan: room.config.minFan,
      maxFan: room.config.maxFan,
      breakdown: evalResult.breakdown,
      pointDeltas,
      updatedScores,
    };

    const dealerWon = winnerSeat === room.dealerSeat;
    if (dealerWon) {
      room.advanceOnPlayAgain = false;
      room.matchComplete = false;
      result.matchComplete = false;
      result.finalStandings = null;
    } else if (room.roundWind === 1 && room.roundNumber === 4) {
      room.advanceOnPlayAgain = false;
      room.matchComplete = true;
      result.matchComplete = true;
      result.finalStandings = buildFinalStandings(room);
    } else {
      room.advanceOnPlayAgain = true;
      room.matchComplete = false;
      result.matchComplete = false;
      result.finalStandings = null;
    }
  }

  function chooseDealerQiangjinDiscard(room, seat) {
    const jinIndex = room.jinTile.index;
    let bestDropIdx = -1;
    let bestScore = -1;
    for (let i = 0; i < seat.hand.length; i++) {
      if (seat.hand[i].index === jinIndex) continue;
      const swapped = seat.hand.slice(0, i).concat(seat.hand.slice(i + 1), [room.jinTile]);
      const shape = analyzeFuzhouHandShape(
        countByIndex(swapped),
        seat.openMelds.length,
        jinIndex
      );
      if (!shape.validStandard || shape.jinCount > 3) continue;
      const ev = evaluateFuzhouHand({
        closedTiles: swapped,
        openMelds: seat.openMelds,
        flowers: seat.flowers,
        jinIndex,
        winType: 'self_draw',
        isTianhu: false,
        isQiangjin: true,
        isDealer: true,
        lianzhuangCount: room.lianzhuangCount || 0,
      });
      if (ev.valid && ev.unitScore > bestScore) {
        bestScore = ev.unitScore;
        bestDropIdx = i;
      }
    }
    return bestDropIdx;
  }

  function finishSelfDrawWin(room, seat, opts = {}) {
    const fuzhou = isFuzhouRoom(room);
    const isHeavenly = room.discardCount === 0 && room.meldCount === 0 && !room.isKongReplacement && seat.seat === room.dealerSeat;
    const isLastTile = playableWallCount(room) <= 0;
    const wasKongReplacement = room.isKongReplacement;

    let isQiangjin = false;
    let isTianhu = isHeavenly;
    let winningTile =
      seat.hand.find((t) => t.id === seat.drawnTileId) ||
      seat.hand[seat.hand.length - 1];

    if (fuzhou && opts.isDealerQiangjin && room.jinTile) {
      const dropIdx = chooseDealerQiangjinDiscard(room, seat);
      if (dropIdx >= 0) {
        const dropped = seat.hand.splice(dropIdx, 1)[0];
        seat.discards.push(dropped);
        seat.hand = sortTiles([...seat.hand, room.jinTile]);
        seat.drawnTileId = room.jinTile.id;
        winningTile = room.jinTile;
        room.jinRobbed = true;
        isQiangjin = true;
        isTianhu = false;
      }
    } else if (
      fuzhou &&
      !isHeavenly &&
      seat.discards.length === 0 &&
      room.meldCount === 0 &&
      !wasKongReplacement &&
      room.jinTile &&
      winningTile &&
      winningTile.index === room.jinTile.index
    ) {
      const shape = analyzeFuzhouHandShape(
        countByIndex(seat.hand),
        seat.openMelds.length,
        room.jinTile.index
      );
      if (shape.validStandard && shape.jinCount <= 3) {
        isQiangjin = true;
      }
    }

    clearRoomTimers(room);
    room.claimState = null;
    room.isKongReplacement = false;
    room.phase = 'ROUND_END';

    const result = {
      type: 'self_draw',
      winnerSeat: seat.seat,
      discarderSeat: null,
      winningTile: winningTile ? cloneTile(winningTile) : null,
      winningHand: sortTiles(seat.hand).map(cloneTile),
      winningMelds: seat.openMelds.map(cloneMeld),
    };

    if (isHkRoom(room)) {
      applyHkWinResult(room, result, {
        winnerSeat: seat.seat,
        discarderSeat: null,
        winType: 'self_draw',
        winningTile,
        closedTiles: seat.hand,
        openMelds: seat.openMelds,
        isFirstTurn: isHeavenly,
        isKongReplacement: wasKongReplacement,
        isLastTile,
      });
    } else if (fuzhou) {
      applyFuzhouWinResult(room, result, {
        winnerSeat: seat.seat,
        discarderSeat: null,
        winType: 'self_draw',
        closedTiles: seat.hand,
        openMelds: seat.openMelds,
        isTianhu,
        isQiangjin,
      });
    }

    room.roundResult = result;
    recordEvent(room, 'win', seat.seat);
    room.actionSeq += 1;
    touchActivity(room);
  }

  function executeSelfKong(room, seat, option) {
    if (playableWallCount(room) <= 0) {
      return err('INVALID_ACTION', 'Cannot declare Kong when wall is empty.');
    }
    if (isFuzhouRoom(room)) {
      const minPlayable = option.kind === 'concealed' ? 3 : 2;
      if (playableWallCount(room) < minPlayable) {
        return err('INVALID_ACTION', 'Not enough playable wall tiles remaining to declare Kong.');
      }
    }
    if (option.kind === 'concealed') {
      const removed = removeTilesFromHandByIds(seat, option.tileIds);
      if (!removed || removed.length !== 4) {
        return err('INVALID_TILE', 'Matching tiles for concealed Kong not found.');
      }
      seat.openMelds.push({
        type: 'kong',
        kongKind: 'concealed',
        tiles: removed,
      });
    } else if (option.kind === 'added') {
      const meld = seat.openMelds.find(
        (m) => m.type === 'pong' && m.tiles.length === 3 && m.tiles[0].index === option.index
      );
      if (!meld) {
        return err('INVALID_ACTION', 'Open Pong meld not found for added Kong.');
      }
      const removed = removeTilesFromHandByIds(seat, option.tileIds);
      if (!removed || removed.length !== 1) {
        return err('INVALID_TILE', 'Matching tile for added Kong not found.');
      }
      meld.type = 'kong';
      meld.kongKind = 'added';
      meld.tiles = sortTiles([...meld.tiles, removed[0]]);
    } else {
      return err('INVALID_ACTION', 'Unsupported Kong kind.');
    }

    room.meldCount += 1;
    seat.drawnTileId = null;
    clearRoomTimers(room);
    recordEvent(room, 'kong', seat.seat);

    const replacement = drawIntoHand(room, seat, true);
    if (!replacement) {
      finishExhaustiveDraw(room);
      return { ok: true };
    }

    room.isKongReplacement = true;
    room.actionSeq += 1;
    touchActivity(room);
    scheduleBotTurnIfNeeded(room);
    return { ok: true };
  }

  function executeDiscard(room, seat, tileId) {
    const tile = removeTileFromHandById(seat, tileId);
    if (!tile) {
      return err('INVALID_TILE', 'Tile is not in your hand.');
    }
    seat.hand = sortTiles(seat.hand);
    seat.drawnTileId = null;
    seat.discards.push(tile);
    room.lastDiscard = { seat: seat.seat, tile };
    room.isKongReplacement = false;
    room.discardCount += 1;

    const fuzhou = isFuzhouRoom(room);
    if (fuzhou && room.jinTile && tile.index === room.jinTile.index) {
      seat.discardedJin = true;
    }

    clearRoomTimers(room);

    const isDealerFirstDiscard =
      room.discardCount === 1 && room.meldCount === 0 && seat.seat === room.dealerSeat;
    const wallRem = playableWallCount(room);
    const isLastTile = wallRem <= 0;

    const eligible = new Map();
    for (let i = 0; i < 4; i += 1) {
      if (i === seat.seat) continue;
      const other = room.seats[i];
      if (!other) continue;
      const ctx = buildRulesContext(room, i, {
        winType: 'discard_win',
        isLastTile,
        isKongReplacement: false,
        isFirstTurn: isDealerFirstDiscard,
      });
      const claims = getDiscardClaims({
        seat: i,
        discarder: seat.seat,
        tile,
        handTiles: other.hand,
        openMelds: other.openMelds,
        wallRemaining: wallRem,
        ctx,
      });

      // Fuzhou non-dealer opening-turn Qiangjin: rob the face-up Jin tile on dealer's first discard.
      if (
        fuzhou &&
        isDealerFirstDiscard &&
        room.jinTile &&
        tile.index !== room.jinTile.index &&
        !other.discardedJin
      ) {
        const closedWithJin = [...other.hand, room.jinTile];
        const shape = analyzeFuzhouHandShape(
          countByIndex(closedWithJin),
          other.openMelds.length,
          room.jinTile.index
        );
        if (shape.validStandard && shape.jinCount <= 3) {
          const qEval = evaluateFuzhouHand({
            closedTiles: closedWithJin,
            openMelds: other.openMelds,
            flowers: other.flowers,
            jinIndex: room.jinTile.index,
            winType: 'self_draw',
            isTianhu: false,
            isQiangjin: true,
            isDealer: false,
            lianzhuangCount: room.lianzhuangCount || 0,
          });
          if (qEval.valid) {
            const prevRank = claims.canWin ? (claims.winRank || 0) : -1;
            claims.canWin = true;
            claims.isQiangjin = true;
            if (qEval.winRank >= prevRank) {
              claims.winRank = qEval.winRank;
              claims.winKind = qEval.winId;
            }
          }
        }
      }

      if (hasAnyClaim(claims)) {
        eligible.set(i, claims);
      }
    }

    if (eligible.size === 0) {
      advanceAfterNoClaim(room, seat.seat);
      return { ok: true };
    }

    const deadlineMs = now() + CLAIM_TIMEOUT_MS;
    room.phase = 'CLAIM_WINDOW';
    room.claimState = {
      discarderSeat: seat.seat,
      tile,
      eligible,
      submitted: new Map(),
      deadlineMs,
      isDealerFirstDiscard,
      isLastTile,
    };
    room.actionSeq += 1;
    touchActivity(room);

    const expectedSeq = room.actionSeq;
    room.timer = scheduleTimeout(() => {
      if (!rooms.has(room.code) || room.actionSeq !== expectedSeq || room.phase !== 'CLAIM_WINDOW') {
        return;
      }
      room.timer = null;
      handleClaimTimeout(room);
    }, CLAIM_TIMEOUT_MS);

    scheduleBotClaimsForWindow(room, expectedSeq);
    return { ok: true };
  }

  function advanceAfterNoClaim(room, discarderSeat) {
    clearRoomTimers(room);
    room.claimState = null;
    room.isKongReplacement = false;

    if (playableWallCount(room) <= 0) {
      finishExhaustiveDraw(room);
      return;
    }

    const nextSeatIdx = (discarderSeat + 1) % 4;
    const nextSeat = room.seats[nextSeatIdx];
    room.activeSeat = nextSeatIdx;
    const drawn = drawIntoHand(room, nextSeat, false);
    if (!drawn) {
      finishExhaustiveDraw(room);
      return;
    }
    room.phase = 'AWAIT_DISCARD';
    room.actionSeq += 1;
    touchActivity(room);
    scheduleBotTurnIfNeeded(room);
  }

  function findBestSubmittedClaim(claimState) {
    let best = null;
    for (const [seatIdx, choice] of claimState.submitted.entries()) {
      if (choice.type === 'pass') continue;
      const candidate = { seat: seatIdx, type: choice.type, winRank: choice.winRank || 0, choice };
      if (!best || compareClaims(candidate, best, claimState.discarderSeat) < 0) {
        best = candidate;
      }
    }
    return best;
  }

  function canPendingSeatBeat(claimState, best) {
    for (const [seatIdx, claims] of claimState.eligible.entries()) {
      if (claimState.submitted.has(seatIdx)) continue;
      if (
        claims.canWin &&
        compareClaims({ seat: seatIdx, type: 'win', winRank: claims.winRank || 0 }, best, claimState.discarderSeat) < 0
      ) {
        return true;
      }
      if (claims.kongOption && compareClaims({ seat: seatIdx, type: 'kong' }, best, claimState.discarderSeat) < 0) {
        return true;
      }
      if (claims.canPong && compareClaims({ seat: seatIdx, type: 'pong' }, best, claimState.discarderSeat) < 0) {
        return true;
      }
      if (
        claims.chiOptions.length > 0 &&
        compareClaims({ seat: seatIdx, type: 'chi' }, best, claimState.discarderSeat) < 0
      ) {
        return true;
      }
    }
    return false;
  }

  function maybeResolveClaims(room) {
    const claimState = room.claimState;
    if (!claimState) return false;

    const allSubmitted = claimState.submitted.size >= claimState.eligible.size;
    const best = findBestSubmittedClaim(claimState);

    if (!allSubmitted && (!best || canPendingSeatBeat(claimState, best))) {
      return false;
    }

    if (!best) {
      advanceAfterNoClaim(room, claimState.discarderSeat);
      return true;
    }

    resolveWinningClaim(room, best);
    return true;
  }

  function resolveWinningClaim(room, best) {
    const claimState = room.claimState;
    const discarderSeatIdx = claimState.discarderSeat;
    const discarder = room.seats[discarderSeatIdx];
    const claimant = room.seats[best.seat];
    const discardedTile = claimState.tile;
    const wasEarthly = Boolean(claimState.isDealerFirstDiscard && best.seat !== room.dealerSeat);
    const wasLastTile = Boolean(claimState.isLastTile);

    clearRoomTimers(room);
    room.claimState = null;

    if (best.type === 'win') {
      room.isKongReplacement = false;
      room.phase = 'ROUND_END';
      const isFuzhouQiangjin = Boolean(isFuzhouRoom(room) && best.choice.isQiangjin && room.jinTile);
      if (isFuzhouQiangjin) {
        const winningHand = sortTiles([...claimant.hand, room.jinTile]);
        claimant.hand = winningHand;
        claimant.drawnTileId = room.jinTile.id;
        room.jinRobbed = true;
        const result = {
          type: 'self_draw',
          winnerSeat: best.seat,
          discarderSeat: null,
          winningTile: cloneTile(room.jinTile),
          winningHand: winningHand.map(cloneTile),
          winningMelds: claimant.openMelds.map(cloneMeld),
        };
        applyFuzhouWinResult(room, result, {
          winnerSeat: best.seat,
          discarderSeat: null,
          winType: 'self_draw',
          closedTiles: winningHand,
          openMelds: claimant.openMelds,
          isTianhu: false,
          isQiangjin: true,
        });
        room.roundResult = result;
        recordEvent(room, 'win', best.seat);
        room.actionSeq += 1;
        touchActivity(room);
        return;
      }

      const winningHand = sortTiles([...claimant.hand, discardedTile]);
      const result = {
        type: 'discard_win',
        winnerSeat: best.seat,
        discarderSeat: discarderSeatIdx,
        winningTile: cloneTile(discardedTile),
        winningHand: winningHand.map(cloneTile),
        winningMelds: claimant.openMelds.map(cloneMeld),
      };

      if (isHkRoom(room)) {
        applyHkWinResult(room, result, {
          winnerSeat: best.seat,
          discarderSeat: discarderSeatIdx,
          winType: 'discard_win',
          winningTile: discardedTile,
          closedTiles: winningHand,
          openMelds: claimant.openMelds,
          isFirstTurn: wasEarthly,
          isKongReplacement: false,
          isLastTile: wasLastTile,
        });
      } else if (isFuzhouRoom(room)) {
        applyFuzhouWinResult(room, result, {
          winnerSeat: best.seat,
          discarderSeat: discarderSeatIdx,
          winType: 'discard_win',
          closedTiles: winningHand,
          openMelds: claimant.openMelds,
          isTianhu: false,
          isQiangjin: false,
        });
      }

      room.roundResult = result;
      recordEvent(room, 'win', best.seat);
      room.actionSeq += 1;
      touchActivity(room);
      return;
    }

    if (best.type === 'kong' && isFuzhouRoom(room) && playableWallCount(room) < 2) {
      advanceAfterNoClaim(room, discarderSeatIdx);
      return;
    }

    removeDiscardById(discarder, discardedTile.id);
    room.lastDiscard = null;
    room.meldCount += 1;

    if (best.type === 'kong') {
      const removed = removeTilesFromHandByIds(claimant, best.choice.tileIds);
      claimant.openMelds.push({
        type: 'kong',
        kongKind: 'discard',
        fromSeat: discarderSeatIdx,
        tiles: sortTiles([...removed, discardedTile]),
      });
      room.activeSeat = best.seat;
      recordEvent(room, 'kong', best.seat);

      const replacement = drawIntoHand(room, claimant, true);
      if (!replacement) {
        finishExhaustiveDraw(room);
        return;
      }

      room.isKongReplacement = true;
      room.phase = 'AWAIT_DISCARD';
      room.actionSeq += 1;
      touchActivity(room);
      scheduleBotTurnIfNeeded(room);
      return;
    }

    if (best.type === 'pong') {
      const matchingIds = claimant.hand
        .filter((t) => t.index === discardedTile.index)
        .slice(0, 2)
        .map((t) => t.id);
      const removed = removeTilesFromHandByIds(claimant, matchingIds);
      claimant.openMelds.push({
        type: 'pong',
        fromSeat: discarderSeatIdx,
        tiles: sortTiles([...removed, discardedTile]),
      });
      claimant.drawnTileId = null;
      room.isKongReplacement = false;
      room.activeSeat = best.seat;
      recordEvent(room, 'pong', best.seat);
      room.phase = 'AWAIT_DISCARD';
      room.actionSeq += 1;
      touchActivity(room);
      scheduleBotTurnIfNeeded(room);
      return;
    }

    if (best.type === 'chi') {
      const removed = removeTilesFromHandByIds(claimant, best.choice.tileIds);
      claimant.openMelds.push({
        type: 'chi',
        fromSeat: discarderSeatIdx,
        tiles: sortTiles([...removed, discardedTile]),
      });
      claimant.drawnTileId = null;
      room.isKongReplacement = false;
      room.activeSeat = best.seat;
      recordEvent(room, 'chi', best.seat);
      room.phase = 'AWAIT_DISCARD';
      room.actionSeq += 1;
      touchActivity(room);
      scheduleBotTurnIfNeeded(room);
    }
  }

  function handleClaimTimeout(room) {
    const claimState = room.claimState;
    if (!claimState) return;
    for (const seatIdx of claimState.eligible.keys()) {
      if (!claimState.submitted.has(seatIdx)) {
        claimState.submitted.set(seatIdx, { type: 'pass' });
      }
    }
    maybeResolveClaims(room);
    onStateChange(room);
  }

  function scheduleBotClaim(room, expectedSeq, seatIdx) {
    const delay = botDelayMs();
    const handle = scheduleTimeout(() => {
      if (
        !rooms.has(room.code) ||
        room.actionSeq !== expectedSeq ||
        room.phase !== 'CLAIM_WINDOW' ||
        !room.claimState
      ) {
        return;
      }
      const seat = room.seats[seatIdx];
      if (!seat || !seat.isBot) return;
      const claims = room.claimState.eligible.get(seatIdx);
      if (!claims || room.claimState.submitted.has(seatIdx)) return;

      const ctx = buildRulesContext(room, seatIdx, {
        winType: 'discard_win',
        isLastTile: room.claimState.isLastTile,
        isFirstTurn: Boolean(room.claimState.isDealerFirstDiscard && seatIdx !== room.dealerSeat),
      });
      const decision = chooseClaim({
        handTiles: seat.hand,
        openMelds: seat.openMelds,
        claims,
        discardedTile: room.claimState.tile,
        visibleCounts: computeVisibleCounts(room),
        ctx,
      });
      const validated = validateAndNormalizeClaimDecision(claims, decision);
      room.claimState.submitted.set(seatIdx, validated);
      touchActivity(room);
      maybeResolveClaims(room);
      onStateChange(room);
    }, delay);
    room.botTimers.push(handle);
  }

  function scheduleBotClaimsForWindow(room, expectedSeq) {
    if (!room.claimState) return;
    for (const seatIdx of room.claimState.eligible.keys()) {
      const seat = room.seats[seatIdx];
      if (seat && seat.isBot && !room.claimState.submitted.has(seatIdx)) {
        scheduleBotClaim(room, expectedSeq, seatIdx);
      }
    }
  }

  function validateAndNormalizeClaimDecision(claims, decision) {
    if (!decision || typeof decision !== 'object') return { type: 'pass' };
    if (decision.type === 'win' && claims.canWin) {
      return {
        type: 'win',
        winRank: claims.winRank || 0,
        isQiangjin: Boolean(claims.isQiangjin),
      };
    }
    if (decision.type === 'kong' && claims.kongOption) {
      return {
        type: 'kong',
        index: claims.kongOption.index,
        tileIds: claims.kongOption.tileIds.slice(),
      };
    }
    if (decision.type === 'pong' && claims.canPong) {
      return { type: 'pong' };
    }
    if (decision.type === 'chi' && claims.chiOptions.length > 0) {
      const match = Array.isArray(decision.tileIds)
        ? claims.chiOptions.find((opt) => sameIdSet(opt.tileIds, decision.tileIds))
        : null;
      const chosen = match || claims.chiOptions[0];
      return { type: 'chi', tileIds: chosen.tileIds.slice() };
    }
    return { type: 'pass' };
  }

  function scheduleBotTurnIfNeeded(room) {
    if (room.phase !== 'AWAIT_DISCARD') return;
    const active = room.seats[room.activeSeat];
    if (!active || !active.isBot) return;

    const expectedSeq = room.actionSeq;
    const delay = botDelayMs();
    room.timer = scheduleTimeout(() => {
      if (!rooms.has(room.code) || room.actionSeq !== expectedSeq || room.phase !== 'AWAIT_DISCARD') {
        return;
      }
      room.timer = null;
      const seat = room.seats[room.activeSeat];
      if (!seat || !seat.isBot) return;

      const isFirstTurn =
        room.discardCount === 0 && room.meldCount === 0 && !room.isKongReplacement && seat.seat === room.dealerSeat;
      const drawnTile =
        seat.hand.find((t) => t.id === seat.drawnTileId) ||
        seat.hand[seat.hand.length - 1] ||
        null;
      const isFirstDrawForSeat =
        !isFirstTurn && seat.discards.length === 0 && room.meldCount === 0 && !room.isKongReplacement;
      const wallRem = playableWallCount(room);
      const ctx = buildRulesContext(room, seat.seat, {
        winType: 'self_draw',
        isLastTile: wallRem <= 0,
        isKongReplacement: room.isKongReplacement,
        isFirstTurn,
        isFirstDrawForSeat,
        winningTile: drawnTile,
      });
      const selfActions = getSelfActions({
        handTiles: seat.hand,
        openMelds: seat.openMelds,
        wallRemaining: wallRem,
        ctx,
      });
      const selfChoice = chooseSelfAction({
        handTiles: seat.hand,
        openMelds: seat.openMelds,
        selfActions,
        ctx,
      });

      if (selfChoice && selfChoice.type === 'win' && selfActions.canWin) {
        finishSelfDrawWin(room, seat, {
          isDealerQiangjin: Boolean(selfActions.isDealerQiangjin),
        });
        onStateChange(room);
        return;
      }

      if (selfChoice && selfChoice.type === 'kong' && selfActions.kongOptions.length > 0) {
        const matchedKong = matchSelfKongOption(
          selfActions.kongOptions,
          selfChoice.index,
          selfChoice.tileIds
        );
        if (matchedKong) {
          executeSelfKong(room, seat, matchedKong);
          onStateChange(room);
          return;
        }
      }

      const visibleCounts = computeVisibleCounts(room);
      let tileId = chooseDiscard({
        handTiles: seat.hand,
        openMelds: seat.openMelds,
        visibleCounts,
        ctx,
      });
      if (!seat.hand.some((t) => t.id === tileId)) {
        tileId = seat.hand[seat.hand.length - 1].id;
      }
      executeDiscard(room, seat, tileId);
      onStateChange(room);
    }, delay);
  }

  function matchSelfKongOption(kongOptions, tileIndex, tileIds) {
    let candidates = kongOptions;
    if (tileIndex !== undefined) {
      candidates = candidates.filter((opt) => opt.index === tileIndex);
    }
    if (tileIds !== undefined) {
      candidates = candidates.filter((opt) => sameIdSet(opt.tileIds, tileIds));
    }
    if (candidates.length === 1) return candidates[0];
    return null;
  }

  function startNewRound(room, { isNewMatch = false } = {}) {
    clearRoomTimers(room);
    const hk = isHkRoom(room);
    const fuzhou = isFuzhouRoom(room);
    const expectedLen = fuzhou ? TOTAL_TILES_FUZHOU : (hk ? TOTAL_TILES_HK : TOTAL_TILES);
    const deck = deckFactory({ ...room.config });
    if (!Array.isArray(deck) || deck.length !== expectedLen) {
      return err('INVALID_STATE', `Deck must contain exactly ${expectedLen} tiles.`);
    }

    room.wall = deck.map(cloneTile);
    if (hk || fuzhou) {
      if (isNewMatch) {
        room.dealerSeat = 0;
        room.roundWind = 0;
        room.roundNumber = 1;
        room.lianzhuangCount = 0;
        room.matchComplete = false;
        room.advanceOnPlayAgain = false;
        room.incrementLianzhuangOnPlayAgain = false;
        const startPts = fuzhou ? FUZHOU_STARTING_POINTS : STARTING_POINTS;
        for (const s of room.seats) {
          s.score = startPts;
        }
      }
    } else {
      room.dealerSeat = randInt(0, 4);
      room.roundWind = 0;
      room.roundNumber = 1;
      room.lianzhuangCount = 0;
      room.matchComplete = false;
      room.advanceOnPlayAgain = false;
      room.incrementLianzhuangOnPlayAgain = false;
      for (const s of room.seats) {
        s.score = null;
      }
    }

    room.activeSeat = room.dealerSeat;
    room.lastDiscard = null;
    room.lastEvent = null;
    room.claimState = null;
    room.roundResult = null;
    room.isKongReplacement = false;
    room.discardCount = 0;
    room.meldCount = 0;
    room.jinTile = null;
    room.jinRobbed = false;
    room.incrementLianzhuangOnPlayAgain = false;

    for (const s of room.seats) {
      s.hand = [];
      s.drawnTileId = null;
      s.openMelds = [];
      s.discards = [];
      s.flowers = [];
      s.discardedJin = false;
    }

    const dealCount = fuzhou ? FUZHOU_HAND_SIZE : 13;
    for (let i = 0; i < dealCount; i += 1) {
      for (let offset = 0; offset < 4; offset += 1) {
        const seatIdx = (room.dealerSeat + offset) % 4;
        const tile = room.wall.shift();
        room.seats[seatIdx].hand.push(tile);
      }
    }

    if (fuzhou) {
      // Replace all honors & flowers/seasons in initial 16-tile hands starting from dealer.
      for (let offset = 0; offset < 4; offset += 1) {
        const seat = room.seats[(room.dealerSeat + offset) % 4];
        const kept = [];
        let bonusCount = 0;
        for (const tile of seat.hand) {
          if (isFuzhouBonusTile(tile)) {
            seat.flowers.push(tile);
            bonusCount += 1;
          } else {
            kept.push(tile);
          }
        }
        seat.hand = kept;
        for (let b = 0; b < bonusCount; b += 1) {
          let rep = null;
          while (room.wall.length > 0) {
            const candidate = room.wall.pop();
            if (isFuzhouBonusTile(candidate)) {
              seat.flowers.push(candidate);
              continue;
            }
            rep = candidate;
            break;
          }
          if (!rep) {
            finishExhaustiveDraw(room);
            return { ok: true };
          }
          seat.hand.push(rep);
        }
      }

      // Open the Jin (開金): flip from tail; any bonus tiles flipped go to dealer.
      const dealerSeatObj = room.seats[room.dealerSeat];
      while (room.wall.length > 0) {
        const flipped = room.wall.pop();
        if (isFuzhouBonusTile(flipped)) {
          dealerSeatObj.flowers.push(flipped);
          continue;
        }
        room.jinTile = flipped;
        break;
      }
      if (!room.jinTile) {
        finishExhaustiveDraw(room);
        return { ok: true };
      }
    } else if (hk) {
      // Replace any bonus tiles in each initial 13-tile hand starting from dealer.
      for (let offset = 0; offset < 4; offset += 1) {
        const seat = room.seats[(room.dealerSeat + offset) % 4];
        const kept = [];
        let bonusCount = 0;
        for (const tile of seat.hand) {
          if (isBonusTile(tile)) {
            seat.flowers.push(tile);
            bonusCount += 1;
          } else {
            kept.push(tile);
          }
        }
        seat.hand = kept;
        for (let b = 0; b < bonusCount; b += 1) {
          const rep = drawPlayableTile(room, seat, true);
          if (!rep) {
            finishExhaustiveDraw(room);
            return { ok: true };
          }
          seat.hand.push(rep);
        }
      }
    }

    for (const s of room.seats) {
      s.hand = sortTiles(s.hand);
    }

    const dealer = room.seats[room.dealerSeat];
    const drawn = drawIntoHand(room, dealer, false);
    if (!drawn) {
      finishExhaustiveDraw(room);
      return { ok: true };
    }

    room.phase = 'AWAIT_DISCARD';
    room.actionSeq += 1;
    touchActivity(room);
    scheduleBotTurnIfNeeded(room);
    return { ok: true };
  }

  function computeAvailableActionsForSeat(room, seatIndex) {
    const seat = room.seats[seatIndex];
    if (!seat) return createEmptyActions();

    if (room.phase === 'AWAIT_DISCARD' && room.activeSeat === seatIndex) {
      const isFirstTurn =
        room.discardCount === 0 && room.meldCount === 0 && !room.isKongReplacement && seatIndex === room.dealerSeat;
      const drawnTile =
        seat.hand.find((t) => t.id === seat.drawnTileId) ||
        seat.hand[seat.hand.length - 1] ||
        null;
      const isFirstDrawForSeat =
        !isFirstTurn && seat.discards.length === 0 && room.meldCount === 0 && !room.isKongReplacement;
      const wallRem = playableWallCount(room);
      const ctx = buildRulesContext(room, seatIndex, {
        winType: 'self_draw',
        isLastTile: wallRem <= 0,
        isKongReplacement: room.isKongReplacement,
        isFirstTurn,
        isFirstDrawForSeat,
        winningTile: drawnTile,
      });
      const self = getSelfActions({
        handTiles: seat.hand,
        openMelds: seat.openMelds,
        wallRemaining: wallRem,
        ctx,
      });
      return {
        canWin: Boolean(self.canWin),
        winKind: self.winKind || null,
        canPong: false,
        canPass: false,
        kongOptions: self.kongOptions.map(cloneKongOption),
        chiOptions: [],
      };
    }

    if (
      room.phase === 'CLAIM_WINDOW' &&
      room.claimState &&
      room.claimState.eligible.has(seatIndex) &&
      !room.claimState.submitted.has(seatIndex)
    ) {
      const claims = room.claimState.eligible.get(seatIndex);
      return {
        canWin: Boolean(claims.canWin),
        winKind: claims.winKind || (claims.isQiangjin ? 'qiangjin' : null),
        canPong: Boolean(claims.canPong),
        canPass: true,
        kongOptions: claims.kongOption ? [cloneKongOption(claims.kongOption)] : [],
        chiOptions: claims.chiOptions.map(cloneChiOption),
      };
    }

    return createEmptyActions();
  }

  function buildSnapshotForSeat(room, seatIndex) {
    const mySeat = isValidSeat(seatIndex) ? room.seats[seatIndex] : null;
    const hk = isHkRoom(room);
    const fuzhou = isFuzhouRoom(room);
    const scored = hk || fuzhou;
    const reservedWallCount = fuzhou
      ? computeReservedWallCount(room.seats, Boolean(room.jinTile))
      : 0;
    return {
      roomCode: room.code,
      phase: room.phase,
      actionSeq: room.actionSeq,
      config: { ...room.config },
      match: {
        roundWind: hk ? ROUND_WIND_LABELS[room.roundWind] : null,
        roundNumber: hk ? room.roundNumber : null,
        dealerSeat: room.dealerSeat,
        matchComplete: hk ? Boolean(room.matchComplete) : false,
        lianzhuangCount: fuzhou ? (room.lianzhuangCount || 0) : 0,
      },
      fuzhou: fuzhou
        ? {
            jinTile: room.jinTile ? cloneTile(room.jinTile) : null,
            jinIndex: room.jinTile ? room.jinTile.index : -1,
            jinRobbed: Boolean(room.jinRobbed),
            reservedWallCount,
            lianzhuangCount: room.lianzhuangCount || 0,
          }
        : null,
      mySeat: seatIndex,
      isHost: isHostSeat(room, mySeat),
      dealerSeat: room.dealerSeat,
      activeSeat: room.activeSeat,
      wallCount: playableWallCount(room),
      claimDeadlineMs:
        room.phase === 'CLAIM_WINDOW' && room.claimState ? room.claimState.deadlineMs : null,
      serverNowMs: now(),
      lastDiscard: room.lastDiscard
        ? { seat: room.lastDiscard.seat, tile: cloneTile(room.lastDiscard.tile) }
        : null,
      lastEvent: room.lastEvent ? { ...room.lastEvent } : null,
      seats: room.seats.map((s, idx) => {
        const seatWind = seatWindOf(room, idx);
        if (!s) {
          return {
            seat: idx,
            occupied: false,
            name: null,
            isBot: false,
            isHost: false,
            connected: false,
            handCount: 0,
            openMelds: [],
            discards: [],
            seatWind,
            score: scored ? (fuzhou ? FUZHOU_STARTING_POINTS : STARTING_POINTS) : null,
            flowers: [],
            discardedJin: false,
          };
        }
        return {
          seat: s.seat,
          occupied: true,
          name: s.name,
          isBot: s.isBot,
          isHost: isHostSeat(room, s),
          connected: s.connected,
          handCount: s.hand.length,
          openMelds: s.openMelds.map(cloneMeld),
          discards: s.discards.map(cloneTile),
          seatWind,
          score: scored ? s.score : null,
          flowers: s.flowers.map(cloneTile),
          discardedJin: fuzhou ? Boolean(s.discardedJin) : false,
        };
      }),
      hand: mySeat ? sortTiles(mySeat.hand).map(cloneTile) : [],
      drawnTileId: mySeat ? mySeat.drawnTileId : null,
      availableActions: computeAvailableActionsForSeat(room, seatIndex),
      hkLiveFan:
        hk && mySeat && room.phase !== 'LOBBY'
          ? evaluateLiveHkFan({
              closedTiles: mySeat.hand,
              openMelds: mySeat.openMelds,
              flowers: mySeat.flowers,
              seatWind: seatWindOf(room, seatIndex),
              roundWind: room.roundWind,
              minFan: room.config.minFan,
              maxFan: room.config.maxFan,
            })
          : null,
      fuzhouLive:
        fuzhou && mySeat && room.phase !== 'LOBBY'
          ? evaluateLiveFuzhouStatus({
              closedTiles: mySeat.hand,
              openMelds: mySeat.openMelds,
              flowers: mySeat.flowers,
              jinIndex: room.jinTile ? room.jinTile.index : -1,
              isDealer: seatIndex === room.dealerSeat,
              lianzhuangCount: room.lianzhuangCount || 0,
              hasDiscardedJin: Boolean(mySeat.discardedJin),
              reservedWallCount,
            })
          : null,
      claimSubmitted: Boolean(
        room.phase === 'CLAIM_WINDOW' &&
        room.claimState &&
        room.claimState.submitted.has(seatIndex)
      ),
      roundResult: room.roundResult ? cloneRoundResult(room.roundResult) : null,
    };
  }

  function createRoom({ socketId, displayName }) {
    if (typeof socketId !== 'string' || socketId.length === 0) {
      return err('INVALID_INPUT', 'Missing socket identifier.');
    }
    if (socketToRoom.has(socketId)) {
      return err('ALREADY_IN_ROOM', 'Leave your current room before creating another.');
    }
    const name = normalizeDisplayName(displayName);
    if (!name) {
      return err('INVALID_NAME', 'Display name must be 1 to 20 characters.');
    }
    if (rooms.size >= MAX_ROOMS) {
      return err('ROOM_LIMIT_REACHED', 'Maximum active room limit reached. Try again later.');
    }

    const code = generateRoomCode();
    if (!code) {
      return err('ROOM_LIMIT_REACHED', 'Could not allocate a unique room code.');
    }

    const token = generateToken();
    const createdAt = now();
    const room = {
      code,
      phase: 'LOBBY',
      actionSeq: 0,
      config: { ...DEFAULT_ROOM_CONFIG },
      rulesId: DEFAULT_ROOM_CONFIG.variant,
      hostToken: token,
      dealerSeat: 0,
      roundWind: 0,
      roundNumber: 1,
      lianzhuangCount: 0,
      matchComplete: false,
      advanceOnPlayAgain: false,
      incrementLianzhuangOnPlayAgain: false,
      isKongReplacement: false,
      discardCount: 0,
      meldCount: 0,
      jinTile: null,
      jinRobbed: false,
      activeSeat: 0,
      wall: [],
      seats: [
        {
          seat: 0,
          name,
          isBot: false,
          token,
          socketId,
          connected: true,
          hand: [],
          drawnTileId: null,
          openMelds: [],
          discards: [],
          flowers: [],
          discardedJin: false,
          score: null,
        },
        null,
        null,
        null,
      ],
      lastDiscard: null,
      lastEvent: null,
      eventSeq: 0,
      claimState: null,
      roundResult: null,
      timer: null,
      botTimers: [],
      createdAt,
      lastActivityAt: createdAt,
      noHumansSince: null,
    };

    rooms.set(code, room);
    socketToRoom.set(socketId, code);

    return {
      ok: true,
      roomCode: code,
      seat: 0,
      playerToken: token,
      room,
    };
  }

  function joinRoom({ socketId, roomCode, displayName, playerToken }) {
    if (typeof socketId !== 'string' || socketId.length === 0) {
      return err('INVALID_INPUT', 'Missing socket identifier.');
    }
    const code = normalizeRoomCode(roomCode);
    if (!code) {
      return err('INVALID_ROOM_CODE', 'Enter a valid room code.');
    }
    const room = rooms.get(code);
    if (!room) {
      return err('ROOM_NOT_FOUND', 'Room not found.');
    }

    if (typeof playerToken === 'string' && playerToken.length > 0) {
      const existing = room.seats.find((s) => s && !s.isBot && s.token === playerToken);
      if (existing) {
        const previousRoomCode = socketToRoom.get(socketId);
        if (previousRoomCode && previousRoomCode !== code) {
          return err('ALREADY_IN_ROOM', 'Leave your current room before joining another.');
        }
        const supersededSocketId =
          existing.socketId && existing.socketId !== socketId ? existing.socketId : null;
        if (supersededSocketId) {
          socketToRoom.delete(supersededSocketId);
        }
        existing.socketId = socketId;
        existing.connected = true;
        socketToRoom.set(socketId, code);
        updateNoHumansSince(room);
        touchActivity(room);
        return {
          ok: true,
          roomCode: code,
          seat: existing.seat,
          playerToken: existing.token,
          reconnected: true,
          supersededSocketId,
          room,
        };
      }
    }

    if (socketToRoom.has(socketId)) {
      return err('ALREADY_IN_ROOM', 'Leave your current room before joining another.');
    }

    const name = normalizeDisplayName(displayName);
    if (!name) {
      return err('INVALID_NAME', 'Display name must be 1 to 20 characters.');
    }

    if (room.phase !== 'LOBBY') {
      return err('GAME_IN_PROGRESS', 'Game is already in progress.');
    }

    const emptyIdx = room.seats.findIndex((s) => s === null);
    if (emptyIdx === -1) {
      return err('ROOM_FULL', 'Room is full.');
    }

    const token = generateToken();
    room.seats[emptyIdx] = {
      seat: emptyIdx,
      name,
      isBot: false,
      token,
      socketId,
      connected: true,
      hand: [],
      drawnTileId: null,
      openMelds: [],
      discards: [],
      flowers: [],
      discardedJin: false,
      score: isScoredRoom(room) ? (isFuzhouRoom(room) ? FUZHOU_STARTING_POINTS : STARTING_POINTS) : null,
    };
    socketToRoom.set(socketId, code);
    updateNoHumansSince(room);
    touchActivity(room);

    return {
      ok: true,
      roomCode: code,
      seat: emptyIdx,
      playerToken: token,
      reconnected: false,
      supersededSocketId: null,
      room,
    };
  }

  function setRoomConfig({ socketId, variant, minFan, maxFan }) {
    const ctx = getRoomAndSeatBySocket(socketId);
    if (!ctx) return err('NOT_IN_ROOM', 'You are not in a room.');
    const { room, seat: caller } = ctx;
    if (!isHostSeat(room, caller)) return err('NOT_HOST', 'Only the host can change room rules.');
    if (room.phase !== 'LOBBY') return err('INVALID_PHASE', 'Rules can only be changed in the lobby.');

    const nextVariant = variant !== undefined ? variant : room.config.variant;
    if (typeof nextVariant !== 'string' || !VALID_VARIANT_SET.has(nextVariant)) {
      return err('INVALID_CONFIG', 'Unsupported game variant.');
    }

    const nextMinFan = minFan !== undefined ? minFan : room.config.minFan;
    if (!Number.isInteger(nextMinFan) || !VALID_MIN_FAN_SET.has(nextMinFan)) {
      return err('INVALID_CONFIG', 'Invalid Min Fan value.');
    }

    const nextMaxFan = maxFan !== undefined ? maxFan : room.config.maxFan;
    if (!Number.isInteger(nextMaxFan) || !VALID_MAX_FAN_SET.has(nextMaxFan)) {
      return err('INVALID_CONFIG', 'Invalid Max Fan Limit value.');
    }

    room.config = {
      variant: nextVariant,
      minFan: nextMinFan,
      maxFan: nextMaxFan,
    };
    room.rulesId = nextVariant;
    for (const s of room.seats) {
      if (!s) continue;
      if (nextVariant === 'hk-old-style') s.score = STARTING_POINTS;
      else if (nextVariant === 'fuzhou') s.score = FUZHOU_STARTING_POINTS;
      else s.score = null;
    }
    touchActivity(room);
    return { ok: true, config: { ...room.config }, room };
  }

  function leaveRoom({ socketId }) {
    const ctx = getRoomAndSeatBySocket(socketId);
    if (!ctx) return err('NOT_IN_ROOM', 'You are not in a room.');
    const { room, seat } = ctx;
    socketToRoom.delete(socketId);

    if (room.phase === 'LOBBY') {
      const leavingToken = seat.token;
      room.seats[seat.seat] = null;

      const remainingHumans = room.seats.filter((s) => s && !s.isBot);
      if (remainingHumans.length === 0) {
        clearRoomTimers(room);
        rooms.delete(room.code);
        return { ok: true, roomCode: room.code, deleted: true, room: null };
      }

      if (room.hostToken === leavingToken) {
        const connectedHumans = remainingHumans.filter((s) => s.connected);
        const nextHost = connectedHumans.length > 0 ? connectedHumans[0] : remainingHumans[0];
        room.hostToken = nextHost.token;
      }

      updateNoHumansSince(room);
      touchActivity(room);
      return { ok: true, roomCode: room.code, deleted: false, room };
    }

    seat.socketId = null;
    seat.connected = false;
    updateNoHumansSince(room);
    touchActivity(room);
    return { ok: true, roomCode: room.code, deleted: false, room };
  }

  function handleDisconnect(socketId) {
    if (typeof socketId !== 'string' || socketId.length === 0) return null;
    const roomCode = socketToRoom.get(socketId);
    if (!roomCode) return null;
    socketToRoom.delete(socketId);

    const room = rooms.get(roomCode);
    if (!room) return null;

    const seat = findSeatBySocket(room, socketId);
    if (!seat) {
      return null;
    }

    seat.socketId = null;
    seat.connected = false;
    updateNoHumansSince(room);
    touchActivity(room);
    return room;
  }

  function addBot({ socketId, seat }) {
    const ctx = getRoomAndSeatBySocket(socketId);
    if (!ctx) return err('NOT_IN_ROOM', 'You are not in a room.');
    const { room, seat: caller } = ctx;
    if (!isHostSeat(room, caller)) return err('NOT_HOST', 'Only the host can add bots.');
    if (room.phase !== 'LOBBY') return err('INVALID_PHASE', 'Bots can only be added in the lobby.');
    if (!isValidSeat(seat)) return err('INVALID_SEAT', 'Seat must be between 0 and 3.');
    if (room.seats[seat] !== null) return err('SEAT_OCCUPIED', 'Seat is already occupied.');

    room.seats[seat] = {
      seat,
      name: DEFAULT_BOT_NAMES[seat],
      isBot: true,
      token: null,
      socketId: null,
      connected: true,
      hand: [],
      drawnTileId: null,
      openMelds: [],
      discards: [],
      flowers: [],
      discardedJin: false,
      score: isScoredRoom(room) ? (isFuzhouRoom(room) ? FUZHOU_STARTING_POINTS : STARTING_POINTS) : null,
    };
    touchActivity(room);
    return { ok: true, room };
  }

  function removeBot({ socketId, seat }) {
    const ctx = getRoomAndSeatBySocket(socketId);
    if (!ctx) return err('NOT_IN_ROOM', 'You are not in a room.');
    const { room, seat: caller } = ctx;
    if (!isHostSeat(room, caller)) return err('NOT_HOST', 'Only the host can remove bots.');
    if (room.phase !== 'LOBBY') return err('INVALID_PHASE', 'Bots can only be removed in the lobby.');
    if (!isValidSeat(seat)) return err('INVALID_SEAT', 'Seat must be between 0 and 3.');
    const target = room.seats[seat];
    if (!target) return err('SEAT_EMPTY', 'Seat is already empty.');
    if (!target.isBot) return err('NOT_BOT', 'Seat is occupied by a human player.');

    clearRoomTimers(room);
    room.seats[seat] = null;
    touchActivity(room);
    return { ok: true, room };
  }

  function replaceWithBot({ socketId, seat }) {
    const ctx = getRoomAndSeatBySocket(socketId);
    if (!ctx) return err('NOT_IN_ROOM', 'You are not in a room.');
    const { room, seat: caller } = ctx;
    if (!isHostSeat(room, caller)) return err('NOT_HOST', 'Only the host can replace disconnected players.');
    if (room.phase !== 'AWAIT_DISCARD' && room.phase !== 'CLAIM_WINDOW') {
      return err('INVALID_PHASE', 'Replace with Bot is only available during an active game.');
    }
    if (!isValidSeat(seat)) return err('INVALID_SEAT', 'Seat must be between 0 and 3.');
    const target = room.seats[seat];
    if (!target) return err('SEAT_EMPTY', 'Seat is empty.');
    if (target.isBot) return err('NOT_HUMAN', 'Seat is already a bot.');
    if (target.connected) return err('SEAT_CONNECTED', 'Player is still connected.');

    if (target.socketId) {
      socketToRoom.delete(target.socketId);
    }
    target.isBot = true;
    target.token = null;
    target.socketId = null;
    target.connected = true;

    clearRoomTimers(room);
    touchActivity(room);

    if (room.phase === 'AWAIT_DISCARD') {
      scheduleBotTurnIfNeeded(room);
    } else if (room.phase === 'CLAIM_WINDOW' && room.claimState) {
      const expectedSeq = room.actionSeq;
      const remainingMs = Math.max(0, room.claimState.deadlineMs - now());
      room.timer = scheduleTimeout(() => {
        if (!rooms.has(room.code) || room.actionSeq !== expectedSeq || room.phase !== 'CLAIM_WINDOW') {
          return;
        }
        room.timer = null;
        handleClaimTimeout(room);
      }, remainingMs);
      scheduleBotClaimsForWindow(room, expectedSeq);
    }

    return { ok: true, room };
  }

  function startGame({ socketId }) {
    const ctx = getRoomAndSeatBySocket(socketId);
    if (!ctx) return err('NOT_IN_ROOM', 'You are not in a room.');
    const { room, seat: caller } = ctx;
    if (!isHostSeat(room, caller)) return err('NOT_HOST', 'Only the host can start the game.');
    if (room.phase !== 'LOBBY') return err('INVALID_PHASE', 'Game has already started.');
    if (room.seats.some((s) => s === null)) {
      return err('SEATS_NOT_FULL', 'All 4 seats must be filled before starting.');
    }

    const res = startNewRound(room, { isNewMatch: true });
    if (!res.ok) return res;
    return { ok: true, room };
  }

  function playAgain({ socketId }) {
    const ctx = getRoomAndSeatBySocket(socketId);
    if (!ctx) return err('NOT_IN_ROOM', 'You are not in a room.');
    const { room, seat: caller } = ctx;
    if (!isHostSeat(room, caller)) return err('NOT_HOST', 'Only the host can start a new hand.');
    if (room.phase !== 'ROUND_END') {
      return err('INVALID_PHASE', 'Play Again is only available after a round ends.');
    }
    if (isHkRoom(room) && room.matchComplete) {
      return err('INVALID_PHASE', 'Match is complete. Start a new match instead.');
    }
    if (isHkRoom(room) && room.advanceOnPlayAgain) {
      room.dealerSeat = (room.dealerSeat + 1) % 4;
      room.roundNumber += 1;
      if (room.roundNumber > 4) {
        room.roundNumber = 1;
        room.roundWind += 1;
      }
      room.advanceOnPlayAgain = false;
    } else if (isFuzhouRoom(room) && room.advanceOnPlayAgain) {
      room.dealerSeat = (room.dealerSeat + 1) % 4;
      room.lianzhuangCount = 0;
      room.advanceOnPlayAgain = false;
      room.incrementLianzhuangOnPlayAgain = false;
    } else if (isFuzhouRoom(room) && room.incrementLianzhuangOnPlayAgain) {
      room.lianzhuangCount += 1;
      room.incrementLianzhuangOnPlayAgain = false;
    }

    const res = startNewRound(room, { isNewMatch: false });
    if (!res.ok) return res;
    return { ok: true, room };
  }

  function newMatch({ socketId }) {
    const ctx = getRoomAndSeatBySocket(socketId);
    if (!ctx) return err('NOT_IN_ROOM', 'You are not in a room.');
    const { room, seat: caller } = ctx;
    if (!isHostSeat(room, caller)) return err('NOT_HOST', 'Only the host can start a new match.');
    if (room.phase !== 'ROUND_END') {
      return err('INVALID_PHASE', 'New Match is only available after a round ends.');
    }
    const res = startNewRound(room, { isNewMatch: true });
    if (!res.ok) return res;
    return { ok: true, room };
  }

  function returnToLobby({ socketId }) {
    const ctx = getRoomAndSeatBySocket(socketId);
    if (!ctx) return err('NOT_IN_ROOM', 'You are not in a room.');
    const { room, seat: caller } = ctx;
    if (!isHostSeat(room, caller)) return err('NOT_HOST', 'Only the host can return to the lobby.');
    if (room.phase !== 'ROUND_END') {
      return err('INVALID_PHASE', 'Return to Lobby is only available after a round ends.');
    }

    clearRoomTimers(room);
    room.phase = 'LOBBY';
    room.wall = [];
    room.lastDiscard = null;
    room.lastEvent = null;
    room.claimState = null;
    room.roundResult = null;
    room.dealerSeat = 0;
    room.roundWind = 0;
    room.roundNumber = 1;
    room.lianzhuangCount = 0;
    room.matchComplete = false;
    room.advanceOnPlayAgain = false;
    room.incrementLianzhuangOnPlayAgain = false;
    room.isKongReplacement = false;
    room.discardCount = 0;
    room.meldCount = 0;
    room.jinTile = null;
    room.jinRobbed = false;
    for (const s of room.seats) {
      if (!s) continue;
      s.hand = [];
      s.drawnTileId = null;
      s.openMelds = [];
      s.discards = [];
      s.flowers = [];
      s.discardedJin = false;
      s.score = isScoredRoom(room) ? (isFuzhouRoom(room) ? FUZHOU_STARTING_POINTS : STARTING_POINTS) : null;
    }
    room.actionSeq += 1;
    touchActivity(room);
    return { ok: true, room };
  }

  function discard({ socketId, actionSeq, tileId }) {
    const ctx = getRoomAndSeatBySocket(socketId);
    if (!ctx) return err('NOT_IN_ROOM', 'You are not in a room.');
    const { room, seat } = ctx;

    if (!Number.isInteger(actionSeq) || actionSeq !== room.actionSeq) {
      return err('STALE_ACTION', 'Game state has moved on.');
    }
    if (room.phase !== 'AWAIT_DISCARD') {
      return err('INVALID_PHASE', 'Not expecting a discard right now.');
    }
    if (room.activeSeat !== seat.seat) {
      return err('NOT_YOUR_TURN', 'It is not your turn to discard.');
    }
    if (!Number.isInteger(tileId) || tileId < 0 || tileId >= TOTAL_TILES) {
      return err('INVALID_TILE', 'Invalid tile identifier.');
    }

    const res = executeDiscard(room, seat, tileId);
    if (!res.ok) return res;
    return { ok: true, room };
  }

  function action({ socketId, actionSeq, type, tileIndex, tileIds }) {
    const ctx = getRoomAndSeatBySocket(socketId);
    if (!ctx) return err('NOT_IN_ROOM', 'You are not in a room.');
    const { room, seat } = ctx;

    if (!Number.isInteger(actionSeq) || actionSeq !== room.actionSeq) {
      return err('STALE_ACTION', 'Game state has moved on.');
    }
    if (!VALID_ACTION_TYPES.has(type)) {
      return err('INVALID_ACTION', 'Unsupported action type.');
    }

    if (room.phase === 'AWAIT_DISCARD') {
      if (room.activeSeat !== seat.seat) {
        return err('NOT_YOUR_TURN', 'It is not your turn.');
      }
      const isFirstTurn =
        room.discardCount === 0 && room.meldCount === 0 && !room.isKongReplacement && seat.seat === room.dealerSeat;
      const drawnTile =
        seat.hand.find((t) => t.id === seat.drawnTileId) ||
        seat.hand[seat.hand.length - 1] ||
        null;
      const isFirstDrawForSeat =
        !isFirstTurn && seat.discards.length === 0 && room.meldCount === 0 && !room.isKongReplacement;
      const wallRem = playableWallCount(room);
      const rulesCtx = buildRulesContext(room, seat.seat, {
        winType: 'self_draw',
        isLastTile: wallRem <= 0,
        isKongReplacement: room.isKongReplacement,
        isFirstTurn,
        isFirstDrawForSeat,
        winningTile: drawnTile,
      });
      const self = getSelfActions({
        handTiles: seat.hand,
        openMelds: seat.openMelds,
        wallRemaining: wallRem,
        ctx: rulesCtx,
      });

      if (type === 'win') {
        if (!self.canWin) {
          return err('INVALID_ACTION', 'Winning hand not available.');
        }
        finishSelfDrawWin(room, seat, {
          isDealerQiangjin: Boolean(self.isDealerQiangjin),
        });
        return { ok: true, room };
      }

      if (type === 'kong') {
        if (self.kongOptions.length === 0) {
          return err('INVALID_ACTION', 'Kong is not available.');
        }
        const matched = matchSelfKongOption(self.kongOptions, tileIndex, tileIds);
        if (!matched) {
          return err('INVALID_ACTION', 'Invalid Kong selection.');
        }
        const res = executeSelfKong(room, seat, matched);
        if (!res.ok) return res;
        return { ok: true, room };
      }

      return err('INVALID_ACTION', 'Action not allowed during your discard turn.');
    }

    if (room.phase === 'CLAIM_WINDOW' && room.claimState) {
      const claims = room.claimState.eligible.get(seat.seat);
      if (!claims) {
        return err('INVALID_ACTION', 'You have no valid claim for this discard.');
      }
      if (room.claimState.submitted.has(seat.seat)) {
        return err('ALREADY_SUBMITTED', 'You already responded to this claim.');
      }

      let choice = null;
      if (type === 'pass') {
        choice = { type: 'pass' };
      } else if (type === 'win') {
        if (!claims.canWin) return err('INVALID_ACTION', 'Win claim is not available.');
        choice = {
          type: 'win',
          winRank: claims.winRank || 0,
          isQiangjin: Boolean(claims.isQiangjin),
        };
      } else if (type === 'pong') {
        if (!claims.canPong) return err('INVALID_ACTION', 'Pong claim is not available.');
        choice = { type: 'pong' };
      } else if (type === 'kong') {
        if (!claims.kongOption) return err('INVALID_ACTION', 'Kong claim is not available.');
        if (tileIndex !== undefined && tileIndex !== claims.kongOption.index) {
          return err('INVALID_ACTION', 'Kong tile index does not match.');
        }
        if (tileIds !== undefined && !sameIdSet(tileIds, claims.kongOption.tileIds)) {
          return err('INVALID_ACTION', 'Kong tile IDs do not match.');
        }
        choice = {
          type: 'kong',
          index: claims.kongOption.index,
          tileIds: claims.kongOption.tileIds.slice(),
        };
      } else if (type === 'chi') {
        if (claims.chiOptions.length === 0) {
          return err('INVALID_ACTION', 'Chi claim is not available.');
        }
        let matched = null;
        if (tileIds !== undefined) {
          matched = claims.chiOptions.find((opt) => sameIdSet(opt.tileIds, tileIds)) || null;
        } else if (claims.chiOptions.length === 1) {
          matched = claims.chiOptions[0];
        }
        if (!matched) {
          return err('INVALID_ACTION', 'Invalid Chi selection.');
        }
        choice = { type: 'chi', tileIds: matched.tileIds.slice() };
      }

      room.claimState.submitted.set(seat.seat, choice);
      touchActivity(room);
      maybeResolveClaims(room);
      return { ok: true, room };
    }

    return err('INVALID_PHASE', 'Action not allowed in the current phase.');
  }

  function sweepExpiredRooms() {
    const currentNow = now();
    const deletedCodes = [];
    for (const [code, room] of rooms.entries()) {
      const idleExpired = currentNow - room.lastActivityAt >= IDLE_ROOM_TTL_MS;
      const emptyLobbyExpired =
        room.noHumansSince !== null &&
        room.phase === 'LOBBY' &&
        currentNow - room.noHumansSince >= EMPTY_LOBBY_TTL_MS;
      const emptyGameExpired =
        room.noHumansSince !== null &&
        room.phase !== 'LOBBY' &&
        currentNow - room.noHumansSince >= EMPTY_GAME_TTL_MS;

      if (idleExpired || emptyLobbyExpired || emptyGameExpired) {
        clearRoomTimers(room);
        for (const s of room.seats) {
          if (s && s.socketId) {
            socketToRoom.delete(s.socketId);
          }
        }
        rooms.delete(code);
        deletedCodes.push(code);
      }
    }
    return deletedCodes;
  }

  function destroy() {
    for (const room of rooms.values()) {
      clearRoomTimers(room);
    }
    rooms.clear();
    socketToRoom.clear();
  }

  function getRoom(roomCode) {
    const code = normalizeRoomCode(roomCode);
    if (!code) return null;
    return rooms.get(code) || null;
  }

  function getRoomCount() {
    return rooms.size;
  }

  return {
    createRoom,
    joinRoom,
    setRoomConfig,
    leaveRoom,
    handleDisconnect,
    addBot,
    removeBot,
    replaceWithBot,
    startGame,
    playAgain,
    newMatch,
    returnToLobby,
    discard,
    action,
    buildSnapshotForSeat,
    clearRoomTimers,
    sweepExpiredRooms,
    destroy,
    getRoom,
    getRoomCount,
  };
}

module.exports = {
  createEngine,
  CLAIM_TIMEOUT_MS,
  MAX_ROOMS,
  IDLE_ROOM_TTL_MS,
  EMPTY_LOBBY_TTL_MS,
  EMPTY_GAME_TTL_MS,
  ROOM_CODE_CHARS,
};
