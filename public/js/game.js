'use strict';

(function () {
  const SESSION_KEY = 'mahjong:v1:session';
  const VISUAL_STYLE_KEY = 'mahjong:v1:visualStyle';
  const FAN_TRACKER_KEY = 'mahjong:v1:showFanTracker';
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
    settingsBtnLobby: $('settings-btn-lobby'),
    connPillLobby: $('conn-pill-lobby'),
    lobbyEntry: $('lobby-entry'),
    displayNameInput: $('display-name-input'),
    createRoomBtn: $('create-room-btn'),
    joinRoomForm: $('join-room-form'),
    roomCodeInput: $('room-code-input'),
    joinRoomBtn: $('join-room-btn'),

    lobbyRoom: $('lobby-room'),
    lobbyRulesBar: $('lobby-rules-bar'),
    lobbyRulesHost: $('lobby-rules-host'),
    variantBarebonesBtn: $('variant-barebones-btn'),
    variantHkBtn: $('variant-hk-btn'),
    variantFuzhouBtn: $('variant-fuzhou-btn'),
    lobbyHkOptions: $('lobby-hk-options'),
    hkMinFanSelect: $('hk-min-fan-select'),
    hkMaxFanSelect: $('hk-max-fan-select'),
    lobbyRulesGuest: $('lobby-rules-guest'),
    lobbyRulesSummary: $('lobby-rules-summary'),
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
    hkRoundPill: $('hk-round-pill'),
    hkRoundLabel: $('hk-round-label'),
    connPillTable: $('conn-pill-table'),
    hkGuideBtn: $('hk-guide-btn'),
    settingsBtnTable: $('settings-btn-table'),
    tableLeaveBtn: $('table-leave-btn'),

    wallCount: $('wall-count'),
    fuzhouJinBox: $('fuzhou-jin-box'),
    fuzhouJinLabel: $('fuzhou-jin-label'),
    fuzhouJinSlot: $('fuzhou-jin-slot'),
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
    flowers: {
      top: $('flowers-top'),
      left: $('flowers-left'),
      right: $('flowers-right'),
      bottom: $('flowers-bottom'),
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

    settingsModal: $('settings-modal'),
    settingsCloseBtn: $('settings-close-btn'),
    settingsSoundToggle: $('settings-sound-toggle'),
    styleClassicBtn: $('style-classic-btn'),
    styleMinimalBtn: $('style-minimal-btn'),
    settingsFanTrackerRow: $('settings-fan-tracker-row'),
    settingsFanTrackerToggle: $('settings-fan-tracker-toggle'),

    hkFanTracker: $('hk-fan-tracker'),
    ftTitle: $('ft-title'),
    ftTotal: $('ft-total'),
    ftList: $('ft-list'),

    hkGuideModal: $('hk-guide-modal'),
    hkGuideBadge: $('hk-guide-badge'),
    hkGuideActiveRules: $('hk-guide-active-rules'),
    hkGuideCloseBtn: $('hk-guide-close-btn'),
    hkGuideBody: $('hk-guide-body'),

    gameStartOverlay: $('game-start-overlay'),
    gsGlyph: $('gs-glyph'),
    gsTitle: $('gs-title'),
    gsSubtitle: $('gs-subtitle'),

    flowerDrawOverlay: $('flower-draw-overlay'),
    fdStage: document.querySelector('.fd-stage'),
    fdBadge: $('fd-badge'),
    fdTiles: $('fd-tiles'),
    fdSub: $('fd-sub'),

    winOverlay: $('win-overlay'),
    winGlyph: $('win-glyph'),
    winTitle: $('win-title'),
    winWinner: $('win-winner'),
    winTileSlot: $('win-tile-slot'),
    winFanPill: $('win-fan-pill'),

    roundEndModal: $('round-end-modal'),
    roundEndBadge: $('round-end-badge'),
    roundEndTitle: $('round-end-title'),
    roundEndSubtitle: $('round-end-subtitle'),
    roundEndHandSection: $('round-end-hand-section'),
    roundEndMelds: $('round-end-melds'),
    roundEndHand: $('round-end-hand'),
    roundEndWinningTile: $('round-end-winning-tile'),
    roundEndHkSection: $('round-end-hk-section'),
    roundEndHkTitle: $('round-end-hk-title'),
    roundEndFanTotal: $('round-end-fan-total'),
    roundEndFanList: $('round-end-fan-list'),
    roundEndDeltasSection: $('round-end-deltas-section'),
    roundEndDeltas: $('round-end-deltas'),
    roundEndStandingsSection: $('round-end-standings-section'),
    roundEndStandings: $('round-end-standings'),
    roundEndHostControls: $('round-end-host-controls'),
    playAgainBtn: $('play-again-btn'),
    newMatchBtn: $('new-match-btn'),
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
    hkGuideData: null,
    hkGuideLoading: false,
    fuzhouGuideData: null,
    fuzhouGuideLoading: false,
    dealWaveActive: false,
    gameStartTimer: null,
    pendingNewFlowerIds: new Set(),
    pendingBonusRedraw: false,
    flowerDrawTimer: null,
    showFanTracker: loadShowFanTracker(),
    winIntroPending: false,
    winAnimTimer: null,
    winSeatKey: null,
    discarderSeatKey: null,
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
    el.newMatchBtn.disabled = true;
    el.returnLobbyBtn.disabled = true;
    el.variantBarebonesBtn.disabled = true;
    el.variantHkBtn.disabled = true;
    if (el.variantFuzhouBtn) el.variantFuzhouBtn.disabled = true;
    el.hkMinFanSelect.disabled = true;
    el.hkMaxFanSelect.disabled = true;
    el.comboPicker.classList.add('hidden');
    renderActionBar();
    el.btnWin.textContent = 'Win';
    el.btnWin.classList.remove('is-qiangjin');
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

  function loadVisualStyle() {
    try {
      const saved = window.localStorage.getItem(VISUAL_STYLE_KEY);
      return saved === 'minimal' ? 'minimal' : 'classic';
    } catch {
      return 'classic';
    }
  }

  function saveVisualStyle(style) {
    try {
      window.localStorage.setItem(VISUAL_STYLE_KEY, style);
    } catch {
      // Ignore storage errors
    }
  }

  function applyVisualStyle(style, rerender = false) {
    const next = style === 'minimal' ? 'minimal' : 'classic';
    document.documentElement.dataset.visualStyle = next;
    if (window.MahjongTiles && typeof window.MahjongTiles.setVisualStyle === 'function') {
      window.MahjongTiles.setVisualStyle(next);
    }
    if (el.styleClassicBtn) {
      const isClassic = next === 'classic';
      el.styleClassicBtn.classList.toggle('is-active', isClassic);
      el.styleClassicBtn.setAttribute('aria-checked', isClassic ? 'true' : 'false');
    }
    if (el.styleMinimalBtn) {
      const isMinimal = next === 'minimal';
      el.styleMinimalBtn.classList.toggle('is-active', isMinimal);
      el.styleMinimalBtn.setAttribute('aria-checked', isMinimal ? 'true' : 'false');
    }
    if (rerender && app.state && app.state.phase !== 'LOBBY') {
      renderTable();
    }
  }

  function handleVisualStyleChange(style) {
    const next = style === 'minimal' ? 'minimal' : 'classic';
    saveVisualStyle(next);
    applyVisualStyle(next, true);
  }

  function loadShowFanTracker() {
    try {
      const saved = window.localStorage.getItem(FAN_TRACKER_KEY);
      return saved === 'false' ? false : true;
    } catch {
      return true;
    }
  }

  function saveShowFanTracker(show) {
    try {
      window.localStorage.setItem(FAN_TRACKER_KEY, show ? 'true' : 'false');
    } catch {
      // Ignore storage errors
    }
  }

  function updateFanTrackerToggleUI() {
    if (el.settingsFanTrackerRow) {
      const showRow = !app.state || isScoredMode(app.state);
      el.settingsFanTrackerRow.classList.toggle('hidden', !showRow);
    }
    const btn = el.settingsFanTrackerToggle;
    if (!btn) return;
    const on = Boolean(app.showFanTracker);
    btn.textContent = on ? 'On' : 'Off';
    btn.setAttribute('aria-pressed', on ? 'true' : 'false');
    btn.setAttribute('aria-label', on ? 'Hide live tracker' : 'Show live tracker');
    btn.classList.toggle('btn-secondary', on);
    btn.classList.toggle('btn-ghost', !on);
  }

  function handleFanTrackerToggle() {
    app.showFanTracker = !app.showFanTracker;
    saveShowFanTracker(app.showFanTracker);
    updateFanTrackerToggleUI();
    renderFanTracker();
  }

  function renderFanTracker() {
    if (!el.hkFanTracker || !el.ftTotal || !el.ftList) return;
    const state = app.state;
    const hkActive = isHkMode(state);
    const fuzhouActive = isFuzhouMode(state);

    if (fuzhouActive) {
      const live = state && state.fuzhouLive;
      const visible = Boolean(state.phase !== 'LOBBY' && app.showFanTracker && live);
      el.hkFanTracker.classList.toggle('hidden', !visible);
      el.hkFanTracker.classList.toggle('is-fuzhou', visible);
      if (!visible) return;

      if (el.ftTitle) el.ftTitle.textContent = 'Fuzhou';
      el.ftTotal.textContent = `Base ${live.currentBase}`;
      el.ftTotal.classList.remove('is-met', 'is-limit');

      clearChildren(el.ftList);
      if (live.hasDiscardedJin) {
        const warn = makeEl('li', 'ft-item is-warn is-full');
        warn.appendChild(makeEl('span', 'ft-name', 'Self-draw only'));
        warn.appendChild(makeEl('span', 'ft-fan', '打金'));
        el.ftList.appendChild(warn);
      }
      const addRow = (name, val, locked = true, extraClass = '') => {
        const cls = `ft-item ${locked ? 'is-locked' : 'is-hint'}${extraClass ? ` ${extraClass}` : ''}`;
        const li = makeEl('li', cls);
        li.title = name;
        li.appendChild(makeEl('span', 'ft-name', name));
        li.appendChild(makeEl('span', 'ft-fan', val));
        el.ftList.appendChild(li);
      };
      const basePts = typeof live.basePoints === 'number' ? live.basePoints : 3;
      addRow('Base', `+${basePts}`, true);
      addRow('Jin', `+${live.jinCount}`, live.jinCount > 0);
      const bonusTags = [];
      if (live.honorQuads > 0) bonusTags.push(`${live.honorQuads} quad`);
      if (live.allFlowers) bonusTags.push('all flowers');
      if (live.allSeasons) bonusTags.push('all seasons');
      const bonusName = bonusTags.length > 0
        ? `Bonus (${live.flowerCount}: ${bonusTags.join(', ')})`
        : `Bonus (${live.flowerCount})`;
      addRow(
        bonusName,
        `+${live.flowerPoints}`,
        live.flowerPoints > 0,
        bonusTags.length > 0 ? 'is-full' : ''
      );
      const totalKongs = (live.openKongs || 0) + (live.concealedKongs || 0);
      if (totalKongs > 0) {
        addRow(`Kongs (${totalKongs})`, `+${(live.openKongs || 0) + (live.concealedKongs || 0) * 2}`, true);
      }
      if (live.lianzhuangBonus > 0) {
        addRow('Streak', `+${live.lianzhuangBonus}`, true);
      }
      if (typeof live.reservedWallCount === 'number') {
        const meta = makeEl('li', 'ft-item is-meta is-full');
        meta.appendChild(makeEl('span', 'ft-name', 'Dead wall'));
        meta.appendChild(makeEl('span', 'ft-meta-val', `${live.reservedWallCount} tiles`));
        el.ftList.appendChild(meta);
      }
      return;
    }

    el.hkFanTracker.classList.remove('is-fuzhou');

    const live = state && state.hkLiveFan;
    const visible = Boolean(
      state &&
        hkActive &&
        state.phase !== 'LOBBY' &&
        app.showFanTracker &&
        live
    );
    el.hkFanTracker.classList.toggle('hidden', !visible);
    if (!visible) return;

    if (el.ftTitle) el.ftTitle.textContent = 'Fan';

    const lockedFan = typeof live.lockedFan === 'number' ? live.lockedFan : 0;
    const minFan = typeof live.minFan === 'number' ? live.minFan : 3;
    if (live.isLimit) {
      el.ftTotal.textContent = `Limit (${lockedFan}F)`;
    } else if (live.meetsMinFan) {
      el.ftTotal.textContent = `${lockedFan} / ${minFan}F ✓`;
    } else {
      el.ftTotal.textContent = `${lockedFan} / ${minFan}F`;
    }
    el.ftTotal.classList.toggle('is-met', Boolean(live.meetsMinFan && !live.isLimit));
    el.ftTotal.classList.toggle('is-limit', Boolean(live.isLimit));

    clearChildren(el.ftList);
    const items = Array.isArray(live.items) ? live.items : [];
    if (items.length === 0) {
      el.ftList.appendChild(makeEl('li', 'ft-empty', 'No locked fan yet'));
      return;
    }

    for (const item of items) {
      const li = makeEl('li', `ft-item ${item.locked ? 'is-locked' : 'is-hint'}`);
      const label = item.locked ? item.name : `${item.name}*`;
      const nameSpan = makeEl('span', 'ft-name', label);
      const tooltipParts = [item.name];
      if (item.zh) tooltipParts.push(item.zh);
      if (item.note) tooltipParts.push(`(${item.note})`);
      if (!item.locked) tooltipParts.push('— provisional');
      li.title = tooltipParts.join(' ');
      const fanSpan = makeEl('span', 'ft-fan', `+${item.fan}F`);
      li.appendChild(nameSpan);
      li.appendChild(fanSpan);
      el.ftList.appendChild(li);
    }
  }

  function isSettingsOpen() {
    return Boolean(el.settingsModal && !el.settingsModal.classList.contains('hidden'));
  }

  function openSettings() {
    if (!el.settingsModal) return;
    updateSoundButtons();
    updateFanTrackerToggleUI();
    applyVisualStyle(document.documentElement.dataset.visualStyle || 'classic', false);
    el.settingsModal.classList.remove('hidden');
  }

  function closeSettings() {
    if (!el.settingsModal) return;
    el.settingsModal.classList.add('hidden');
  }

  function updateSoundButtons() {
    const audio = getAudio();
    const muted = audio && typeof audio.isMuted === 'function' ? audio.isMuted() : false;
    const btn = el.settingsSoundToggle;
    if (!btn) return;
    btn.classList.toggle('is-muted', muted);
    btn.setAttribute('aria-pressed', muted ? 'true' : 'false');
    btn.setAttribute(
      'aria-label',
      muted ? 'Unmute sound effects' : 'Mute sound effects'
    );
    btn.title = muted ? 'Unmute sound effects' : 'Mute sound effects';
    const label = btn.querySelector('.sound-label');
    if (label) label.textContent = muted ? 'Muted' : 'On';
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

  function isHkMode(state) {
    return Boolean(state && state.config && state.config.variant === 'hk-old-style');
  }

  function isFuzhouMode(state) {
    return Boolean(state && state.config && state.config.variant === 'fuzhou');
  }

  function isScoredMode(state) {
    return isHkMode(state) || isFuzhouMode(state);
  }

  function getFuzhouJinIndex(state) {
    if (!isFuzhouMode(state) || !state.fuzhou) return -1;
    return typeof state.fuzhou.jinIndex === 'number' ? state.fuzhou.jinIndex : -1;
  }

  function displayWindIndex(seatInfo, state) {
    if (isScoredMode(state) && seatInfo && typeof seatInfo.seatWind === 'number') {
      return seatInfo.seatWind;
    }
    return seatInfo && typeof seatInfo.seat === 'number' ? seatInfo.seat : 0;
  }

  function roundWindFullName(rw) {
    if (rw === 'S' || rw === 1) return 'South';
    return 'East';
  }

  function formatRulesSummary(config) {
    if (!config || config.variant === 'barebones-v1') {
      return 'Barebones (136 tiles)';
    }
    if (config.variant === 'fuzhou') {
      return 'Fuzhou · 16-tile · Jin wildcard';
    }
    const minFan = typeof config.minFan === 'number' ? config.minFan : 3;
    const maxFan = typeof config.maxFan === 'number' ? config.maxFan : 10;
    return `HK Old Style · ${minFan}F min · ${maxFan}F cap`;
  }

  function applyMatchHighlights() {
    const targetIdx = getActiveHighlightIndex();
    const tableTiles = el.tableView.querySelectorAll('.mj-tile[data-index]');
    for (const node of tableTiles) {
      // Highlight matching visible tiles in discard rivers, open melds, and last-discard preview (not own hand or flowers)
      if (node.closest('#my-hand') || node.closest('.flower-strip')) continue;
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

    const windIdx = displayWindIndex(seatInfo, state);
    const windBadge = makeEl(
      'span',
      isDealer ? 'wind-badge is-dealer' : 'wind-badge',
      WINDS[windIdx] || '?'
    );
    windBadge.title = isDealer
      ? `${WIND_NAMES[windIdx]} (Dealer)`
      : WIND_NAMES[windIdx];
    frag.appendChild(windBadge);

    const nameEl = makeEl('span', 'seat-name', seatInfo.occupied ? seatInfo.name : 'Empty');
    if (seatInfo.occupied) nameEl.title = seatInfo.name;
    frag.appendChild(nameEl);

    if (isScoredMode(state) && typeof seatInfo.score === 'number') {
      const scorePill = makeEl(
        'span',
        seatInfo.score < 0 ? 'score-pill is-negative' : 'score-pill',
        String(seatInfo.score)
      );
      scorePill.title = `${seatInfo.score} points`;
      frag.appendChild(scorePill);
    }

    if (isFuzhouMode(state) && seatInfo.discardedJin) {
      const jinOut = makeEl('span', 'tag tag-jin-out', 'Jin Out');
      jinOut.title = 'Discarded a Jin — self-draw wins only';
      frag.appendChild(jinOut);
    }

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
    if (isHkGuideOpen()) closeHkGuide();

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

    // Variant Picker (host controls vs guest summary pill)
    const config = state.config || { variant: 'barebones-v1', minFan: 3, maxFan: 10 };
    const hkSelected = config.variant === 'hk-old-style';
    const fuzhouSelected = config.variant === 'fuzhou';
    const barebonesSelected = !hkSelected && !fuzhouSelected;
    el.lobbyRulesHost.classList.toggle('hidden', !state.isHost);
    el.lobbyRulesGuest.classList.toggle('hidden', Boolean(state.isHost));
    el.lobbyRulesSummary.textContent = formatRulesSummary(config);

    if (state.isHost) {
      el.variantBarebonesBtn.classList.toggle('is-active', barebonesSelected);
      el.variantBarebonesBtn.setAttribute('aria-checked', barebonesSelected ? 'true' : 'false');
      el.variantHkBtn.classList.toggle('is-active', hkSelected);
      el.variantHkBtn.setAttribute('aria-checked', hkSelected ? 'true' : 'false');
      if (el.variantFuzhouBtn) {
        el.variantFuzhouBtn.classList.toggle('is-active', fuzhouSelected);
        el.variantFuzhouBtn.setAttribute('aria-checked', fuzhouSelected ? 'true' : 'false');
        el.variantFuzhouBtn.disabled = app.superseded;
      }
      el.variantBarebonesBtn.disabled = app.superseded;
      el.variantHkBtn.disabled = app.superseded;
      el.lobbyHkOptions.classList.toggle('hidden', !hkSelected);
      el.hkMinFanSelect.value = String(typeof config.minFan === 'number' ? config.minFan : 3);
      el.hkMaxFanSelect.value = String(typeof config.maxFan === 'number' ? config.maxFan : 10);
      el.hkMinFanSelect.disabled = app.superseded;
      el.hkMaxFanSelect.disabled = app.superseded;
    }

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

    const hkActive = isHkMode(state);
    const fuzhouActive = isFuzhouMode(state);
    const scoredActive = hkActive || fuzhouActive;
    const jinIndex = getFuzhouJinIndex(state);

    el.tableView.classList.toggle('is-fuzhou', fuzhouActive);
    el.hkRoundPill.classList.toggle('hidden', !scoredActive);
    el.hkRoundPill.classList.toggle('is-fuzhou', fuzhouActive);
    el.hkGuideBtn.classList.toggle('hidden', !scoredActive);
    if (hkActive) {
      const m = state.match || {};
      const rw = roundWindFullName(m.roundWind);
      const rn = typeof m.roundNumber === 'number' ? m.roundNumber : 1;
      const minF = state.config && typeof state.config.minFan === 'number' ? state.config.minFan : 3;
      const maxF = state.config && typeof state.config.maxFan === 'number' ? state.config.maxFan : 10;
      el.hkRoundLabel.textContent = `${rw} ${rn} · ${minF}–${maxF}F`;
    } else if (fuzhouActive) {
      const fz = state.fuzhou || {};
      const jinLabel = fz.jinTile ? fz.jinTile.label : '—';
      const lz = typeof fz.lianzhuangCount === 'number' ? fz.lianzhuangCount : 0;
      el.hkRoundLabel.textContent = lz > 0
        ? `Fuzhou · 金 ${jinLabel} · 連莊×${lz}`
        : `Fuzhou · 金 ${jinLabel}`;
    } else if (isHkGuideOpen()) {
      closeHkGuide();
    }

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
      comp.textContent = WINDS[displayWindIndex(seatInfo || { seat: absSeat }, state)] || '?';
      comp.classList.toggle(
        'is-active',
        state.activeSeat === absSeat &&
          (state.phase === 'AWAIT_DISCARD' || state.phase === 'CLAIM_WINDOW')
      );

      // Header
      const header = el.headers[rel.key];
      clearChildren(header);
      header.appendChild(buildSeatHeader(seatInfo, state, rel.key));

      // Bonus Flower/Season/Honor strip (HK & Fuzhou modes)
      const flowersWrap = el.flowers[rel.key];
      if (flowersWrap) {
        clearChildren(flowersWrap);
        const seatFlowers = scoredActive && seatInfo && Array.isArray(seatInfo.flowers) ? seatInfo.flowers : [];
        flowersWrap.classList.toggle('hidden', seatFlowers.length === 0);
        for (const flowerTile of seatFlowers) {
          const fNode = renderTileNode(flowerTile, { mini: true });
          if (app.pendingNewFlowerIds.has(flowerTile.id)) {
            fNode.classList.add('is-flower-new');
          }
          flowersWrap.appendChild(fNode);
        }
      }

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
          const tileNode = renderTileNode(tile, { mini: true, latest: isLatest });
          if (fuzhouActive && jinIndex >= 0 && tile.index === jinIndex) {
            tileNode.classList.add('is-jin');
          }
          riverWrap.appendChild(tileNode);
        }
      }
    }

    // Center hub Fuzhou Jin indicator
    if (el.fuzhouJinBox && el.fuzhouJinSlot) {
      el.fuzhouJinBox.classList.toggle('hidden', !fuzhouActive);
      if (fuzhouActive) {
        const jinTile = state.fuzhou && state.fuzhou.jinTile;
        const jinRobbed = Boolean(state.fuzhou && state.fuzhou.jinRobbed);
        el.fuzhouJinBox.classList.toggle('is-robbed', jinRobbed);
        el.fuzhouJinSlot.classList.toggle('is-robbed', jinRobbed);
        if (el.fuzhouJinLabel) {
          el.fuzhouJinLabel.textContent = jinRobbed ? 'ROBBED' : 'JIN 金';
        }
        clearChildren(el.fuzhouJinSlot);
        if (jinTile) {
          const jNode = renderTileNode(jinTile, {});
          jNode.classList.add('is-jin');
          if (jinRobbed) jNode.classList.add('is-robbed');
          jNode.title = jinRobbed
            ? `Jin wildcard robbed: ${jinTile.label}`
            : `Jin wildcard: ${jinTile.label}`;
          el.fuzhouJinSlot.setAttribute('aria-label', jNode.title);
          el.fuzhouJinSlot.appendChild(jNode);
        } else {
          el.fuzhouJinSlot.setAttribute('aria-label', 'Jin wildcard tile');
          el.fuzhouJinSlot.appendChild(makeEl('span', 'empty-slot-dash', '—'));
        }
      } else {
        el.fuzhouJinBox.classList.remove('is-robbed');
        el.fuzhouJinSlot.classList.remove('is-robbed');
        if (el.fuzhouJinLabel) el.fuzhouJinLabel.textContent = 'JIN 金';
      }
    }

    // Center hub last discard preview
    clearChildren(el.lastDiscardSlot);
    if (state.lastDiscard && state.lastDiscard.tile) {
      const ldNode = renderTileNode(state.lastDiscard.tile, { latest: true });
      if (fuzhouActive && jinIndex >= 0 && state.lastDiscard.tile.index === jinIndex) {
        ldNode.classList.add('is-jin');
      }
      el.lastDiscardSlot.appendChild(ldNode);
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
    renderFanTracker();
    app.pendingNewFlowerIds.clear();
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

    const isQiangjin = Boolean(isFuzhouMode(state) && avail.canWin && avail.winKind === 'qiangjin');
    el.btnWin.disabled = !(enabled && avail.canWin);
    el.btnWin.textContent = isQiangjin ? 'Qiangjin' : 'Win';
    el.btnWin.classList.toggle('is-qiangjin', isQiangjin);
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

  function clearGameStartSequence() {
    if (app.gameStartTimer) {
      clearTimeout(app.gameStartTimer);
      app.gameStartTimer = null;
    }
    app.dealWaveActive = false;
    if (el.tableView) el.tableView.classList.remove('is-game-starting');
    if (el.gameStartOverlay) el.gameStartOverlay.classList.add('hidden');
  }

  function triggerGameStartSequence(state, prevPhase) {
    clearGameStartSequence();
    if (!state || !el.gameStartOverlay || !el.tableView) return;

    const hkActive = isHkMode(state);
    const match = state.match || {};
    const seats = Array.isArray(state.seats) ? state.seats : [];
    const dealerSeat = typeof match.dealerSeat === 'number'
      ? match.dealerSeat
      : (typeof state.dealerSeat === 'number' ? state.dealerSeat : 0);
    const dealerInfo = seats[dealerSeat];
    const dealerName = dealerInfo && dealerInfo.name ? dealerInfo.name : `Seat ${dealerSeat + 1}`;
    const dealerTag = dealerSeat === state.mySeat ? 'You are Dealer' : `Dealer: ${dealerName}`;

    if (hkActive) {
      const rw = roundWindFullName(match.roundWind);
      const rn = typeof match.roundNumber === 'number' ? match.roundNumber : 1;
      const minF = state.config && typeof state.config.minFan === 'number' ? state.config.minFan : 3;
      const maxF = state.config && typeof state.config.maxFan === 'number' ? state.config.maxFan : 10;
      if (el.gsGlyph) el.gsGlyph.textContent = match.roundWind === 'S' ? '南' : '東';
      if (el.gsTitle) el.gsTitle.textContent = `${rw} ${rn}`;
      if (el.gsSubtitle) el.gsSubtitle.textContent = `${minF}–${maxF}F · 144 Tiles · ${dealerTag}`;
    } else if (isFuzhouMode(state)) {
      const fz = state.fuzhou || {};
      const jinLabel = fz.jinTile ? fz.jinTile.label : '—';
      const lz = typeof fz.lianzhuangCount === 'number' ? fz.lianzhuangCount : 0;
      if (el.gsGlyph) el.gsGlyph.textContent = '金';
      if (el.gsTitle) el.gsTitle.textContent = prevPhase === 'ROUND_END' ? 'New Hand' : 'Fuzhou';
      if (el.gsSubtitle) {
        el.gsSubtitle.textContent = lz > 0
          ? `144 Tiles · Jin ${jinLabel} · Streak ×${lz} · ${dealerTag}`
          : `144 Tiles · Jin ${jinLabel} · ${dealerTag}`;
      }
    } else {
      if (el.gsGlyph) el.gsGlyph.textContent = '東';
      if (el.gsTitle) el.gsTitle.textContent = prevPhase === 'ROUND_END' ? 'New Hand' : 'Game Start';
      if (el.gsSubtitle) el.gsSubtitle.textContent = `136 Tiles · ${dealerTag}`;
    }

    // Force reflow so consecutive Play Again / New Match restarts CSS keyframes cleanly
    app.dealWaveActive = true;
    el.tableView.classList.remove('is-game-starting');
    el.gameStartOverlay.classList.add('hidden');
    void el.gameStartOverlay.offsetWidth;
    el.tableView.classList.add('is-game-starting');
    el.gameStartOverlay.classList.remove('hidden');

    const audio = getAudio();
    if (audio && typeof audio.gameStart === 'function') {
      audio.gameStart();
    }

    app.gameStartTimer = setTimeout(() => {
      clearGameStartSequence();
    }, 1900);
  }

  function clearFlowerDrawAnimation() {
    if (app.flowerDrawTimer) {
      clearTimeout(app.flowerDrawTimer);
      app.flowerDrawTimer = null;
    }
    app.pendingBonusRedraw = false;
    if (el.flowerDrawOverlay) el.flowerDrawOverlay.classList.add('hidden');
  }

  function triggerFlowerDrawAnimation(newFlowers) {
    clearFlowerDrawAnimation();
    if (!Array.isArray(newFlowers) || newFlowers.length === 0) return;
    if (!el.flowerDrawOverlay || !el.fdTiles) return;

    const hasFlower = newFlowers.some((t) => t.suit === 'flower');
    const hasSeason = newFlowers.some((t) => t.suit === 'season');
    const hasHonor = newFlowers.some((t) => t.suit === 'wind' || t.suit === 'dragon');
    const isMixed = (hasFlower ? 1 : 0) + (hasSeason ? 1 : 0) + (hasHonor ? 1 : 0) > 1;
    const isSeasonOnly = hasSeason && !hasFlower && !hasHonor;
    const isHonorOnly = hasHonor && !hasFlower && !hasSeason;

    if (el.fdStage) {
      el.fdStage.classList.toggle('is-season', isSeasonOnly);
      el.fdStage.classList.toggle('is-honor', isHonorOnly);
      el.fdStage.classList.toggle('is-mixed', isMixed);
    }

    if (el.fdBadge) {
      const base = isMixed ? 'Bonus Tiles' : (hasHonor ? 'Honor Bonus' : (isSeasonOnly ? 'Season' : 'Flower'));
      el.fdBadge.textContent = newFlowers.length > 1 ? `${base} ×${newFlowers.length}` : base;
    }

    if (el.fdSub) {
      el.fdSub.textContent = newFlowers.length > 1
        ? `Drawing ${newFlowers.length} replacements…`
        : 'Drawing replacement…';
    }

    clearChildren(el.fdTiles);
    for (let i = 0; i < newFlowers.length; i++) {
      const tileNode = renderTileNode(newFlowers[i], {});
      tileNode.style.animationDelay = `${i * 180}ms`;
      el.fdTiles.appendChild(tileNode);
    }

    // Force reflow so consecutive bonus draws restart keyframes cleanly
    el.flowerDrawOverlay.classList.add('hidden');
    void el.flowerDrawOverlay.offsetWidth;
    el.flowerDrawOverlay.classList.remove('hidden');

    const audio = getAudio();
    if (audio && typeof audio.bonusDraw === 'function') {
      audio.bonusDraw(newFlowers.length);
    }

    const duration = newFlowers.length > 1 ? 3150 : 2650;
    app.flowerDrawTimer = setTimeout(() => {
      clearFlowerDrawAnimation();
    }, duration);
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

    const runDealWave = app.dealWaveActive;
    const runBonusRedraw = app.pendingBonusRedraw;
    app.dealWaveActive = false;
    app.pendingBonusRedraw = false;

    const jinIndex = getFuzhouJinIndex(state);
    for (let i = 0; i < ordered.length; i++) {
      const tile = ordered[i];
      const isSelected = app.selectedTileId === tile.id;
      const isDrawn = drawnTile !== null && tile.id === drawnTile.id;
      const isJin = jinIndex >= 0 && tile.index === jinIndex;
      const node = renderTileNode(tile, {
        selected: isSelected,
        clickable: !app.superseded,
      });
      if (isJin) {
        node.classList.add('is-jin');
        node.title = `${tile.label} (Jin wildcard)`;
      }

      if (runDealWave) {
        const baseDelay = isDrawn ? 280 + i * 32 + 70 : 280 + i * 32;
        node.style.animationDelay = `${baseDelay}ms`;
        node.classList.add(isDrawn ? 'is-deal-drawn' : 'is-deal-in');
      } else if (runBonusRedraw && isDrawn) {
        node.classList.add('is-bonus-redraw');
      }

      node.classList.toggle('is-selected', isSelected);
      if (isDrawn) {
        node.classList.add('my-hand-tile-drawn', 'is-drawn-hint');
      }

      node.setAttribute('role', 'button');
      node.setAttribute('tabindex', app.superseded ? '-1' : '0');
      node.setAttribute('aria-pressed', isSelected ? 'true' : 'false');
      const descParts = [tile.label];
      if (isJin) descParts.push('(Jin wildcard)');
      if (isDrawn) descParts.push('(drawn)');
      const baseLabel = descParts.join(' ');
      node.setAttribute(
        'aria-label',
        canDiscard
          ? `${baseLabel}${isSelected ? ' — click or press Enter again to discard' : ''}`
          : baseLabel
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
  // Round-End Modal & HK Scoring Guide
  // =========================================================================

  function isWinOverlayOpen() {
    return Boolean(el.winOverlay && !el.winOverlay.classList.contains('hidden'));
  }

  function clearWinAnimation(showSummary = false) {
    if (app.winAnimTimer) {
      clearTimeout(app.winAnimTimer);
      app.winAnimTimer = null;
    }
    if (app.winSeatKey && el.zones[app.winSeatKey]) {
      el.zones[app.winSeatKey].classList.remove('is-winner-celebration');
    }
    if (app.discarderSeatKey && el.zones[app.discarderSeatKey]) {
      el.zones[app.discarderSeatKey].classList.remove('is-discarder-flash');
    }
    app.winSeatKey = null;
    app.discarderSeatKey = null;
    app.winIntroPending = false;
    if (el.winOverlay) {
      el.winOverlay.classList.add('hidden');
      el.winOverlay.classList.remove('is-other', 'is-loser');
    }
    if (showSummary) {
      renderRoundEndModal();
    }
  }

  function triggerWinAnimation(state) {
    clearWinAnimation(false);
    if (!state || !state.roundResult) return;
    if (!el.winOverlay || !el.winTileSlot) return;

    const result = state.roundResult;
    const isDraw = result.type === 'draw';
    const isSelfDraw = result.type === 'self_draw';
    const hkActive = isHkMode(state);
    const fuzhouActive = isFuzhouMode(state);
    const hkScore = hkActive && result.hkScore ? result.hkScore : null;
    const fzScore = fuzhouActive && result.fuzhouScore ? result.fuzhouScore : null;
    const scoreObj = hkScore || fzScore;
    const myDelta =
      scoreObj &&
      Array.isArray(scoreObj.pointDeltas) &&
      typeof scoreObj.pointDeltas[state.mySeat] === 'number'
        ? scoreObj.pointDeltas[state.mySeat]
        : null;

    const seats = Array.isArray(state.seats) ? state.seats : [];
    const winnerSeat = typeof result.winnerSeat === 'number' ? result.winnerSeat : null;
    const discarderSeat = typeof result.discarderSeat === 'number' ? result.discarderSeat : null;
    const winnerInfo = winnerSeat !== null ? seats[winnerSeat] : null;
    const winnerName =
      winnerInfo && winnerInfo.name
        ? winnerInfo.name
        : `Seat ${winnerSeat !== null ? winnerSeat + 1 : '?'}`;
    const isMe = !isDraw && winnerSeat !== null && winnerSeat === state.mySeat;
    const isDiscarder =
      !isDraw && !isSelfDraw && discarderSeat !== null && discarderSeat === state.mySeat;

    // Unified outcome theme: winner = gold (default), loser = red (is-loser), neutral = silver (is-other)
    let isWinnerTheme = false;
    let isLoserTheme = false;
    if (isDraw) {
      isWinnerTheme = false;
      isLoserTheme = false;
    } else if (myDelta !== null) {
      isWinnerTheme = myDelta > 0;
      isLoserTheme = myDelta < 0;
    } else {
      // Barebones (no points): follow the same winner / loser / neutral roles
      isWinnerTheme = isMe;
      isLoserTheme = !isMe && (isDiscarder || isSelfDraw);
    }

    el.winOverlay.classList.toggle('is-loser', isLoserTheme);
    el.winOverlay.classList.toggle('is-other', !isWinnerTheme && !isLoserTheme);

    if (isDraw) {
      if (el.winGlyph) el.winGlyph.textContent = '流局';
      if (el.winTitle) el.winTitle.textContent = 'Exhaustive Draw';
      if (el.winWinner) {
        el.winWinner.textContent = hkActive
          ? 'No winner — 0 pts'
          : fuzhouActive
            ? 'Dealer retains seat · 0 pts'
            : 'Wall empty';
      }
      clearChildren(el.winTileSlot);
      if (el.winFanPill) {
        el.winFanPill.classList.remove('is-negative');
        el.winFanPill.classList.add('hidden');
      }
    } else {
      if (el.winGlyph) {
        if (isDiscarder) {
          el.winGlyph.textContent = hkActive ? '出衝' : fuzhouActive ? '放胡' : '胡';
        } else if (fzScore && fzScore.winZh) {
          el.winGlyph.textContent = fzScore.winZh;
        } else {
          el.winGlyph.textContent = isSelfDraw ? '自摸' : hkActive ? '食糊' : '胡';
        }
      }
      if (el.winTitle) {
        if (isDiscarder) {
          el.winTitle.textContent = 'Dealt In';
        } else if (fzScore && fzScore.winName) {
          el.winTitle.textContent = fzScore.winName;
        } else {
          el.winTitle.textContent = isSelfDraw ? 'Self-Draw Win' : 'Winning Hand';
        }
      }
      if (el.winWinner) {
        if (isMe) {
          el.winWinner.textContent = 'You Win!';
        } else if (isDiscarder) {
          el.winWinner.textContent = `${winnerName} won off your discard`;
        } else if (isSelfDraw) {
          el.winWinner.textContent =
            fzScore && fzScore.winName
              ? `${winnerName} won (${fzScore.winName})`
              : `${winnerName} won by self-draw`;
        } else {
          el.winWinner.textContent = `${winnerName} Wins!`;
        }
      }

      clearChildren(el.winTileSlot);
      if (result.winningTile) {
        const wtNode = renderTileNode(result.winningTile, { winning: true });
        if (
          fuzhouActive &&
          getFuzhouJinIndex(state) >= 0 &&
          result.winningTile.index === getFuzhouJinIndex(state)
        ) {
          wtNode.classList.add('is-jin');
        }
        el.winTileSlot.appendChild(wtNode);
      }

      if (el.winFanPill) {
        if (hkScore) {
          const capLabel = hkScore.isLimit
            ? `Limit · ${hkScore.cappedFan}F`
            : hkScore.rawFan > hkScore.cappedFan
              ? `${hkScore.cappedFan}F Cap (${hkScore.rawFan}F)`
              : `${hkScore.cappedFan} Fan`;
          const deltaText =
            myDelta !== null && myDelta !== 0
              ? ` · ${myDelta > 0 ? `+${myDelta}` : `${myDelta}`} pts`
              : '';
          el.winFanPill.textContent = `${capLabel}${deltaText}`;
          el.winFanPill.classList.toggle('is-negative', myDelta !== null && myDelta < 0);
          el.winFanPill.classList.remove('hidden');
        } else if (fzScore) {
          const deltaText =
            myDelta !== null && myDelta !== 0
              ? ` · ${myDelta > 0 ? `+${myDelta}` : `${myDelta}`} pts`
              : '';
          el.winFanPill.textContent = `${fzScore.baseSum} × ${fzScore.multiplier}${deltaText}`;
          el.winFanPill.classList.toggle('is-negative', myDelta !== null && myDelta < 0);
          el.winFanPill.classList.remove('hidden');
        } else {
          el.winFanPill.classList.remove('is-negative');
          el.winFanPill.classList.add('hidden');
        }
      }

      if (winnerSeat !== null) {
        const relOffset = (winnerSeat - state.mySeat + 4) % 4;
        const slot = RELATIVE_SLOTS.find((s) => s.offset === relOffset);
        if (slot && el.zones[slot.key]) {
          app.winSeatKey = slot.key;
          el.zones[slot.key].classList.add('is-winner-celebration');
        }
      }

      if (!isSelfDraw && discarderSeat !== null && discarderSeat !== winnerSeat) {
        const dOffset = (discarderSeat - state.mySeat + 4) % 4;
        const dSlot = RELATIVE_SLOTS.find((s) => s.offset === dOffset);
        if (dSlot && el.zones[dSlot.key]) {
          app.discarderSeatKey = dSlot.key;
          el.zones[dSlot.key].classList.add('is-discarder-flash');
        }
      }
    }

    app.winIntroPending = true;
    el.roundEndModal.classList.add('hidden');

    // Force reflow so back-to-back outcomes restart CSS keyframes cleanly
    el.winOverlay.classList.add('hidden');
    void el.winOverlay.offsetWidth;
    el.winOverlay.classList.remove('hidden');

    app.winAnimTimer = setTimeout(() => {
      clearWinAnimation(true);
    }, 2400);
  }

  function renderRoundEndModal() {
    const state = app.state;
    if (!state || state.phase !== 'ROUND_END' || !state.roundResult) {
      el.roundEndModal.classList.add('hidden');
      return;
    }
    if (app.winIntroPending) {
      el.roundEndModal.classList.add('hidden');
      return;
    }

    const result = state.roundResult;
    const seats = Array.isArray(state.seats) ? state.seats : [];
    const hkActive = isHkMode(state);
    const fuzhouActive = isFuzhouMode(state);
    const jinIndex = getFuzhouJinIndex(state);
    const hkScore = hkActive && result.hkScore ? result.hkScore : null;
    const fzScore = fuzhouActive && result.fuzhouScore ? result.fuzhouScore : null;
    const scoreObj = hkScore || fzScore;
    const matchComplete = Boolean(hkActive && result.matchComplete);

    clearChildren(el.roundEndMelds);
    clearChildren(el.roundEndHand);
    clearChildren(el.roundEndWinningTile);
    clearChildren(el.roundEndFanList);
    clearChildren(el.roundEndDeltas);
    clearChildren(el.roundEndStandings);

    if (result.type === 'draw') {
      el.roundEndBadge.textContent = matchComplete ? 'Match Complete' : 'Exhaustive Draw';
      el.roundEndTitle.textContent = 'Exhaustive Draw';
      el.roundEndSubtitle.textContent = hkActive
        ? 'The wall is empty — dealer retains seat with 0 pt transfer.'
        : (fuzhouActive
            ? 'Reserved wall reached — dealer retains seat (+1 streak) with 0 pt transfer.'
            : 'The wall is empty with no winning claim.');
      el.roundEndHandSection.classList.add('hidden');
    } else {
      const winner = seats[result.winnerSeat];
      const winnerName = winner ? winner.name : `Seat ${result.winnerSeat}`;
      const winnerWind = WIND_NAMES[displayWindIndex(winner || { seat: result.winnerSeat }, state)] || '';

      if (fzScore && fzScore.winId === 'qiangjin') {
        el.roundEndBadge.textContent = 'Qiangjin · 搶金';
        el.roundEndTitle.textContent = 'Robbing the Jin';
        el.roundEndSubtitle.textContent = `${winnerName} (${winnerWind}) robbed the Jin tile.`;
      } else if (result.type === 'self_draw') {
        el.roundEndBadge.textContent = matchComplete ? 'Match Complete · Self-Draw' : (fzScore ? `${fzScore.winName} · ${fzScore.winZh}` : 'Self-Draw Win');
        el.roundEndTitle.textContent = fzScore ? fzScore.winName : 'Self-Draw Win';
        el.roundEndSubtitle.textContent = `${winnerName} (${winnerWind}) drew the winning tile.`;
      } else {
        const discarder = seats[result.discarderSeat];
        const discarderName = discarder ? discarder.name : `Seat ${result.discarderSeat}`;
        el.roundEndBadge.textContent = matchComplete ? 'Match Complete · Discard Win' : (fzScore ? `${fzScore.winName} · ${fzScore.winZh}` : 'Discard Win');
        el.roundEndTitle.textContent = fzScore ? fzScore.winName : 'Discard Win';
        el.roundEndSubtitle.textContent = fuzhouActive
          ? `${winnerName} (${winnerWind}) won off ${discarderName}'s discard (discarder pays all 3).`
          : `${winnerName} (${winnerWind}) won off ${discarderName}'s discard.`;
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
        const tNode = renderTileNode(tile, { mini: true });
        if (fuzhouActive && jinIndex >= 0 && tile.index === jinIndex) {
          tNode.classList.add('is-jin');
        }
        el.roundEndHand.appendChild(tNode);
      }

      if (winTile) {
        const wtNode = renderTileNode(winTile, { winning: true });
        if (fuzhouActive && jinIndex >= 0 && winTile.index === jinIndex) {
          wtNode.classList.add('is-jin');
        }
        el.roundEndWinningTile.appendChild(wtNode);
      }

      el.roundEndHandSection.classList.remove('hidden');
    }

    // HK Fan Breakdown or Fuzhou Score Breakdown
    const hasHkBreakdown = Boolean(hkScore && Array.isArray(hkScore.breakdown) && hkScore.breakdown.length > 0 && result.type !== 'draw');
    const hasFzBreakdown = Boolean(fzScore && Array.isArray(fzScore.breakdown) && fzScore.breakdown.length > 0 && result.type !== 'draw');
    el.roundEndHkSection.classList.toggle('hidden', !(hasHkBreakdown || hasFzBreakdown));
    if (el.roundEndHkTitle) {
      el.roundEndHkTitle.textContent = hasFzBreakdown ? 'Score Breakdown' : 'Fan Breakdown';
    }
    if (hasHkBreakdown) {
      const capped = hkScore.cappedFan;
      const raw = hkScore.rawFan;
      if (hkScore.isLimit) {
        el.roundEndFanTotal.textContent = `Limit · ${capped}F`;
      } else if (typeof raw === 'number' && raw > capped) {
        el.roundEndFanTotal.textContent = `${capped}F (capped from ${raw}F)`;
      } else {
        el.roundEndFanTotal.textContent = `${capped}F total`;
      }

      for (const item of hkScore.breakdown) {
        const li = makeEl('li', 'fan-item');
        const nameWrap = makeEl('span', 'fan-item-name');
        nameWrap.appendChild(document.createTextNode(item.name || item.id || 'Pattern'));
        if (item.zh) {
          nameWrap.appendChild(makeEl('span', 'guide-zh', item.zh));
        }
        if (item.note) {
          nameWrap.appendChild(makeEl('span', 'guide-note-cell', ` · ${item.note}`));
        }
        li.appendChild(nameWrap);
        li.appendChild(makeEl('span', 'fan-item-val', `+${item.fan}F`));
        el.roundEndFanList.appendChild(li);
      }
    } else if (hasFzBreakdown) {
      el.roundEndFanTotal.textContent = result.type === 'discard_win'
        ? `${fzScore.baseSum} × ${fzScore.multiplier} = ${fzScore.unitScore} (×3 = ${fzScore.unitScore * 3} shooter)`
        : `${fzScore.baseSum} × ${fzScore.multiplier} = ${fzScore.unitScore}/seat`;
      for (const item of fzScore.breakdown) {
        const li = makeEl('li', 'fan-item');
        const nameWrap = makeEl('span', 'fan-item-name');
        nameWrap.appendChild(document.createTextNode(item.name || item.id || 'Bonus'));
        if (item.zh) {
          nameWrap.appendChild(makeEl('span', 'guide-zh', item.zh));
        }
        if (item.note) {
          nameWrap.appendChild(makeEl('span', 'guide-note-cell', ` · ${item.note}`));
        }
        li.appendChild(nameWrap);
        li.appendChild(makeEl('span', 'fan-item-val', `+${item.value}`));
        el.roundEndFanList.appendChild(li);
      }
      const multLi = makeEl('li', 'fan-item');
      const multName = makeEl('span', 'fan-item-name');
      multName.appendChild(document.createTextNode(fzScore.winName || 'Win Multiplier'));
      if (fzScore.winZh) multName.appendChild(makeEl('span', 'guide-zh', fzScore.winZh));
      multLi.appendChild(multName);
      multLi.appendChild(makeEl('span', 'fan-item-val', `×${fzScore.multiplier}`));
      el.roundEndFanList.appendChild(multLi);
    }

    // Point Deltas (HK & Fuzhou)
    const showDeltas = Boolean(scoreObj && Array.isArray(scoreObj.pointDeltas) && scoreObj.pointDeltas.length === 4);
    el.roundEndDeltasSection.classList.toggle('hidden', !showDeltas);
    if (showDeltas) {
      for (let i = 0; i < 4; i++) {
        const s = seats[i] || { seat: i, name: `Seat ${i}` };
        const delta = scoreObj.pointDeltas[i] || 0;
        const updated = Array.isArray(scoreObj.updatedScores) && typeof scoreObj.updatedScores[i] === 'number'
          ? scoreObj.updatedScores[i]
          : s.score;
        const card = makeEl('div', 'delta-card');
        card.appendChild(makeEl('span', 'delta-name', `${WINDS[displayWindIndex(s, state)]} · ${s.name}`));
        const deltaStr = delta > 0 ? `+${delta}` : String(delta);
        const deltaCls = delta > 0 ? 'delta-val is-pos' : delta < 0 ? 'delta-val is-neg' : 'delta-val';
        card.appendChild(makeEl('span', deltaCls, deltaStr));
        if (typeof updated === 'number') {
          card.appendChild(makeEl('span', 'delta-score', `Total: ${updated}`));
        }
        el.roundEndDeltas.appendChild(card);
      }
    }

    // HK Final Standings (after South-4)
    const standings = matchComplete && Array.isArray(result.finalStandings) ? result.finalStandings : null;
    el.roundEndStandingsSection.classList.toggle('hidden', !standings);
    if (standings) {
      standings.forEach((entry, idx) => {
        const seatObj = seats[entry.seat] || {};
        const name = entry.name || seatObj.name || `Seat ${entry.seat}`;
        const li = makeEl('li', idx === 0 ? 'standing-row is-first' : 'standing-row');
        li.appendChild(makeEl('span', 'standing-rank', `#${idx + 1}`));
        li.appendChild(makeEl('span', 'standing-name', name));
        li.appendChild(makeEl('span', 'standing-score', `${entry.score} pts`));
        el.roundEndStandings.appendChild(li);
      });
    }

    el.roundEndHostControls.classList.toggle('hidden', !state.isHost);
    el.roundEndWaiting.classList.toggle('hidden', Boolean(state.isHost));
    el.playAgainBtn.classList.toggle('hidden', matchComplete);
    el.newMatchBtn.classList.toggle('hidden', !matchComplete);
    el.playAgainBtn.disabled = app.superseded;
    el.newMatchBtn.disabled = app.superseded;
    el.returnLobbyBtn.disabled = app.superseded;

    el.roundEndModal.classList.remove('hidden');
  }

  function isHkGuideOpen() {
    return Boolean(el.hkGuideModal && !el.hkGuideModal.classList.contains('hidden'));
  }

  function closeHkGuide() {
    if (!el.hkGuideModal) return;
    el.hkGuideModal.classList.add('hidden');
  }

  function openHkGuide() {
    if (!el.hkGuideModal) return;
    const requestIsFuzhou = isFuzhouMode(app.state);
    if (requestIsFuzhou) {
      if (el.hkGuideBadge) el.hkGuideBadge.textContent = 'Fuzhou Mahjong · 144 Tiles';
      const startPts = (app.fuzhouGuideData && app.fuzhouGuideData.startingPoints) || 500;
      const basePts = (app.fuzhouGuideData && app.fuzhouGuideData.basePoints) || 3;
      const deadWall = (app.fuzhouGuideData && app.fuzhouGuideData.baseReservedWall) || 18;
      el.hkGuideActiveRules.textContent = `16-tile hand · Jin wildcard · Base ${basePts} · ${deadWall} reserved wall · ${startPts} starting pts`;
      el.hkGuideModal.classList.remove('hidden');
      if (el.hkGuideCloseBtn) el.hkGuideCloseBtn.focus();

      if (app.fuzhouGuideData) {
        renderFuzhouGuideContent(app.fuzhouGuideData);
        return;
      }
      clearChildren(el.hkGuideBody);
      el.hkGuideBody.appendChild(makeEl('p', 'guide-status', 'Loading scoring guide…'));
      if (app.fuzhouGuideLoading) return;
      app.fuzhouGuideLoading = true;

      fetch('/api/guide/fuzhou', { headers: { Accept: 'application/json' } })
        .then((res) => {
          if (!res.ok) throw new Error(`HTTP ${res.status}`);
          return res.json();
        })
        .then((data) => {
          app.fuzhouGuideLoading = false;
          app.fuzhouGuideData = data;
          if (!isHkGuideOpen() || isFuzhouMode(app.state) !== requestIsFuzhou) return;
          const activeStart = data && data.startingPoints ? data.startingPoints : 500;
          const activeBase = data && data.basePoints ? data.basePoints : 3;
          const activeDead = data && data.baseReservedWall ? data.baseReservedWall : 18;
          el.hkGuideActiveRules.textContent = `16-tile hand · Jin wildcard · Base ${activeBase} · ${activeDead} reserved wall · ${activeStart} starting pts`;
          renderFuzhouGuideContent(data);
        })
        .catch(() => {
          app.fuzhouGuideLoading = false;
          if (!isHkGuideOpen() || isFuzhouMode(app.state) !== requestIsFuzhou) return;
          clearChildren(el.hkGuideBody);
          const errP = makeEl('p', 'guide-status', 'Could not load scoring guide.');
          const retryBtn = makeEl('button', 'btn btn-secondary btn-sm', 'Retry');
          retryBtn.type = 'button';
          retryBtn.style.alignSelf = 'center';
          retryBtn.addEventListener('click', openHkGuide);
          el.hkGuideBody.appendChild(errP);
          el.hkGuideBody.appendChild(retryBtn);
        });
      return;
    }

    if (el.hkGuideBadge) el.hkGuideBadge.textContent = 'Hong Kong Old Style · 144 Tiles';
    const cfg = (app.state && app.state.config) || { minFan: 3, maxFan: 10 };
    const startPts = (app.hkGuideData && app.hkGuideData.startingPoints) || 500;
    el.hkGuideActiveRules.textContent = `Active table: ${cfg.minFan}F min · ${cfg.maxFan}F cap · ${startPts} starting pts`;
    el.hkGuideModal.classList.remove('hidden');
    if (el.hkGuideCloseBtn) el.hkGuideCloseBtn.focus();

    if (app.hkGuideData) {
      renderHkGuideContent(app.hkGuideData);
      return;
    }
    clearChildren(el.hkGuideBody);
    el.hkGuideBody.appendChild(makeEl('p', 'guide-status', 'Loading scoring guide…'));
    if (app.hkGuideLoading) return;
    app.hkGuideLoading = true;

    fetch('/api/guide/hk-old-style', { headers: { Accept: 'application/json' } })
      .then((res) => {
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        return res.json();
      })
      .then((data) => {
        app.hkGuideLoading = false;
        app.hkGuideData = data;
        if (!isHkGuideOpen() || isFuzhouMode(app.state) !== requestIsFuzhou) return;
        const activeStart = data && data.startingPoints ? data.startingPoints : 500;
        const activeCfg = (app.state && app.state.config) || cfg;
        el.hkGuideActiveRules.textContent = `Active table: ${activeCfg.minFan}F min · ${activeCfg.maxFan}F cap · ${activeStart} starting pts`;
        renderHkGuideContent(data);
      })
      .catch(() => {
        app.hkGuideLoading = false;
        if (!isHkGuideOpen() || isFuzhouMode(app.state) !== requestIsFuzhou) return;
        clearChildren(el.hkGuideBody);
        const errP = makeEl('p', 'guide-status', 'Could not load scoring guide.');
        const retryBtn = makeEl('button', 'btn btn-secondary btn-sm', 'Retry');
        retryBtn.type = 'button';
        retryBtn.style.alignSelf = 'center';
        retryBtn.addEventListener('click', openHkGuide);
        el.hkGuideBody.appendChild(errP);
        el.hkGuideBody.appendChild(retryBtn);
      });
  }

  function buildGuidePatternSection(title, items) {
    const sec = makeEl('section', 'guide-section');
    sec.appendChild(makeEl('h3', '', title));
    const table = makeEl('table', 'guide-table');
    const thead = makeEl('thead');
    const hr = makeEl('tr');
    hr.appendChild(makeEl('th', '', 'Pattern'));
    const fanTh = makeEl('th', 'num', 'Fan');
    hr.appendChild(fanTh);
    hr.appendChild(makeEl('th', '', 'Notes'));
    thead.appendChild(hr);
    table.appendChild(thead);

    const tbody = makeEl('tbody');
    for (const item of items) {
      const tr = makeEl('tr');
      const nameTd = makeEl('td');
      nameTd.appendChild(document.createTextNode(item.name || item.id || ''));
      if (item.zh) {
        nameTd.appendChild(makeEl('span', 'guide-zh', item.zh));
      }
      tr.appendChild(nameTd);
      tr.appendChild(makeEl('td', 'num', `${item.fan}F`));
      tr.appendChild(makeEl('td', 'guide-note-cell', item.note || item.description || ''));
      tbody.appendChild(tr);
    }
    table.appendChild(tbody);
    sec.appendChild(table);
    return sec;
  }

  function renderHkGuideContent(data) {
    clearChildren(el.hkGuideBody);
    const guide = (data && data.guide) || {};
    const cfg = (app.state && app.state.config) || { minFan: 3, maxFan: 10 };
    const minFan = typeof cfg.minFan === 'number' ? cfg.minFan : 3;
    const maxFan = typeof cfg.maxFan === 'number' ? cfg.maxFan : 10;

    if (Array.isArray(guide.limitHands) && guide.limitHands.length > 0) {
      el.hkGuideBody.appendChild(buildGuidePatternSection('Limit Hands', guide.limitHands));
    }
    if (Array.isArray(guide.patterns) && guide.patterns.length > 0) {
      el.hkGuideBody.appendChild(buildGuidePatternSection('Scoring Patterns', guide.patterns));
    }
    if (Array.isArray(guide.flowers) && guide.flowers.length > 0) {
      el.hkGuideBody.appendChild(buildGuidePatternSection('Flowers & Seasons', guide.flowers));
    }

    const payoutTable = Array.isArray(data && data.payoutTable)
      ? data.payoutTable
      : Array.isArray(guide.payoutTable)
        ? guide.payoutTable
        : [];

    if (payoutTable.length > 0) {
      const sec = makeEl('section', 'guide-section');
      sec.appendChild(makeEl('h3', '', 'Payout Table (Full Shooter)'));
      const table = makeEl('table', 'guide-table');
      const thead = makeEl('thead');
      const hr = makeEl('tr');
      hr.appendChild(makeEl('th', 'num', 'Fan'));
      hr.appendChild(makeEl('th', 'num', 'Self-Draw (each)'));
      hr.appendChild(makeEl('th', 'num', 'Self-Draw (total)'));
      hr.appendChild(makeEl('th', 'num', 'Discard (shooter)'));
      thead.appendChild(hr);
      table.appendChild(thead);

      const tbody = makeEl('tbody');
      payoutTable.forEach((entry, idx) => {
        const fan = typeof entry === 'number' ? idx : entry.fan;
        const perOpp = typeof entry === 'number'
          ? entry
          : (typeof entry.selfDrawPerOpponent === 'number' ? entry.selfDrawPerOpponent : entry.perOpponent);
        const totalSd = typeof entry === 'object' && typeof entry.selfDrawTotal === 'number'
          ? entry.selfDrawTotal
          : perOpp * 3;
        const shooter = typeof entry === 'object' && typeof entry.discardPayout === 'number'
          ? entry.discardPayout
          : perOpp * 2;
        const tr = makeEl('tr');
        if (fan === minFan) tr.classList.add('guide-row-min');
        else if (fan > maxFan) tr.classList.add('guide-row-capped');
        tr.appendChild(makeEl('td', 'num', `${fan}F`));
        tr.appendChild(makeEl('td', 'num', String(perOpp)));
        tr.appendChild(makeEl('td', 'num', String(totalSd)));
        tr.appendChild(makeEl('td', 'num', String(shooter)));
        tbody.appendChild(tr);
      });
      table.appendChild(tbody);
      sec.appendChild(table);
      el.hkGuideBody.appendChild(sec);
    }

    if (Array.isArray(guide.notes) && guide.notes.length > 0) {
      const sec = makeEl('section', 'guide-section');
      sec.appendChild(makeEl('h3', '', 'Notes'));
      const ul = makeEl('ul', 'guide-notes-list');
      for (const note of guide.notes) {
        ul.appendChild(makeEl('li', '', typeof note === 'string' ? note : String(note.text || note.note || '')));
      }
      sec.appendChild(ul);
      el.hkGuideBody.appendChild(sec);
    }
  }

  function renderFuzhouGuideContent(data) {
    clearChildren(el.hkGuideBody);
    const guide = (data && data.guide) || {};

    if (Array.isArray(guide.winTiers) && guide.winTiers.length > 0) {
      const sec = makeEl('section', 'guide-section');
      sec.appendChild(makeEl('h3', '', 'Win Multipliers'));
      const table = makeEl('table', 'guide-table');
      const thead = makeEl('thead');
      const hr = makeEl('tr');
      hr.appendChild(makeEl('th', '', 'Win Type'));
      hr.appendChild(makeEl('th', 'num', 'Mult'));
      hr.appendChild(makeEl('th', '', 'Rule'));
      thead.appendChild(hr);
      table.appendChild(thead);
      const tbody = makeEl('tbody');
      for (const item of guide.winTiers) {
        const tr = makeEl('tr');
        const td = makeEl('td');
        td.appendChild(document.createTextNode(item.name || ''));
        if (item.zh) td.appendChild(makeEl('span', 'guide-zh', item.zh));
        tr.appendChild(td);
        tr.appendChild(makeEl('td', 'num', `×${item.multiplier}`));
        tr.appendChild(makeEl('td', 'guide-note-cell', item.description || ''));
        tbody.appendChild(tr);
      }
      table.appendChild(tbody);
      sec.appendChild(table);
      el.hkGuideBody.appendChild(sec);
    }

    if (Array.isArray(guide.bonuses) && guide.bonuses.length > 0) {
      const sec = makeEl('section', 'guide-section');
      sec.appendChild(makeEl('h3', '', 'Additive Base Points'));
      const table = makeEl('table', 'guide-table');
      const thead = makeEl('thead');
      const hr = makeEl('tr');
      hr.appendChild(makeEl('th', '', 'Component'));
      hr.appendChild(makeEl('th', 'num', 'Pts'));
      hr.appendChild(makeEl('th', '', 'Rule'));
      thead.appendChild(hr);
      table.appendChild(thead);
      const tbody = makeEl('tbody');
      for (const item of guide.bonuses) {
        const tr = makeEl('tr');
        const td = makeEl('td');
        td.appendChild(document.createTextNode(item.name || ''));
        if (item.zh) td.appendChild(makeEl('span', 'guide-zh', item.zh));
        tr.appendChild(td);
        tr.appendChild(makeEl('td', 'num', `+${item.value}`));
        tr.appendChild(makeEl('td', 'guide-note-cell', item.description || ''));
        tbody.appendChild(tr);
      }
      table.appendChild(tbody);
      sec.appendChild(table);
      el.hkGuideBody.appendChild(sec);
    }

    if (Array.isArray(guide.notes) && guide.notes.length > 0) {
      const sec = makeEl('section', 'guide-section');
      sec.appendChild(makeEl('h3', '', 'Rules Summary'));
      const ul = makeEl('ul', 'guide-notes-list');
      for (const note of guide.notes) {
        ul.appendChild(makeEl('li', '', String(note)));
      }
      sec.appendChild(ul);
      el.hkGuideBody.appendChild(sec);
    }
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
      // Game start sequence (strictly Lobby -> Play or Round End -> Play Again / New Match)
      const startedFreshHand =
        nextState.phase === 'AWAIT_DISCARD' &&
        (prevState.phase === 'LOBBY' || prevState.phase === 'ROUND_END');
      if (startedFreshHand) {
        clearWinAnimation(false);
        triggerGameStartSequence(nextState, prevState.phase);
      }

      // Round-end cues (Win / Exhaustive Draw)
      const enteredRoundEnd =
        prevState.phase !== 'ROUND_END' &&
        nextState.phase === 'ROUND_END' &&
        Boolean(nextState.roundResult);

      if (enteredRoundEnd) {
        clearGameStartSequence();
        clearFlowerDrawAnimation();
        triggerWinAnimation(nextState);
      }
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

      // Detect newly drawn bonus tiles (HK Flowers/Seasons & Fuzhou Honors/Flowers/Seasons)
      let drewBonusForMe = false;
      if (isScoredMode(nextState) && Array.isArray(nextState.seats)) {
        const myNewFlowers = [];
        for (let s = 0; s < 4; s++) {
          const prevSeat = prevState && Array.isArray(prevState.seats) ? prevState.seats[s] : null;
          const prevIds = new Set(
            !startedFreshHand && prevSeat && Array.isArray(prevSeat.flowers)
              ? prevSeat.flowers.map((t) => t.id)
              : []
          );
          const nextFlowers =
            nextState.seats[s] && Array.isArray(nextState.seats[s].flowers)
              ? nextState.seats[s].flowers
              : [];
          for (const ft of nextFlowers) {
            if (!prevIds.has(ft.id) && !startedFreshHand) {
              app.pendingNewFlowerIds.add(ft.id);
              if (s === nextState.mySeat) {
                myNewFlowers.push(ft);
              }
            }
          }
        }
        if (myNewFlowers.length > 0 && nextState.phase !== 'ROUND_END') {
          drewBonusForMe = true;
          triggerFlowerDrawAnimation(myNewFlowers);
          app.pendingBonusRedraw = true;
        }
      }

      // Soft tick when drawing a tile on your turn (normal draw or Kong replacement)
      const isNewSelfDraw =
        !startedFreshHand &&
        !drewBonusForMe &&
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
      clearGameStartSequence();
      clearFlowerDrawAnimation();
      clearWinAnimation(false);
      updateFanTrackerToggleUI();
      renderLobby();
    } else {
      updateFanTrackerToggleUI();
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
      clearGameStartSequence();
      clearFlowerDrawAnimation();
      clearWinAnimation(false);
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
  if (el.settingsBtnLobby) el.settingsBtnLobby.addEventListener('click', openSettings);
  if (el.settingsBtnTable) el.settingsBtnTable.addEventListener('click', openSettings);
  if (el.settingsCloseBtn) el.settingsCloseBtn.addEventListener('click', closeSettings);
  if (el.settingsModal) {
    el.settingsModal.addEventListener('click', (ev) => {
      if (ev.target === el.settingsModal) closeSettings();
    });
  }
  if (el.settingsSoundToggle) el.settingsSoundToggle.addEventListener('click', handleSoundToggle);
  if (el.styleClassicBtn) {
    el.styleClassicBtn.addEventListener('click', () => handleVisualStyleChange('classic'));
  }
  if (el.styleMinimalBtn) {
    el.styleMinimalBtn.addEventListener('click', () => handleVisualStyleChange('minimal'));
  }
  if (el.settingsFanTrackerToggle) {
    el.settingsFanTrackerToggle.addEventListener('click', handleFanTrackerToggle);
  }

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

  function emitRoomConfig(nextConfig) {
    if (app.superseded || !app.state || !app.state.isHost) return;
    emitWithAck('room:setConfig', nextConfig, (res) => {
      if (!res.ok) {
        showError(res.message || 'Could not update room rules.');
        renderLobby();
      }
    });
  }

  el.variantBarebonesBtn.addEventListener('click', () => {
    emitRoomConfig({ variant: 'barebones-v1' });
  });
  el.variantHkBtn.addEventListener('click', () => {
    emitRoomConfig({
      variant: 'hk-old-style',
      minFan: Number(el.hkMinFanSelect.value),
      maxFan: Number(el.hkMaxFanSelect.value),
    });
  });
  if (el.variantFuzhouBtn) {
    el.variantFuzhouBtn.addEventListener('click', () => {
      emitRoomConfig({ variant: 'fuzhou' });
    });
  }
  el.hkMinFanSelect.addEventListener('change', () => {
    emitRoomConfig({
      variant: 'hk-old-style',
      minFan: Number(el.hkMinFanSelect.value),
      maxFan: Number(el.hkMaxFanSelect.value),
    });
  });
  el.hkMaxFanSelect.addEventListener('change', () => {
    emitRoomConfig({
      variant: 'hk-old-style',
      minFan: Number(el.hkMinFanSelect.value),
      maxFan: Number(el.hkMaxFanSelect.value),
    });
  });

  if (el.hkGuideBtn) el.hkGuideBtn.addEventListener('click', openHkGuide);
  if (el.hkGuideCloseBtn) el.hkGuideCloseBtn.addEventListener('click', closeHkGuide);
  if (el.hkGuideModal) {
    el.hkGuideModal.addEventListener('click', (ev) => {
      if (ev.target === el.hkGuideModal) {
        closeHkGuide();
      }
    });
  }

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

  el.newMatchBtn.addEventListener('click', () => {
    if (app.superseded) return;
    el.newMatchBtn.disabled = true;
    emitWithAck('room:newMatch', {}, (res) => {
      if (!res.ok) {
        if (!app.superseded) el.newMatchBtn.disabled = false;
        showError(res.message || 'Could not start new match.');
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

  if (el.winOverlay) {
    el.winOverlay.addEventListener('click', () => {
      clearWinAnimation(true);
    });
  }

  // Keyboard shortcuts: Escape closes modals first, then clears picker/selection; Enter discards selected tile
  document.addEventListener('keydown', (ev) => {
    if (isWinOverlayOpen() && (ev.key === 'Escape' || ev.key === 'Enter' || ev.key === ' ')) {
      ev.preventDefault();
      clearWinAnimation(true);
      return;
    }
    if (ev.key === 'Escape' && isSettingsOpen()) {
      ev.preventDefault();
      closeSettings();
      return;
    }
    if (ev.key === 'Escape' && isHkGuideOpen()) {
      ev.preventDefault();
      closeHkGuide();
      return;
    }
    if (isSettingsOpen() || isHkGuideOpen() || app.superseded) return;
    const tag = ev.target && ev.target.tagName ? ev.target.tagName.toLowerCase() : '';
    if (tag === 'input' || tag === 'textarea' || tag === 'select') return;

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
  applyVisualStyle(loadVisualStyle(), false);
  updateConnectionPills(socket.connected ? 'connected' : 'connecting');
  updateSoundButtons();
  updateFanTrackerToggleUI();
  renderLobby();
})();
