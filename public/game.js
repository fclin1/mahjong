'use strict';

(function () {
  const SESSION_KEY = 'mahjong:v1:session';
  const CLAIM_DURATION_MS = 15000;
  const CALLOUT_DURATION_MS = 1200;
  const WINDS = Object.freeze(['E', 'S', 'W', 'N']);
  const WIND_NAMES = Object.freeze(['East', 'South', 'West', 'North']);
  const RELATIVE_SLOTS = Object.freeze([
    { key: 'bottom', offset: 0 },
    { key: 'right', offset: 1 },
    { key: 'top', offset: 2 },
    { key: 'left', offset: 3 },
  ]);

  // DOM helper
  const $ = (id) => document.getElementById(id);

  const el = {
    supersededBanner: $('superseded-banner'),
    supersededText: $('superseded-text'),
    errorBanner: $('error-banner'),
    errorText: $('error-text'),
    errorDismissBtn: $('error-dismiss-btn'),
    noticeBanner: $('notice-banner'),
    noticeText: $('notice-text'),
    noticeDismissBtn: $('notice-dismiss-btn'),

    lobbyView: $('lobby-view'),
    soundToggleLobby: $('sound-toggle-lobby'),
    connPillLobby: $('conn-pill-lobby'),
    lobbyEntry: $('lobby-entry'),
    displayNameInput: $('display-name-input'),
    createRoomBtn: $('create-room-btn'),
    joinRoomForm: $('join-room-form'),
    roomCodeInput: $('room-code-input'),
    joinRoomBtn: $('join-room-btn'),

    lobbyRoom: $('lobby-room'),
    lobbyCopyCodeBtn: $('lobby-copy-code-btn'),
    lobbyRoomCode: $('lobby-room-code'),
    lobbyCopyFeedback: $('lobby-copy-feedback'),
    lobbyLeaveBtn: $('lobby-leave-btn'),
    lobbySeatCount: $('lobby-seat-count'),
    lobbyStatusText: $('lobby-status-text'),
    startGameBtn: $('start-game-btn'),
    lobbySeats: {
      top: $('lobby-seat-top'),
      left: $('lobby-seat-left'),
      right: $('lobby-seat-right'),
      bottom: $('lobby-seat-bottom'),
    },

    tableView: $('table-view'),
    tableCopyCodeBtn: $('table-copy-code-btn'),
    tableRoomCode: $('table-room-code'),
    tableCopyFeedback: $('table-copy-feedback'),
    tablePhaseLabel: $('table-phase-label'),
    connPillTable: $('conn-pill-table'),
    soundToggleTable: $('sound-toggle-table'),
    tableLeaveBtn: $('table-leave-btn'),

    wallCount: $('wall-count'),
    lastDiscardSlot: $('last-discard-slot'),
    claimTimer: $('claim-timer'),
    claimTimerLabel: $('claim-timer-label'),
    claimTimerSeconds: $('claim-timer-seconds'),
    countdownFill: $('countdown-fill'),
    compass: {
      top: $('compass-top'),
      left: $('compass-left'),
      right: $('compass-right'),
      bottom: $('compass-bottom'),
    },

    zones: {
      top: $('zone-top'),
      left: $('zone-left'),
      right: $('zone-right'),
      bottom: $('zone-bottom'),
    },
    headers: {
      top: $('seat-header-top'),
      left: $('seat-header-left'),
      right: $('seat-header-right'),
      bottom: $('seat-header-bottom'),
    },
    backs: {
      top: $('backs-top'),
      left: $('backs-left'),
      right: $('backs-right'),
    },
    melds: {
      top: $('melds-top'),
      left: $('melds-left'),
      right: $('melds-right'),
      bottom: $('melds-bottom'),
    },
    rivers: {
      top: $('river-top'),
      left: $('river-left'),
      right: $('river-right'),
      bottom: $('river-bottom'),
    },
    callouts: {
      top: $('callout-top'),
      left: $('callout-left'),
      right: $('callout-right'),
      bottom: $('callout-bottom'),
    },

    turnStatusHint: $('turn-status-hint'),
    comboPicker: $('combo-picker'),
    pickerTitle: $('picker-title'),
    pickerCancelBtn: $('picker-cancel-btn'),
    pickerOptions: $('picker-options'),

    btnWin: $('btn-win'),
    btnKong: $('btn-kong'),
    btnPong: $('btn-pong'),
    btnChi: $('btn-chi'),
    btnPass: $('btn-pass'),
    myHand: $('my-hand'),

    roundEndModal: $('round-end-modal'),
    roundEndBadge: $('round-end-badge'),
    roundEndTitle: $('round-end-title'),
    roundEndSubtitle: $('round-end-subtitle'),
    roundEndHandSection: $('round-end-hand-section'),
    roundEndMelds: $('round-end-melds'),
    roundEndHand: $('round-end-hand'),
    roundEndWinningTile: $('round-end-winning-tile'),
    roundEndHostControls: $('round-end-host-controls'),
    playAgainBtn: $('play-again-btn'),
    returnLobbyBtn: $('return-lobby-btn'),
    roundEndWaiting: $('round-end-waiting'),
  };

  // Client UI state
  const app = {
    state: null,
    session: loadSession(),
    superseded: false,
    connected: false,
    hasConnectedOnce: false,
    rejoining: false,
    selectedTileId: null,
    hoveredIndex: null,
    pickerMode: null, // 'chi' | 'kong' | null
    clockOffsetMs: 0,
    lastSeenEventId: null,
    lastDiscardTileId: null,
    lastOwnDiscardTileId: null,
    lastCountdownSecond: null,
    activeRoomCode: null,
    submittedActionSeq: null,
    countdownRaf: null,
    calloutTimers: new Map(),
    copyResetTimers: new Map(),
    errorTimer: null,
    noticeTimer: null,
    lobbyBusy: false,
  };

  // Same-origin Socket.IO connection (no hardcoded hostnames/ports)
  const socket = io({
    autoConnect: true,
    reconnection: true,
  });

  // =========================================================================
  // Session & Notifications
  // =========================================================================

  function loadSession() {
    try {
      const raw = localStorage.getItem(SESSION_KEY);
      if (!raw) return null;
      const parsed = JSON.parse(raw);
      if (
        parsed &&
        typeof parsed.roomCode === 'string' &&
        parsed.roomCode.length > 0 &&
        typeof parsed.playerToken === 'string' &&
        parsed.playerToken.length > 0
      ) {
        return {
          roomCode: parsed.roomCode.toUpperCase(),
          playerToken: parsed.playerToken,
          displayName: typeof parsed.displayName === 'string' ? parsed.displayName : '',
        };
      }
    } catch (_) {
      // Ignore corrupt storage
    }
    return null;
  }

  function saveSession(session) {
    app.session = session;
    try {
      localStorage.setItem(SESSION_KEY, JSON.stringify(session));
    } catch (_) {
      // Ignore storage quota errors
    }
  }

  function clearSession() {
    app.session = null;
    try {
      localStorage.removeItem(SESSION_KEY);
    } catch (_) {
      // Ignore storage errors
    }
  }

  function clearChildren(node) {
    while (node.firstChild) {
      node.removeChild(node.firstChild);
    }
  }

  function makeEl(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined && text !== null) node.textContent = String(text);
    return node;
  }

  function showError(message, persist = false) {
    if (app.errorTimer) {
      clearTimeout(app.errorTimer);
      app.errorTimer = null;
    }
    el.errorText.textContent = message || 'Something went wrong.';
    el.errorBanner.classList.remove('hidden');
    if (!persist) {
      app.errorTimer = setTimeout(() => {
        el.errorBanner.classList.add('hidden');
        app.errorTimer = null;
      }, 6000);
    }
  }

  function hideError() {
    if (app.errorTimer) {
      clearTimeout(app.errorTimer);
      app.errorTimer = null;
    }
    el.errorBanner.classList.add('hidden');
  }

  function showNotice(message) {
    if (app.noticeTimer) {
      clearTimeout(app.noticeTimer);
      app.noticeTimer = null;
    }
    el.noticeText.textContent = message;
    el.noticeBanner.classList.remove('hidden');
    app.noticeTimer = setTimeout(() => {
      el.noticeBanner.classList.add('hidden');
      app.noticeTimer = null;
    }, 4500);
  }

  function hideNotice() {
    if (app.noticeTimer) {
      clearTimeout(app.noticeTimer);
      app.noticeTimer = null;
    }
    el.noticeBanner.classList.add('hidden');
  }

  function updateConnectionPills(status) {
    const pills = [el.connPillLobby, el.connPillTable];
    const labelMap = {
      connected: 'Live',
      connecting: 'Connecting',
      offline: 'Offline',
      superseded: 'Replaced',
    };
    for (const pill of pills) {
      pill.classList.remove('is-connected', 'is-connecting', 'is-offline');
      if (status === 'connected') pill.classList.add('is-connected');
      else if (status === 'connecting') pill.classList.add('is-connecting');
      else pill.classList.add('is-offline');
      const label = pill.querySelector('.conn-label');
      if (label) label.textContent = labelMap[status] || status;
    }
  }

  function setSuperseded(message) {
    app.superseded = true;
    app.pickerMode = null;
    app.selectedTileId = null;
    stopCountdownLoop();
    el.supersededText.textContent =
      message || 'This tab was superseded because your seat was opened in another tab. Controls are disabled.';
    el.supersededBanner.classList.remove('hidden');
    updateConnectionPills('superseded');

    // Disable interactive controls non-destructively (no auto-reconnect fight)
    el.createRoomBtn.disabled = true;
    el.joinRoomBtn.disabled = true;
    el.displayNameInput.disabled = true;
    el.roomCodeInput.disabled = true;
    el.startGameBtn.disabled = true;
    el.lobbyLeaveBtn.disabled = true;
    el.tableLeaveBtn.disabled = true;
    el.playAgainBtn.disabled = true;
    el.returnLobbyBtn.disabled = true;
    el.comboPicker.classList.add('hidden');
    renderActionBar();
    renderHand();
  }

  function emitWithAck(event, payload, cb) {
    if (app.superseded) return;
    socket.emit(event, payload, (res) => {
      if (typeof cb === 'function') cb(res || { ok: false, message: 'No response from server.' });
    });
  }

  // =========================================================================
  // Audio Helpers (via window.MahjongAudio)
  // =========================================================================

  function getAudio() {
    return window.MahjongAudio || null;
  }

  function updateSoundButtons() {
    const audio = getAudio();
    const muted = audio && typeof audio.isMuted === 'function' ? audio.isMuted() : false;
    const controls = [
      { btn: el.soundToggleLobby, onText: 'Sound', offText: 'Muted' },
      { btn: el.soundToggleTable, onText: 'On', offText: 'Off' },
    ];
    for (const item of controls) {
      if (!item.btn) continue;
      item.btn.classList.toggle('is-muted', muted);
      item.btn.setAttribute('aria-pressed', muted ? 'true' : 'false');
      item.btn.setAttribute(
        'aria-label',
        muted ? 'Unmute sound effects' : 'Mute sound effects'
      );
      item.btn.title = muted ? 'Unmute sound effects' : 'Mute sound effects';
      const label = item.btn.querySelector('.sound-label');
      if (label) label.textContent = muted ? item.offText : item.onText;
    }
  }

  function handleSoundToggle() {
    const audio = getAudio();
    if (!audio || typeof audio.toggleMute !== 'function') return;
    audio.toggleMute();
    updateSoundButtons();
  }

  // =========================================================================
  // Tile Rendering Adapter (against window.MahjongTiles contract)
  // =========================================================================

  function renderTileNode(tile, opts = {}) {
    const renderer = window.MahjongTiles;
    if (renderer && typeof renderer.renderTile === 'function' && tile && typeof tile.index === 'number') {
      const node = renderer.renderTile(tile, opts);
      if (tile.index != null && !node.dataset.index) {
        node.dataset.index = String(tile.index);
      }
      if (tile.id != null && !node.dataset.tileId) {
        node.dataset.tileId = String(tile.id);
      }
      return node;
    }
    return renderTileBackNode({ mini: opts.mini });
  }

  function renderTileBackNode(opts = {}) {
    const renderer = window.MahjongTiles;
    if (renderer && typeof renderer.renderTileBack === 'function') {
      return renderer.renderTileBack(opts);
    }
    const fallback = makeEl('div', opts.mini ? 'mj-tile mj-tile-back mini' : 'mj-tile mj-tile-back');
    return fallback;
  }

  function seatSlotForAbsolute(absSeat, mySeat) {
    const offset = (absSeat - mySeat + 4) % 4;
    if (offset === 0) return 'bottom';
    if (offset === 1) return 'right';
    if (offset === 2) return 'top';
    return 'left';
  }

  function getActiveHighlightIndex() {
    if (app.hoveredIndex !== null) return app.hoveredIndex;
    if (app.selectedTileId !== null && app.state && Array.isArray(app.state.hand)) {
      const found = app.state.hand.find((t) => t.id === app.selectedTileId);
      return found ? found.index : null;
    }
    return null;
  }

  function applyMatchHighlights() {
    const targetIdx = getActiveHighlightIndex();
    const tableTiles = el.tableView.querySelectorAll('.mj-tile[data-index]');
    for (const node of tableTiles) {
      // Highlight matching visible tiles in discard rivers, open melds, and last-discard preview (not own hand)
      if (node.closest('#my-hand')) continue;
      const matches = targetIdx !== null && Number(node.dataset.index) === targetIdx;
      node.classList.toggle('highlighted', matches);
      node.classList.toggle('is-match', matches);
    }
  }

  function findTileByIdInState(tileId) {
    const state = app.state;
    if (!state) return null;
    if (Array.isArray(state.hand)) {
      const t = state.hand.find((x) => x.id === tileId);
      if (t) return t;
    }
    if (state.lastDiscard && state.lastDiscard.tile && state.lastDiscard.tile.id === tileId) {
      return state.lastDiscard.tile;
    }
    if (Array.isArray(state.seats)) {
      for (const s of state.seats) {
        if (!Array.isArray(s.openMelds)) continue;
        for (const m of s.openMelds) {
          if (!Array.isArray(m.tiles)) continue;
          const t = m.tiles.find((x) => x && x.id === tileId);
          if (t) return t;
        }
      }
    }
    return null;
  }

  // =========================================================================
  // Meld Rendering Helper
  // =========================================================================

  function wrapRotatedTile(tileNode, slot, kind) {
    if (slot !== 'left' && slot !== 'right') return tileNode;
    const wrap = makeEl('span', `tile-rot-slot is-${slot} is-${kind}`);
    wrap.appendChild(tileNode);
    return wrap;
  }

  function renderMeldGroup(meld, mini = true, slot = 'bottom') {
    const isConcealed = meld.type === 'kong' && meld.kongKind === 'concealed';
    const group = makeEl('div', isConcealed ? 'meld-group is-concealed' : 'meld-group');
    const tiles = Array.isArray(meld.tiles) ? meld.tiles : [];

    if (isConcealed) {
      group.title = 'Concealed Kong';
      // 2 backs flanking 2 faces (or 4 backs if server redacted all faces for opponents)
      for (let i = 0; i < 4; i++) {
        const tile = tiles[i];
        const showFace = (i === 1 || i === 2) && tile && typeof tile.index === 'number' && !tile.hidden;
        const node = showFace
          ? renderTileNode(tile, { mini })
          : renderTileBackNode({ mini });
        group.appendChild(wrapRotatedTile(node, slot, 'meld'));
      }
      group.appendChild(makeEl('span', 'meld-badge', 'Dark'));
    } else {
      for (const tile of tiles) {
        const node = tile && typeof tile.index === 'number' && !tile.hidden
          ? renderTileNode(tile, { mini })
          : renderTileBackNode({ mini });
        group.appendChild(wrapRotatedTile(node, slot, 'meld'));
      }
    }
    return group;
  }

  // =========================================================================
  // Seat Header Helper (shared across table zones)
  // =========================================================================

  function buildSeatHeader(seatInfo, state, slot) {
    const frag = document.createDocumentFragment();
    if (!seatInfo) return frag;

    const isDealer = state.dealerSeat === seatInfo.seat;
    const isTurn =
      state.phase === 'AWAIT_DISCARD' && state.activeSeat === seatInfo.seat;

    if (isTurn) {
      const dot = makeEl('span', 'turn-dot');
      dot.title = 'Active turn';
      frag.appendChild(dot);
    }

    const windBadge = makeEl(
      'span',
      isDealer ? 'wind-badge is-dealer' : 'wind-badge',
      WINDS[seatInfo.seat] || '?'
    );
    windBadge.title = isDealer
      ? `${WIND_NAMES[seatInfo.seat]} (Dealer)`
      : WIND_NAMES[seatInfo.seat];
    frag.appendChild(windBadge);

    const nameEl = makeEl('span', 'seat-name', seatInfo.occupied ? seatInfo.name : 'Empty');
    if (seatInfo.occupied) nameEl.title = seatInfo.name;
    frag.appendChild(nameEl);

    if (seatInfo.isBot) {
      frag.appendChild(makeEl('span', 'tag tag-bot', 'Bot'));
    }
    if (seatInfo.isHost) {
      frag.appendChild(makeEl('span', 'tag tag-host', 'Host'));
    }
    if (seatInfo.seat === state.mySeat) {
      frag.appendChild(makeEl('span', 'tag tag-you', 'You'));
    }
    if (seatInfo.occupied && !seatInfo.isBot && !seatInfo.connected) {
      frag.appendChild(makeEl('span', 'tag tag-disconnected', 'Offline'));
    }

    if (slot !== 'bottom' && typeof seatInfo.handCount === 'number') {
      const countPill = makeEl('span', 'hand-count-pill', `${seatInfo.handCount}`);
      countPill.title = `${seatInfo.handCount} tiles in hand`;
      frag.appendChild(countPill);
    }

    // Host-only "Replace with Bot" button when a human seat disconnects during an active game
    const isActiveGame = state.phase === 'AWAIT_DISCARD' || state.phase === 'CLAIM_WINDOW';
    if (
      state.isHost &&
      isActiveGame &&
      seatInfo.occupied &&
      !seatInfo.isBot &&
      !seatInfo.connected &&
      seatInfo.seat !== state.mySeat
    ) {
      const btn = makeEl('button', 'btn btn-danger-outline btn-xs', 'Replace with Bot');
      btn.type = 'button';
      btn.disabled = app.superseded;
      btn.addEventListener('click', () => {
        btn.disabled = true;
        emitWithAck('room:replaceWithBot', { seat: seatInfo.seat }, (res) => {
          if (!res.ok) {
            btn.disabled = false;
            showError(res.message || 'Could not replace player with bot.');
          }
        });
      });
      frag.appendChild(btn);
    }

    return frag;
  }

  // =========================================================================
  // Lobby Rendering
  // =========================================================================

  function renderLobby() {
    const state = app.state;
    const inLobbyRoom = state && state.phase === 'LOBBY';

    el.lobbyView.classList.remove('hidden');
    el.tableView.classList.add('hidden');
    el.roundEndModal.classList.add('hidden');

    if (!inLobbyRoom) {
      el.lobbyEntry.classList.remove('hidden');
      el.lobbyRoom.classList.add('hidden');
      return;
    }

    el.lobbyEntry.classList.add('hidden');
    el.lobbyRoom.classList.remove('hidden');

    el.lobbyRoomCode.textContent = state.roomCode;
    const seats = Array.isArray(state.seats) ? state.seats : [];
    const filledCount = seats.filter((s) => s && s.occupied).length;
    el.lobbySeatCount.textContent = `${filledCount} / 4`;

    for (const rel of RELATIVE_SLOTS) {
      const absSeat = (state.mySeat + rel.offset) % 4;
      const seatInfo = seats[absSeat] || { seat: absSeat, occupied: false };
      const card = el.lobbySeats[rel.key];
      clearChildren(card);

      card.classList.toggle('is-empty', !seatInfo.occupied);
      card.classList.toggle('is-self', seatInfo.seat === state.mySeat);

      const topRow = makeEl('div', 'lobby-seat-top-row');
      topRow.appendChild(makeEl('span', 'wind-badge', `${WINDS[absSeat]} · ${WIND_NAMES[absSeat]}`));

      const tags = makeEl('div', 'lobby-seat-tags');
      if (seatInfo.isHost) tags.appendChild(makeEl('span', 'tag tag-host', 'Host'));
      if (seatInfo.isBot) tags.appendChild(makeEl('span', 'tag tag-bot', 'Bot'));
      if (seatInfo.seat === state.mySeat) tags.appendChild(makeEl('span', 'tag tag-you', 'You'));
      if (seatInfo.occupied && !seatInfo.isBot && !seatInfo.connected) {
        tags.appendChild(makeEl('span', 'tag tag-disconnected', 'Offline'));
      }
      topRow.appendChild(tags);
      card.appendChild(topRow);

      const nameLine = makeEl(
        'div',
        'lobby-seat-name',
        seatInfo.occupied ? seatInfo.name : 'Empty seat'
      );
      if (!seatInfo.occupied) nameLine.style.color = 'var(--ink-faint)';
      card.appendChild(nameLine);

      if (state.isHost) {
        if (!seatInfo.occupied) {
          const addBtn = makeEl('button', 'btn btn-secondary btn-xs', 'Add AI Bot');
          addBtn.type = 'button';
          addBtn.disabled = app.superseded;
          addBtn.addEventListener('click', () => {
            addBtn.disabled = true;
            emitWithAck('room:addBot', { seat: absSeat }, (res) => {
              if (!res.ok) {
                addBtn.disabled = false;
                showError(res.message || 'Could not add bot.');
              }
            });
          });
          card.appendChild(addBtn);
        } else if (seatInfo.isBot) {
          const rmBtn = makeEl('button', 'btn btn-ghost btn-xs', 'Remove Bot');
          rmBtn.type = 'button';
          rmBtn.disabled = app.superseded;
          rmBtn.addEventListener('click', () => {
            rmBtn.disabled = true;
            emitWithAck('room:removeBot', { seat: absSeat }, (res) => {
              if (!res.ok) {
                rmBtn.disabled = false;
                showError(res.message || 'Could not remove bot.');
              }
            });
          });
          card.appendChild(rmBtn);
        }
      }
    }

    const canStart = state.isHost && filledCount === 4 && !app.superseded;
    el.startGameBtn.classList.toggle('hidden', !state.isHost);
    el.startGameBtn.disabled = !canStart;

    if (filledCount < 4) {
      el.lobbyStatusText.textContent = state.isHost
        ? `Fill ${4 - filledCount} more seat${4 - filledCount === 1 ? '' : 's'} with friends or AI bots to start.`
        : `Waiting for ${4 - filledCount} more player${4 - filledCount === 1 ? '' : 's'}…`;
    } else {
      el.lobbyStatusText.textContent = state.isHost
        ? 'All 4 seats filled. Ready to deal!'
        : 'Waiting for host to start the game…';
    }
  }

  // =========================================================================
  // Tabletop Rendering
  // =========================================================================

  function renderTable() {
    const state = app.state;
    if (!state) return;

    el.lobbyView.classList.add('hidden');
    el.tableView.classList.remove('hidden');

    el.tableRoomCode.textContent = state.roomCode;
    el.wallCount.textContent = String(state.wallCount);

    const phaseLabels = {
      AWAIT_DISCARD: 'In Play',
      CLAIM_WINDOW: 'Claim',
      ROUND_END: 'Round End',
    };
    el.tablePhaseLabel.textContent = phaseLabels[state.phase] || state.phase;

    const seats = Array.isArray(state.seats) ? state.seats : [];

    for (const rel of RELATIVE_SLOTS) {
      const absSeat = (state.mySeat + rel.offset) % 4;
      const seatInfo = seats[absSeat];
      const zone = el.zones[rel.key];

      const isActive =
        state.phase === 'AWAIT_DISCARD' && state.activeSeat === absSeat;
      const isOffline = Boolean(
        seatInfo && seatInfo.occupied && !seatInfo.isBot && !seatInfo.connected
      );
      zone.classList.toggle('is-active', isActive);
      zone.classList.toggle('is-disconnected', isOffline);

      // Compass cell
      const comp = el.compass[rel.key];
      comp.textContent = WINDS[absSeat] || '?';
      comp.classList.toggle(
        'is-active',
        state.activeSeat === absSeat &&
          (state.phase === 'AWAIT_DISCARD' || state.phase === 'CLAIM_WINDOW')
      );

      // Header
      const header = el.headers[rel.key];
      clearChildren(header);
      header.appendChild(buildSeatHeader(seatInfo, state, rel.key));

      // Closed tile backs for opponents
      if (rel.key !== 'bottom') {
        const backsWrap = el.backs[rel.key];
        clearChildren(backsWrap);
        const count = seatInfo && typeof seatInfo.handCount === 'number' ? seatInfo.handCount : 0;
        for (let i = 0; i < count; i++) {
          backsWrap.appendChild(
            wrapRotatedTile(renderTileBackNode({ mini: true }), rel.key, 'back')
          );
        }
      }

      // Open melds
      const meldsWrap = el.melds[rel.key];
      clearChildren(meldsWrap);
      if (seatInfo && Array.isArray(seatInfo.openMelds)) {
        for (const meld of seatInfo.openMelds) {
          meldsWrap.appendChild(renderMeldGroup(meld, true, rel.key));
        }
      }

      // Discard river (always upright facing the player)
      const riverWrap = el.rivers[rel.key];
      clearChildren(riverWrap);
      if (seatInfo && Array.isArray(seatInfo.discards)) {
        const lastTileId =
          state.lastDiscard &&
          state.lastDiscard.seat === absSeat &&
          state.lastDiscard.tile
            ? state.lastDiscard.tile.id
            : null;
        for (const tile of seatInfo.discards) {
          const isLatest = lastTileId !== null && tile.id === lastTileId;
          riverWrap.appendChild(
            renderTileNode(tile, { mini: true, latest: isLatest })
          );
        }
      }
    }

    // Center hub last discard preview
    clearChildren(el.lastDiscardSlot);
    if (state.lastDiscard && state.lastDiscard.tile) {
      el.lastDiscardSlot.appendChild(
        renderTileNode(state.lastDiscard.tile, { latest: true })
      );
    } else {
      el.lastDiscardSlot.appendChild(makeEl('span', 'empty-slot-dash', '—'));
    }

    // Status hint for current player
    el.turnStatusHint.classList.remove('is-your-turn', 'is-claim-turn');
    if (state.phase === 'AWAIT_DISCARD') {
      if (state.activeSeat === state.mySeat) {
        el.turnStatusHint.classList.add('is-your-turn');
        el.turnStatusHint.textContent =
          app.selectedTileId !== null
            ? 'Click again or press Enter to discard'
            : 'Your turn — select a tile to discard';
      } else {
        const activeSeatInfo = seats[state.activeSeat];
        const name = activeSeatInfo && activeSeatInfo.name ? activeSeatInfo.name : 'Opponent';
        el.turnStatusHint.textContent = `Waiting for ${name}…`;
      }
    } else if (state.phase === 'CLAIM_WINDOW') {
      const canAct = !state.claimSubmitted && hasAnyClaimAction(state.availableActions);
      if (canAct) el.turnStatusHint.classList.add('is-claim-turn');
      el.turnStatusHint.textContent = state.claimSubmitted
        ? 'Response sent — waiting for table…'
        : canAct
          ? 'Claim available — choose an action or Pass'
          : 'Waiting for claims…';
    } else {
      el.turnStatusHint.textContent = '';
    }

    renderActionBar();
    renderComboPicker();
    renderHand();
    applyMatchHighlights();
    syncClaimCountdown();
    renderRoundEndModal();
  }

  function hasAnyClaimAction(avail) {
    if (!avail) return false;
    return Boolean(
      avail.canWin ||
        avail.canPong ||
        (Array.isArray(avail.kongOptions) && avail.kongOptions.length > 0) ||
        (Array.isArray(avail.chiOptions) && avail.chiOptions.length > 0)
    );
  }

  function isActionBarEnabled() {
    const state = app.state;
    if (!state || app.superseded) return false;
    if (state.phase !== 'AWAIT_DISCARD' && state.phase !== 'CLAIM_WINDOW') return false;
    if (state.claimSubmitted) return false;
    if (state.phase === 'AWAIT_DISCARD' && state.activeSeat !== state.mySeat) return false;
    if (app.submittedActionSeq === state.actionSeq) return false;
    return true;
  }

  function renderActionBar() {
    const state = app.state;
    const avail = (state && state.availableActions) || {};
    const enabled = isActionBarEnabled();
    const kongOptions = Array.isArray(avail.kongOptions) ? avail.kongOptions : [];
    const chiOptions = Array.isArray(avail.chiOptions) ? avail.chiOptions : [];

    el.btnWin.disabled = !(enabled && avail.canWin);
    el.btnKong.disabled = !(enabled && kongOptions.length > 0);
    el.btnPong.disabled = !(enabled && avail.canPong);
    el.btnChi.disabled = !(enabled && chiOptions.length > 0);
    el.btnPass.disabled = !(
      enabled &&
      state &&
      state.phase === 'CLAIM_WINDOW' &&
      avail.canPass
    );

    el.btnKong.classList.toggle('is-open', app.pickerMode === 'kong');
    el.btnChi.classList.toggle('is-open', app.pickerMode === 'chi');
  }

  function renderComboPicker() {
    const state = app.state;
    if (!state || !app.pickerMode || !isActionBarEnabled()) {
      el.comboPicker.classList.add('hidden');
      return;
    }

    const avail = state.availableActions || {};
    clearChildren(el.pickerOptions);

    if (app.pickerMode === 'chi') {
      const options = Array.isArray(avail.chiOptions) ? avail.chiOptions : [];
      if (options.length <= 1) {
        app.pickerMode = null;
        el.comboPicker.classList.add('hidden');
        return;
      }
      el.pickerTitle.textContent = 'Choose Chi sequence';
      const claimedTile = state.lastDiscard ? state.lastDiscard.tile : null;

      for (const opt of options) {
        const btn = makeEl('button', 'picker-option');
        btn.type = 'button';
        const row = makeEl('div', 'picker-option-tiles');

        const previewTiles = [];
        for (const id of opt.tileIds || []) {
          const t = findTileByIdInState(id);
          if (t) previewTiles.push({ tile: t, isClaim: false });
        }
        if (claimedTile) {
          previewTiles.push({ tile: claimedTile, isClaim: true });
        }
        previewTiles.sort((a, b) => a.tile.index - b.tile.index);

        for (const entry of previewTiles) {
          row.appendChild(
            renderTileNode(entry.tile, { mini: true, latest: entry.isClaim })
          );
        }

        btn.appendChild(row);
        const label = previewTiles.map((e) => e.tile.label).join(' · ');
        btn.appendChild(makeEl('span', 'picker-option-tag', label));
        btn.addEventListener('click', () => {
          submitGameAction({ type: 'chi', tileIds: opt.tileIds });
        });
        el.pickerOptions.appendChild(btn);
      }

      el.comboPicker.classList.remove('hidden');
      return;
    }

    if (app.pickerMode === 'kong') {
      const options = Array.isArray(avail.kongOptions) ? avail.kongOptions : [];
      if (options.length <= 1) {
        app.pickerMode = null;
        el.comboPicker.classList.add('hidden');
        return;
      }
      el.pickerTitle.textContent = 'Choose Kong';
      const kindLabels = {
        concealed: 'Concealed',
        added: 'Added',
        discard: 'Discard',
      };

      for (const opt of options) {
        const btn = makeEl('button', 'picker-option');
        btn.type = 'button';
        const row = makeEl('div', 'picker-option-tiles');

        const sampleTile =
          (Array.isArray(opt.tileIds) && opt.tileIds.length > 0
            ? findTileByIdInState(opt.tileIds[0])
            : null) ||
          (state.lastDiscard && state.lastDiscard.tile && state.lastDiscard.tile.index === opt.index
            ? state.lastDiscard.tile
            : null);

        if (sampleTile) {
          for (let i = 0; i < 4; i++) {
            if (opt.kind === 'concealed' && (i === 0 || i === 3)) {
              row.appendChild(renderTileBackNode({ mini: true }));
            } else {
              row.appendChild(renderTileNode(sampleTile, { mini: true }));
            }
          }
        }

        btn.appendChild(row);
        const tagText = `${kindLabels[opt.kind] || 'Kong'}${sampleTile ? ` · ${sampleTile.label}` : ''}`;
        btn.appendChild(makeEl('span', 'picker-option-tag', tagText));
        btn.addEventListener('click', () => {
          submitGameAction({
            type: 'kong',
            tileIndex: opt.index,
            tileIds: opt.tileIds,
          });
        });
        el.pickerOptions.appendChild(btn);
      }

      el.comboPicker.classList.remove('hidden');
      return;
    }

    el.comboPicker.classList.add('hidden');
  }

  function renderHand() {
    clearChildren(el.myHand);
    const state = app.state;
    if (!state || !Array.isArray(state.hand)) return;

    const canDiscard =
      !app.superseded &&
      state.phase === 'AWAIT_DISCARD' &&
      state.activeSeat === state.mySeat &&
      app.submittedActionSeq !== state.actionSeq;

    // Sort closed hand strictly by index/id, placing drawnTileId far right separated by gap
    const drawnId = state.drawnTileId;
    const baseTiles = [];
    let drawnTile = null;

    for (const tile of state.hand) {
      if (drawnId !== null && drawnId !== undefined && tile.id === drawnId) {
        drawnTile = tile;
      } else {
        baseTiles.push(tile);
      }
    }
    baseTiles.sort((a, b) => a.index - b.index || a.id - b.id);

    const ordered = drawnTile ? [...baseTiles, drawnTile] : baseTiles;

    for (const tile of ordered) {
      const isSelected = app.selectedTileId === tile.id;
      const isDrawn = drawnTile !== null && tile.id === drawnTile.id;
      const node = renderTileNode(tile, {
        selected: isSelected,
        clickable: !app.superseded,
      });

      node.classList.toggle('is-selected', isSelected);
      if (isDrawn) {
        node.classList.add('my-hand-tile-drawn', 'is-drawn-hint');
      }

      node.setAttribute('role', 'button');
      node.setAttribute('tabindex', app.superseded ? '-1' : '0');
      node.setAttribute('aria-pressed', isSelected ? 'true' : 'false');
      node.setAttribute(
        'aria-label',
        canDiscard
          ? `${tile.label}${isDrawn ? ' (drawn)' : ''}${isSelected ? ' — click or press Enter again to discard' : ''}`
          : `${tile.label}${isDrawn ? ' (drawn)' : ''}`
      );

      node.addEventListener('pointerenter', () => {
        app.hoveredIndex = tile.index;
        applyMatchHighlights();
      });

      node.addEventListener('pointerleave', () => {
        if (app.hoveredIndex === tile.index) {
          app.hoveredIndex = null;
          applyMatchHighlights();
        }
      });

      node.addEventListener('focus', () => {
        app.hoveredIndex = tile.index;
        applyMatchHighlights();
      });

      node.addEventListener('blur', () => {
        if (app.hoveredIndex === tile.index) {
          app.hoveredIndex = null;
          applyMatchHighlights();
        }
      });

      node.addEventListener('click', (ev) => {
        ev.stopPropagation();
        handleHandTileActivate(tile);
      });

      node.addEventListener('keydown', (ev) => {
        if (ev.key === 'Enter' || ev.key === ' ') {
          ev.preventDefault();
          ev.stopPropagation();
          handleHandTileActivate(tile);
        }
      });

      el.myHand.appendChild(node);
    }
  }

  function handleHandTileActivate(tile) {
    if (app.superseded || !app.state) return;
    const state = app.state;
    const canDiscard =
      state.phase === 'AWAIT_DISCARD' &&
      state.activeSeat === state.mySeat &&
      app.submittedActionSeq !== state.actionSeq;

    if (app.selectedTileId === tile.id) {
      if (canDiscard) {
        submitDiscard(tile.id);
      } else {
        app.selectedTileId = null;
        renderHand();
        applyMatchHighlights();
      }
      return;
    }

    app.selectedTileId = tile.id;
    renderHand();
    applyMatchHighlights();
    const audio = getAudio();
    if (audio && typeof audio.tileSelect === 'function') {
      audio.tileSelect();
    }
    if (canDiscard) {
      el.turnStatusHint.textContent = 'Click again or press Enter to discard';
    }
  }

  function submitDiscard(tileId) {
    const state = app.state;
    if (!state || app.superseded) return;
    if (state.phase !== 'AWAIT_DISCARD' || state.activeSeat !== state.mySeat) return;
    if (app.submittedActionSeq === state.actionSeq) return;

    const seq = state.actionSeq;
    app.submittedActionSeq = seq;
    app.lastOwnDiscardTileId = tileId;
    app.selectedTileId = null;
    app.pickerMode = null;
    renderActionBar();
    renderHand();
    applyMatchHighlights();

    const audio = getAudio();
    if (audio && typeof audio.tileDiscard === 'function') {
      audio.tileDiscard();
    }

    emitWithAck('game:discard', { actionSeq: seq, tileId }, (res) => {
      if (!res.ok) {
        if (app.submittedActionSeq === seq) app.submittedActionSeq = null;
        if (app.lastOwnDiscardTileId === tileId) app.lastOwnDiscardTileId = null;
        if (res.code !== 'STALE_ACTION') {
          showError(res.message || 'Could not discard tile.');
        }
        renderActionBar();
        renderHand();
      }
    });
  }

  function submitGameAction(actionPayload) {
    const state = app.state;
    if (!state || app.superseded) return;
    if (app.submittedActionSeq === state.actionSeq) return;

    const seq = state.actionSeq;
    app.submittedActionSeq = seq;
    app.pickerMode = null;
    el.comboPicker.classList.add('hidden');
    renderActionBar();

    const payload = { actionSeq: seq, type: actionPayload.type };
    if (actionPayload.tileIndex !== undefined) payload.tileIndex = actionPayload.tileIndex;
    if (actionPayload.tileIds !== undefined) payload.tileIds = actionPayload.tileIds;

    emitWithAck('game:action', payload, (res) => {
      if (!res.ok) {
        if (app.submittedActionSeq === seq) app.submittedActionSeq = null;
        if (res.code !== 'STALE_ACTION') {
          showError(res.message || 'Action rejected.');
        }
        renderActionBar();
      }
    });
  }

  // =========================================================================
  // Round-End Modal
  // =========================================================================

  function renderRoundEndModal() {
    const state = app.state;
    if (!state || state.phase !== 'ROUND_END' || !state.roundResult) {
      el.roundEndModal.classList.add('hidden');
      return;
    }

    const result = state.roundResult;
    const seats = Array.isArray(state.seats) ? state.seats : [];

    clearChildren(el.roundEndMelds);
    clearChildren(el.roundEndHand);
    clearChildren(el.roundEndWinningTile);

    if (result.type === 'draw') {
      el.roundEndBadge.textContent = 'Exhaustive Draw';
      el.roundEndTitle.textContent = 'Exhaustive Draw';
      el.roundEndSubtitle.textContent = 'The wall is empty with no winning claim.';
      el.roundEndHandSection.classList.add('hidden');
    } else {
      const winner = seats[result.winnerSeat];
      const winnerName = winner ? winner.name : `Seat ${result.winnerSeat}`;
      const winnerWind = WIND_NAMES[result.winnerSeat] || '';

      if (result.type === 'self_draw') {
        el.roundEndBadge.textContent = 'Self-Draw Win';
        el.roundEndTitle.textContent = 'Self-Draw Win';
        el.roundEndSubtitle.textContent = `${winnerName} (${winnerWind}) drew the winning tile.`;
      } else {
        const discarder = seats[result.discarderSeat];
        const discarderName = discarder ? discarder.name : `Seat ${result.discarderSeat}`;
        el.roundEndBadge.textContent = 'Discard Win';
        el.roundEndTitle.textContent = 'Discard Win';
        el.roundEndSubtitle.textContent = `${winnerName} (${winnerWind}) won off ${discarderName}'s discard.`;
      }

      if (Array.isArray(result.winningMelds)) {
        for (const meld of result.winningMelds) {
          el.roundEndMelds.appendChild(renderMeldGroup(meld, true));
        }
      }

      const winTile = result.winningTile || null;
      const winningHand = Array.isArray(result.winningHand) ? result.winningHand : [];

      // Exclude one copy of the winning tile from the hand row so it can sit highlighted beside it
      let skippedWinningCopy = false;
      const sortedWinHand = [...winningHand].sort((a, b) => a.index - b.index || a.id - b.id);
      for (const tile of sortedWinHand) {
        if (winTile && !skippedWinningCopy && tile.id === winTile.id) {
          skippedWinningCopy = true;
          continue;
        }
        el.roundEndHand.appendChild(renderTileNode(tile, { mini: true }));
      }

      if (winTile) {
        el.roundEndWinningTile.appendChild(
          renderTileNode(winTile, { winning: true })
        );
      }

      el.roundEndHandSection.classList.remove('hidden');
    }

    el.roundEndHostControls.classList.toggle('hidden', !state.isHost);
    el.roundEndWaiting.classList.toggle('hidden', Boolean(state.isHost));
    el.playAgainBtn.disabled = app.superseded;
    el.returnLobbyBtn.disabled = app.superseded;

    el.roundEndModal.classList.remove('hidden');
  }

  // =========================================================================
  // Clock-Skew-Safe Claim Countdown Bar
  // =========================================================================

  function stopCountdownLoop() {
    if (app.countdownRaf !== null) {
      cancelAnimationFrame(app.countdownRaf);
      app.countdownRaf = null;
    }
  }

  function syncClaimCountdown() {
    const state = app.state;
    const isClaimActive =
      state &&
      state.phase === 'CLAIM_WINDOW' &&
      typeof state.claimDeadlineMs === 'number';

    if (!isClaimActive) {
      stopCountdownLoop();
      el.claimTimer.classList.add('is-idle');
      el.claimTimer.classList.remove('is-urgent');
      el.claimTimerLabel.textContent = 'Claim window';
      el.claimTimerSeconds.textContent = '—';
      el.countdownFill.style.transform = 'scaleX(0)';
      const track = el.claimTimer.querySelector('.countdown-track');
      if (track) track.setAttribute('aria-valuenow', '0');
      return;
    }

    el.claimTimer.classList.remove('is-idle');
    el.claimTimerLabel.textContent = state.claimSubmitted
      ? 'Claim sent'
      : 'Claim window';

    const tick = () => {
      const s = app.state;
      if (!s || s.phase !== 'CLAIM_WINDOW' || typeof s.claimDeadlineMs !== 'number') {
        syncClaimCountdown();
        return;
      }
      const estimatedServerNow = Date.now() + app.clockOffsetMs;
      const remainingMs = Math.max(0, s.claimDeadlineMs - estimatedServerNow);
      const ratio = Math.min(1, remainingMs / CLAIM_DURATION_MS);
      const sec = Math.ceil(remainingMs / 1000);

      el.countdownFill.style.transform = `scaleX(${ratio})`;
      el.claimTimerSeconds.textContent = `${sec}s`;
      el.claimTimer.classList.toggle('is-urgent', remainingMs <= 4000);

      if (
        !app.superseded &&
        !s.claimSubmitted &&
        sec >= 1 &&
        sec <= 3 &&
        sec !== app.lastCountdownSecond
      ) {
        app.lastCountdownSecond = sec;
        const audio = getAudio();
        if (audio && typeof audio.countdownTick === 'function') {
          audio.countdownTick();
        }
      } else if (sec !== app.lastCountdownSecond) {
        app.lastCountdownSecond = sec;
      }

      const track = el.claimTimer.querySelector('.countdown-track');
      if (track) track.setAttribute('aria-valuenow', String(sec));

      if (remainingMs > 0) {
        app.countdownRaf = requestAnimationFrame(tick);
      } else {
        app.countdownRaf = null;
      }
    };

    stopCountdownLoop();
    tick();
  }

  // =========================================================================
  // Deduplicated Floating Callout Badges
  // =========================================================================

  function showCallout(seat, type, label) {
    if (!app.state || typeof seat !== 'number') return;
    const slot = seatSlotForAbsolute(seat, app.state.mySeat);
    const anchor = el.callouts[slot];
    if (!anchor) return;

    const existingTimer = app.calloutTimers.get(slot);
    if (existingTimer) {
      clearTimeout(existingTimer);
      app.calloutTimers.delete(slot);
    }
    clearChildren(anchor);

    const text = label || (type ? String(type).toUpperCase() : '');
    if (!text) return;

    const pill = makeEl('div', type === 'win' ? 'callout-pill is-win' : 'callout-pill', text);
    anchor.appendChild(pill);

    const timer = setTimeout(() => {
      clearChildren(anchor);
      app.calloutTimers.delete(slot);
    }, CALLOUT_DURATION_MS);
    app.calloutTimers.set(slot, timer);
  }

  function clearAllCallouts() {
    for (const timer of app.calloutTimers.values()) {
      clearTimeout(timer);
    }
    app.calloutTimers.clear();
    for (const slot of Object.keys(el.callouts)) {
      clearChildren(el.callouts[slot]);
    }
  }

  // =========================================================================
  // Incoming Snapshot Handler
  // =========================================================================

  function applyState(nextState) {
    if (!nextState || typeof nextState !== 'object') return;

    const prevState = app.state;
    const isNewRoom = app.activeRoomCode !== nextState.roomCode;

    if (typeof nextState.serverNowMs === 'number') {
      app.clockOffsetMs = nextState.serverNowMs - Date.now();
    }

    if (isNewRoom) {
      app.activeRoomCode = nextState.roomCode;
      app.lastSeenEventId = null; // Suppress stale callout/sound replay on initial load/reconnect
      app.lastDiscardTileId = null;
      app.lastOwnDiscardTileId = null;
      app.lastCountdownSecond = null;
      app.selectedTileId = null;
      app.hoveredIndex = null;
      app.pickerMode = null;
      app.submittedActionSeq = null;
      clearAllCallouts();
    }

    const isInitialSnapshot = prevState === null || isNewRoom;

    if (prevState && prevState.actionSeq !== nextState.actionSeq) {
      app.submittedActionSeq = null;
      app.pickerMode = null;
      app.lastCountdownSecond = null;
    }

    if (nextState.phase !== 'AWAIT_DISCARD' && nextState.phase !== 'CLAIM_WINDOW') {
      app.pickerMode = null;
    }

    if (nextState.phase !== 'CLAIM_WINDOW') {
      app.lastCountdownSecond = null;
    }

    if (nextState.claimSubmitted) {
      app.pickerMode = null;
    }

    // Clear selection if selected tile left hand
    if (app.selectedTileId !== null) {
      const stillInHand =
        Array.isArray(nextState.hand) &&
        nextState.hand.some((t) => t.id === app.selectedTileId);
      if (!stillInHand) {
        app.selectedTileId = null;
      }
    }

    app.state = nextState;

    const audio = getAudio();
    const nextDiscardTileId =
      nextState.lastDiscard && nextState.lastDiscard.tile
        ? nextState.lastDiscard.tile.id
        : null;

    if (isInitialSnapshot) {
      // Seed snapshot-diff trackers silently so reload/reconnect never triggers sound storms
      const evt = nextState.lastEvent;
      app.lastSeenEventId = evt && typeof evt.id === 'number' ? evt.id : 0;
      app.lastDiscardTileId = nextDiscardTileId;
      if (
        nextState.phase === 'CLAIM_WINDOW' &&
        typeof nextState.claimDeadlineMs === 'number'
      ) {
        const rem = Math.max(0, nextState.claimDeadlineMs - (Date.now() + app.clockOffsetMs));
        app.lastCountdownSecond = Math.ceil(rem / 1000);
      } else {
        app.lastCountdownSecond = null;
      }
    } else {
      // Round-end cues (Win / Exhaustive Draw)
      const enteredRoundEnd =
        prevState.phase !== 'ROUND_END' &&
        nextState.phase === 'ROUND_END' &&
        Boolean(nextState.roundResult);

      if (enteredRoundEnd && audio) {
        if (nextState.roundResult.type === 'draw') {
          if (typeof audio.drawRound === 'function') audio.drawRound();
        } else if (typeof audio.win === 'function') {
          audio.win();
        }
      }

      // Callout deduplication + cues (chi/pong/kong; win plays win() above)
      const evt = nextState.lastEvent;
      if (evt && typeof evt.id === 'number' && evt.id > app.lastSeenEventId) {
        app.lastSeenEventId = evt.id;
        showCallout(evt.seat, evt.type, evt.label);
        if (
          audio &&
          typeof audio.callout === 'function' &&
          (evt.type === 'chi' || evt.type === 'pong' || evt.type === 'kong')
        ) {
          audio.callout(evt.type);
        }
      }

      // Tile discard clack (skip echoing our own discard played immediately on input)
      if (nextDiscardTileId !== null && nextDiscardTileId !== app.lastDiscardTileId) {
        const isOwnEcho =
          nextState.lastDiscard.seat === nextState.mySeat &&
          nextDiscardTileId === app.lastOwnDiscardTileId;
        if (!isOwnEcho && audio && typeof audio.tileDiscard === 'function') {
          audio.tileDiscard();
        }
        if (isOwnEcho) {
          app.lastOwnDiscardTileId = null;
        }
      }
      app.lastDiscardTileId = nextDiscardTileId;

      // Soft tick when drawing a tile on your turn (normal draw or Kong replacement)
      const isNewSelfDraw =
        nextState.phase === 'AWAIT_DISCARD' &&
        nextState.activeSeat === nextState.mySeat &&
        nextState.drawnTileId !== null &&
        (prevState.phase !== 'AWAIT_DISCARD' ||
          prevState.activeSeat !== nextState.mySeat ||
          prevState.drawnTileId !== nextState.drawnTileId);
      if (isNewSelfDraw && audio && typeof audio.tileDraw === 'function') {
        audio.tileDraw();
      }

      // Gentle chime when a claim window opens with a valid move for you
      const openedClaimWindow =
        nextState.phase === 'CLAIM_WINDOW' &&
        (prevState.phase !== 'CLAIM_WINDOW' || prevState.actionSeq !== nextState.actionSeq) &&
        !nextState.claimSubmitted &&
        hasAnyClaimAction(nextState.availableActions);
      if (openedClaimWindow && audio && typeof audio.claimPrompt === 'function') {
        audio.claimPrompt();
      }
    }

    if (nextState.phase === 'LOBBY') {
      stopCountdownLoop();
      clearAllCallouts();
      renderLobby();
    } else {
      renderTable();
    }
  }

  // =========================================================================
  // Lobby Actions & Copy Code
  // =========================================================================

  function getTrimmedDisplayName() {
    return el.displayNameInput.value.trim().slice(0, 20);
  }

  function handleCreateRoom() {
    if (app.superseded || app.lobbyBusy) return;
    const displayName = getTrimmedDisplayName();
    if (!displayName) {
      showError('Please enter a display name (1–20 characters).');
      el.displayNameInput.focus();
      return;
    }
    hideError();
    app.lobbyBusy = true;
    el.createRoomBtn.disabled = true;

    emitWithAck('room:create', { displayName }, (res) => {
      app.lobbyBusy = false;
      if (!app.superseded) el.createRoomBtn.disabled = false;
      if (!res.ok) {
        showError(res.message || 'Could not create room.');
        return;
      }
      saveSession({
        roomCode: String(res.roomCode).toUpperCase(),
        playerToken: res.playerToken,
        displayName,
      });
      if (res.state) applyState(res.state);
    });
  }

  function handleJoinRoom(ev) {
    if (ev) ev.preventDefault();
    if (app.superseded || app.lobbyBusy) return;

    const displayName = getTrimmedDisplayName();
    const roomCode = el.roomCodeInput.value.trim().toUpperCase();

    if (!displayName) {
      showError('Please enter a display name (1–20 characters).');
      el.displayNameInput.focus();
      return;
    }
    if (roomCode.length < 4) {
      showError('Please enter a valid room code.');
      el.roomCodeInput.focus();
      return;
    }

    hideError();
    app.lobbyBusy = true;
    el.joinRoomBtn.disabled = true;

    const payload = { roomCode, displayName };
    if (
      app.session &&
      app.session.roomCode === roomCode &&
      app.session.playerToken
    ) {
      payload.playerToken = app.session.playerToken;
    }

    emitWithAck('room:join', payload, (res) => {
      app.lobbyBusy = false;
      if (!app.superseded) el.joinRoomBtn.disabled = false;
      if (!res.ok) {
        showError(res.message || 'Could not join room.');
        return;
      }
      saveSession({
        roomCode: String(res.roomCode || roomCode).toUpperCase(),
        playerToken: res.playerToken,
        displayName,
      });
      if (res.state) applyState(res.state);
    });
  }

  function handleLeaveRoom() {
    if (app.superseded) return;
    emitWithAck('room:leave', {}, () => {
      clearSession();
      stopCountdownLoop();
      clearAllCallouts();
      app.state = null;
      app.activeRoomCode = null;
      app.lastSeenEventId = null;
      app.lastDiscardTileId = null;
      app.lastOwnDiscardTileId = null;
      app.lastCountdownSecond = null;
      app.selectedTileId = null;
      app.hoveredIndex = null;
      app.pickerMode = null;
      app.submittedActionSeq = null;
      renderLobby();
    });
  }

  function attemptAutoRejoin(isSocketReconnect) {
    if (app.superseded || app.rejoining || !app.session) return;
    const { roomCode, playerToken, displayName } = app.session;
    if (!roomCode || !playerToken) return;

    app.rejoining = true;
    emitWithAck(
      'room:join',
      {
        roomCode,
        displayName: displayName || 'Player',
        playerToken,
      },
      (res) => {
        app.rejoining = false;
        if (app.superseded) return;
        if (!res.ok) {
          clearSession();
          app.state = null;
          app.activeRoomCode = null;
          app.lastSeenEventId = null;
          app.lastDiscardTileId = null;
          app.lastOwnDiscardTileId = null;
          app.lastCountdownSecond = null;
          stopCountdownLoop();
          renderLobby();
          if (!isSocketReconnect || res.code === 'ROOM_NOT_FOUND') {
            showNotice('Previous room is no longer available.');
          }
          return;
        }
        saveSession({
          roomCode: String(res.roomCode || roomCode).toUpperCase(),
          playerToken: res.playerToken || playerToken,
          displayName: displayName || 'Player',
        });
        if (res.state) applyState(res.state);
      }
    );
  }

  function copyRoomCode(code, feedbackEl, key) {
    if (!code) return;
    const finish = () => {
      feedbackEl.textContent = 'Copied';
      const old = app.copyResetTimers.get(key);
      if (old) clearTimeout(old);
      app.copyResetTimers.set(
        key,
        setTimeout(() => {
          feedbackEl.textContent = 'Copy';
          app.copyResetTimers.delete(key);
        }, 1600)
      );
    };

    if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
      navigator.clipboard.writeText(code).then(finish, () => fallbackCopy(code, finish));
    } else {
      fallbackCopy(code, finish);
    }
  }

  function fallbackCopy(text, onDone) {
    const area = document.createElement('textarea');
    area.value = text;
    area.setAttribute('readonly', '');
    area.style.position = 'fixed';
    area.style.opacity = '0';
    document.body.appendChild(area);
    area.select();
    try {
      document.execCommand('copy');
      onDone();
    } catch (_) {
      // Clipboard blocked
    }
    document.body.removeChild(area);
  }

  // =========================================================================
  // Event Binding
  // =========================================================================

  el.errorDismissBtn.addEventListener('click', hideError);
  el.noticeDismissBtn.addEventListener('click', hideNotice);
  if (el.soundToggleLobby) el.soundToggleLobby.addEventListener('click', handleSoundToggle);
  if (el.soundToggleTable) el.soundToggleTable.addEventListener('click', handleSoundToggle);

  el.createRoomBtn.addEventListener('click', handleCreateRoom);
  el.joinRoomForm.addEventListener('submit', handleJoinRoom);
  el.roomCodeInput.addEventListener('input', () => {
    const pos = el.roomCodeInput.selectionStart;
    el.roomCodeInput.value = el.roomCodeInput.value.toUpperCase().replace(/[^A-Z0-9]/g, '');
    if (pos !== null) {
      el.roomCodeInput.setSelectionRange(pos, pos);
    }
  });
  el.displayNameInput.addEventListener('keydown', (ev) => {
    if (ev.key === 'Enter' && !app.state) {
      if (el.roomCodeInput.value.trim().length >= 4) {
        handleJoinRoom();
      } else {
        handleCreateRoom();
      }
    }
  });

  el.lobbyCopyCodeBtn.addEventListener('click', () => {
    if (app.state) copyRoomCode(app.state.roomCode, el.lobbyCopyFeedback, 'lobby');
  });
  el.tableCopyCodeBtn.addEventListener('click', () => {
    if (app.state) copyRoomCode(app.state.roomCode, el.tableCopyFeedback, 'table');
  });

  el.lobbyLeaveBtn.addEventListener('click', handleLeaveRoom);
  el.tableLeaveBtn.addEventListener('click', handleLeaveRoom);

  el.startGameBtn.addEventListener('click', () => {
    if (app.superseded) return;
    el.startGameBtn.disabled = true;
    emitWithAck('room:start', {}, (res) => {
      if (!res.ok) {
        showError(res.message || 'Could not start game.');
        renderLobby();
      }
    });
  });

  // Action bar buttons
  el.btnWin.addEventListener('click', () => {
    if (!isActionBarEnabled()) return;
    submitGameAction({ type: 'win' });
  });

  el.btnPong.addEventListener('click', () => {
    if (!isActionBarEnabled()) return;
    submitGameAction({ type: 'pong' });
  });

  el.btnPass.addEventListener('click', () => {
    if (!isActionBarEnabled()) return;
    submitGameAction({ type: 'pass' });
  });

  el.btnChi.addEventListener('click', () => {
    if (!isActionBarEnabled() || !app.state) return;
    const options = (app.state.availableActions && app.state.availableActions.chiOptions) || [];
    if (options.length === 1) {
      submitGameAction({ type: 'chi', tileIds: options[0].tileIds });
    } else if (options.length > 1) {
      app.pickerMode = app.pickerMode === 'chi' ? null : 'chi';
      renderActionBar();
      renderComboPicker();
    }
  });

  el.btnKong.addEventListener('click', () => {
    if (!isActionBarEnabled() || !app.state) return;
    const options = (app.state.availableActions && app.state.availableActions.kongOptions) || [];
    if (options.length === 1) {
      submitGameAction({
        type: 'kong',
        tileIndex: options[0].index,
        tileIds: options[0].tileIds,
      });
    } else if (options.length > 1) {
      app.pickerMode = app.pickerMode === 'kong' ? null : 'kong';
      renderActionBar();
      renderComboPicker();
    }
  });

  el.pickerCancelBtn.addEventListener('click', () => {
    app.pickerMode = null;
    renderActionBar();
    renderComboPicker();
  });

  // Round-end modal host actions
  el.playAgainBtn.addEventListener('click', () => {
    if (app.superseded) return;
    el.playAgainBtn.disabled = true;
    emitWithAck('room:playAgain', {}, (res) => {
      if (!res.ok) {
        if (!app.superseded) el.playAgainBtn.disabled = false;
        showError(res.message || 'Could not start next round.');
      }
    });
  });

  el.returnLobbyBtn.addEventListener('click', () => {
    if (app.superseded) return;
    el.returnLobbyBtn.disabled = true;
    emitWithAck('room:returnToLobby', {}, (res) => {
      if (!res.ok) {
        if (!app.superseded) el.returnLobbyBtn.disabled = false;
        showError(res.message || 'Could not return to lobby.');
      }
    });
  });

  // Click empty space on tabletop to clear tile selection & close picker
  el.tableView.addEventListener('click', (ev) => {
    if (
      ev.target.closest('#my-hand') ||
      ev.target.closest('#action-bar') ||
      ev.target.closest('#combo-picker') ||
      ev.target.closest('button')
    ) {
      return;
    }
    let changed = false;
    if (app.selectedTileId !== null) {
      app.selectedTileId = null;
      changed = true;
    }
    if (app.pickerMode !== null) {
      app.pickerMode = null;
      renderActionBar();
      renderComboPicker();
    }
    if (changed) {
      renderHand();
      applyMatchHighlights();
      if (app.state && app.state.phase === 'AWAIT_DISCARD' && app.state.activeSeat === app.state.mySeat) {
        el.turnStatusHint.textContent = 'Your turn — select a tile to discard';
      }
    }
  });

  // Keyboard shortcuts: Escape clears picker/selection; Enter discards selected tile
  document.addEventListener('keydown', (ev) => {
    if (app.superseded) return;
    const tag = ev.target && ev.target.tagName ? ev.target.tagName.toLowerCase() : '';
    if (tag === 'input' || tag === 'textarea') return;

    if (ev.key === 'Escape') {
      if (app.pickerMode !== null) {
        app.pickerMode = null;
        renderActionBar();
        renderComboPicker();
        return;
      }
      if (app.selectedTileId !== null) {
        app.selectedTileId = null;
        renderHand();
        applyMatchHighlights();
        if (app.state && app.state.phase === 'AWAIT_DISCARD' && app.state.activeSeat === app.state.mySeat) {
          el.turnStatusHint.textContent = 'Your turn — select a tile to discard';
        }
      }
      return;
    }

    if (
      ev.key === 'Enter' &&
      tag !== 'button' &&
      app.selectedTileId !== null &&
      app.state &&
      app.state.phase === 'AWAIT_DISCARD' &&
      app.state.activeSeat === app.state.mySeat
    ) {
      ev.preventDefault();
      submitDiscard(app.selectedTileId);
    }
  });

  // =========================================================================
  // Socket.IO Lifecycle
  // =========================================================================

  socket.on('connect', () => {
    if (app.superseded) return;
    app.connected = true;
    updateConnectionPills('connected');
    if (app.session) {
      attemptAutoRejoin(app.hasConnectedOnce);
    }
    app.hasConnectedOnce = true;
  });

  socket.on('disconnect', () => {
    app.connected = false;
    if (!app.superseded) {
      updateConnectionPills('offline');
    }
  });

  socket.on('connect_error', () => {
    if (!app.superseded) {
      updateConnectionPills('offline');
    }
  });

  socket.on('room:state', (snapshot) => {
    if (app.superseded) return;
    applyState(snapshot);
  });

  socket.on('room:superseded', (payload) => {
    const msg = payload && typeof payload.message === 'string' ? payload.message : null;
    setSuperseded(msg);
  });

  // Initial UI hydration
  if (app.session && app.session.displayName) {
    el.displayNameInput.value = app.session.displayName;
  }
  updateConnectionPills(socket.connected ? 'connected' : 'connecting');
  updateSoundButtons();
  renderLobby();
})();
