'use strict';

const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');
const express = require('express');
const { Server } = require('socket.io');
const { HK_MIN_FAN_OPTIONS, HK_MAX_FAN_OPTIONS } = require('../game/rules');
const { HK_SCORING_GUIDE, HK_PAYOUT_TABLE, STARTING_POINTS } = require('../game/hkScoring');
const {
  FUZHOU_SCORING_GUIDE,
  STARTING_POINTS: FUZHOU_STARTING_POINTS,
  BASE_POINTS: FUZHOU_BASE_POINTS,
  BASE_RESERVED_WALL: FUZHOU_BASE_RESERVED_WALL,
} = require('../game/fuzhouScoring');
const { listScenarioMeta, buildScenario } = require('../test/visual/scenarios');

const PUBLIC_DIR = path.join(__dirname, '..', 'public');
const INDEX_HTML_PATH = path.join(PUBLIC_DIR, 'index.html');
const DEFAULT_PORT = 3099;

function buildDevToolbarSnippet(scenariosJson) {
  return `
<!-- dev-only visual preview toolbar (injected by scripts/visual-preview.js) -->
<style>
  #mj-preview-bar {
    position: fixed;
    left: 12px;
    bottom: 12px;
    z-index: 99999;
    display: flex;
    align-items: center;
    gap: 8px;
    padding: 6px 10px;
    background: rgba(12, 18, 16, 0.92);
    border: 1px solid rgba(255, 255, 255, 0.18);
    border-radius: 10px;
    color: #eef3ef;
    font: 12px/1.2 system-ui, -apple-system, sans-serif;
    box-shadow: 0 8px 24px rgba(0,0,0,0.45);
    backdrop-filter: blur(8px);
  }
  #mj-preview-bar select, #mj-preview-bar button {
    background: #1d2b26;
    color: #eef3ef;
    border: 1px solid rgba(255, 255, 255, 0.2);
    border-radius: 6px;
    padding: 4px 8px;
    font: inherit;
    cursor: pointer;
  }
  #mj-preview-bar button:hover { background: #294038; }
  #mj-preview-bar button.is-active { background: #c9a24b; color: #111; border-color: #e6c675; font-weight: 600; }
  #mj-preview-bar .mj-sep { width: 1px; height: 18px; background: rgba(255,255,255,0.18); }
</style>
<script>
(function () {
  const params = new URLSearchParams(location.search);
  const scenarios = ${scenariosJson};
  const showToolbar = params.get('toolbar') !== '0';
  const manualMode = params.get('manual') === '1';
  let currentId = params.get('scenario') || (scenarios[0] && scenarios[0].id) || 'hk-self-draw-win';
  let currentView = params.get('view') || 'overlay';

  function emitPreview(id, view) {
    currentId = id;
    currentView = view;
    const url = new URL(location.href);
    url.searchParams.set('scenario', id);
    url.searchParams.set('view', view);
    history.replaceState(null, '', url);
    window.__mjPreviewState = { id, view, triggeredAt: performance.now() };
    document.dispatchEvent(new CustomEvent('mj-preview-request', { detail: { id, view } }));
  }

  function installSocketHook() {
    if (typeof io !== 'function') return;
    const wait = setInterval(() => {
      if (!window.performance) return;
      clearInterval(wait);
    }, 10);
    const origIo = window.io;
    let activeSocket = null;
    window.__mjPreviewTrigger = function (id, view) {
      const targetId = id || currentId;
      const targetView = view || currentView;
      if (activeSocket) {
        activeSocket.emit('preview:load', { id: targetId, view: targetView });
      }
    };
    window.__mjPreviewConnected = new Promise((resolve) => {
      window.io = function () {
        const s = origIo.apply(this, arguments);
        activeSocket = s;
        s.on('connect', () => {
          resolve(s);
          if (!manualMode) {
            s.emit('preview:load', { id: currentId, view: currentView });
          }
        });
        s.on('preview:skip-overlay', () => {
          const ov = document.getElementById('win-overlay');
          if (ov && !ov.classList.contains('hidden')) {
            ov.click();
          }
        });
        return s;
      };
    });
    document.addEventListener('mj-preview-request', (e) => {
      if (activeSocket && activeSocket.connected) {
        activeSocket.emit('preview:load', e.detail);
      }
    });
  }

  installSocketHook();

  if (!showToolbar) return;

  window.addEventListener('DOMContentLoaded', () => {
    const bar = document.createElement('div');
    bar.id = 'mj-preview-bar';

    const prevBtn = document.createElement('button');
    prevBtn.textContent = '←';
    prevBtn.title = 'Previous scenario (ArrowLeft)';

    const select = document.createElement('select');
    for (const s of scenarios) {
      const opt = document.createElement('option');
      opt.value = s.id;
      opt.textContent = s.label;
      if (s.id === currentId) opt.selected = true;
      select.appendChild(opt);
    }

    const nextBtn = document.createElement('button');
    nextBtn.textContent = '→';
    nextBtn.title = 'Next scenario (ArrowRight)';

    const sep = document.createElement('span');
    sep.className = 'mj-sep';

    const overlayBtn = document.createElement('button');
    overlayBtn.textContent = 'Overlay';
    overlayBtn.classList.toggle('is-active', currentView === 'overlay');

    const modalBtn = document.createElement('button');
    modalBtn.textContent = 'Modal';
    modalBtn.classList.toggle('is-active', currentView === 'modal');

    const replayBtn = document.createElement('button');
    replayBtn.textContent = 'Replay';

    function sync(id, view) {
      select.value = id;
      overlayBtn.classList.toggle('is-active', view === 'overlay');
      modalBtn.classList.toggle('is-active', view === 'modal');
      emitPreview(id, view);
    }

    function step(delta) {
      const idx = scenarios.findIndex((s) => s.id === currentId);
      const nextIdx = (idx + delta + scenarios.length) % scenarios.length;
      sync(scenarios[nextIdx].id, currentView);
    }

    prevBtn.onclick = () => step(-1);
    nextBtn.onclick = () => step(1);
    select.onchange = () => sync(select.value, currentView);
    overlayBtn.onclick = () => sync(currentId, 'overlay');
    modalBtn.onclick = () => sync(currentId, 'modal');
    replayBtn.onclick = () => emitPreview(currentId, currentView);

    window.addEventListener('keydown', (e) => {
      if (e.target && (e.target.tagName === 'SELECT' || e.target.tagName === 'INPUT')) return;
      if (e.key === 'ArrowLeft') step(-1);
      if (e.key === 'ArrowRight') step(1);
      if (e.key === 'r' || e.key === 'R') emitPreview(currentId, currentView);
    });

    bar.append(prevBtn, select, nextBtn, sep, overlayBtn, modalBtn, replayBtn);
    document.body.appendChild(bar);
  });
})();
</script>
`;
}

function createPreviewServer() {
  const app = express();
  app.disable('x-powered-by');

  const scenarios = listScenarioMeta();
  const rawHtml = fs.readFileSync(INDEX_HTML_PATH, 'utf8');
  // Inject preview hook before game.js so window.io is wrapped before game.js calls io()
  const snippet = buildDevToolbarSnippet(JSON.stringify(scenarios));
  const injectedHtml = rawHtml.includes('<script src="/js/game.js">')
    ? rawHtml.replace('<script src="/js/game.js">', `${snippet}\n  <script src="/js/game.js">`)
    : rawHtml.replace('</body>', `${snippet}\n</body>`);

  app.get('/', (_req, res) => {
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.status(200).send(injectedHtml);
  });

  app.get('/favicon.ico', (_req, res) => {
    res.status(204).end();
  });

  app.get('/api/scenarios', (_req, res) => {
    res.status(200).json({ scenarios });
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

  app.use(express.static(PUBLIC_DIR, { dotfiles: 'ignore', index: false }));

  const server = http.createServer(app);
  const io = new Server(server);

  io.on('connection', (socket) => {
    let loadSeq = 0;

    socket.on('preview:load', (payload) => {
      const mySeq = ++loadSeq;
      const id = payload && typeof payload.id === 'string' ? payload.id : 'hk-self-draw-win';
      const view = payload && payload.view === 'modal' ? 'modal' : 'overlay';

      let built;
      try {
        built = buildScenario(id);
      } catch (err) {
        console.error('[visual-preview]', err.message);
        return;
      }

      const emitTarget = () => {
        if (mySeq !== loadSeq) return;
        const fresh = { ...built.state, serverNowMs: Date.now() };
        if (fresh.phase === 'CLAIM_WINDOW') {
          fresh.claimDeadlineMs = fresh.serverNowMs + 12000;
        }
        socket.emit('room:state', fresh);
        if (built.kind === 'round-end' && view === 'modal') {
          setTimeout(() => {
            if (mySeq !== loadSeq) return;
            socket.emit('preview:skip-overlay');
          }, 30);
        }
      };

      // Use unique roomCode on replay/switch when prevState is provided so client resets cleanly.
      const syntheticRoomCode = `PV${String(mySeq).padStart(3, '0')}`;
      if (built.prevState) {
        const prev = { ...built.prevState, roomCode: syntheticRoomCode, serverNowMs: Date.now() };
        socket.emit('room:state', prev);
        setTimeout(() => {
          if (mySeq !== loadSeq) return;
          const next = { ...built.state, roomCode: syntheticRoomCode, serverNowMs: Date.now() };
          if (next.phase === 'CLAIM_WINDOW') {
            next.claimDeadlineMs = next.serverNowMs + 12000;
          }
          socket.emit('room:state', next);
          if (built.kind === 'round-end' && view === 'modal') {
            setTimeout(() => {
              if (mySeq !== loadSeq) return;
              socket.emit('preview:skip-overlay');
            }, 30);
          }
        }, 25);
      } else {
        built.state.roomCode = syntheticRoomCode;
        emitTarget();
      }
    });
  });

  function shutdown() {
    return new Promise((resolve) => io.close(() => resolve()));
  }

  return { app, server, io, shutdown };
}

if (require.main === module) {
  const port = Number(process.env.PORT) || DEFAULT_PORT;
  const { server, shutdown } = createPreviewServer();
  server.listen(port, () => {
    console.log(`Visual preview server running at http://localhost:${port}`);
    console.log('Use Left/Right arrows or the bottom toolbar to switch scenarios. Press R to replay.');
  });
  process.on('SIGINT', () => shutdown().finally(() => process.exit(0)));
  process.on('SIGTERM', () => shutdown().finally(() => process.exit(0)));
}

module.exports = { createPreviewServer };
