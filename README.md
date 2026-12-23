# Mahjong

Minimalist, server-authoritative online singleplayer or multiplayer Mahjong run from a single Node.js process (`express` + `socket.io`) with zero build step and zero database. Designed for playing with friends locally or over Cloudflare Tunnel.

## Features

- **Server-authoritative gameplay:** Shuffled wall, turn order, smart claim window (`15s` auto-pass timer with short-circuit resolution), `Win > Kong/Pong > Chi` priority, all three Kong types with tail replacement draws, `actionSeq` staleness guards, and per-seat filtered state snapshots (hidden hands never leak).
- **Two playable variants (Lobby picker):**
  - **`barebones-v1` (default):** 136-tile standalone hands (`4 melds + 1 pair`, self-draw & discard wins, no scoring or flowers).
  - **`hk-old-style`:** 144-tile Hong Kong Old Style with Flowers & Seasons (`梅蘭菊竹` / `春夏秋冬`, auto-replaced from the wall tail), East → South round progression with dealer retention on win/draw, running point balances (starting at `500`), configurable **Min Fan** (`0–5`, default `3`) and **Max Fan Limit** (`8 / 10 / 13`, default `10`), Full Shooter zero-sum payouts, South-4 match completion & final standings, and an in-match **Scoring Guide** served from `GET /api/guide/hk-old-style`.
- **Live HK Fan Tracker:** Translucent card in the player zone showing locked-in fans (flowers, dragons, round/seat winds, meld-locked limits) and provisional hints (`No Flowers`, `Concealed`, `All Pongs`, `All Chows`, `Half Flush` / `Full Flush` / `All Honors`), toggleable in **Settings** (hidden in Barebones mode).
- **Visual styles & Settings gear:** Switch live between **Classic** (WebP resin tiles + emerald woven felt tabletop with walnut/brass rail, automatic inline SVG fallback) and **Minimal** (crisp inline SVG vector tiles + smooth emerald gradient), plus **Sound Effects** and **HK Fan Tracker** toggles persisted in `localStorage`.
- **Procedural audio & animations:** Dependency-free Web Audio API **Classic Ivory** tile clacks and chimes (with mute toggle), plus non-blocking **Game Start**, **Flower/Season draw & replacement**, and perspective-aware **Winning / Dealt In** animations (`prefers-reduced-motion` supported).
- **Bots & reconnect resilience:** Server-side AI bots (`800–1500ms` delay) to fill empty seats, `localStorage` `playerToken` reconnect preserving seat/hand/host rights (superseding duplicate tabs cleanly), and a host **Replace with Bot** button for disconnected human seats.

## Quick Start

Requires Node.js `>= 20`.

```bash
# 1. Install runtime dependencies (express, socket.io)
npm install

# 2. Start the server (defaults to port 3000; override with PORT)
node server.js
```

Open `http://localhost:3000` in your browser. Create a room (5-character code excluding `0/O/1/I`), pick a variant, add AI bots or invite friends, and click **Start Game** once all 4 seats are filled.

## Running Tests & Syntax Checks

Runs Node's built-in test runner (`node --test`, 83 tests across 6 files covering tiles, rules, HK scoring, bot AI, engine state machine, static isolation, and Socket.IO polling):

```bash
npm test
```

Syntax check all backend and frontend modules:

```bash
node --check server.js game/tiles.js game/hkScoring.js game/rules.js game/bot.js game/engine.js public/js/tiles.js public/js/audio.js public/js/game.js
```

## Sharing with Friends (Cloudflare Tunnel)

The server is single-origin (same host for HTTP static assets and Socket.IO WebSocket/polling), so it works directly behind a quick tunnel:

```bash
# Install once on Windows (optional):
# winget install --id Cloudflare.cloudflared

cloudflared tunnel --url http://localhost:3000
```

Share the generated `https://*.trycloudflare.com` URL and your 5-character room code with your friends.

## Project Structure

```text
AGENTS.md              # Workspace rules (change approval & Conventional Commits)
server.js              # Express static server (public/ only), guide API, Socket.IO transport
game/
  tiles.js             # 136/144-tile deck, shuffle, sorting, bonus-tile helpers
  rules.js             # Variant seam: win checks, meld/Kong/Chi validators, priority
  hkScoring.js         # HK Old Style scorer, live fan tracker, payouts, and guide data
  bot.js               # Pure server-side AI heuristics
  engine.js            # Room/game state machine, actionSeq, timers, reconnect, snapshots
public/
  index.html           # Single-page lobby, tabletop, Settings, Guide, and overlays
  css/style.css        # Landscape-first tabletop layout, styles, mobile fallback, animations
  js/
    tiles.js           # Classic WebP + Minimal inline SVG tile renderer & style switcher
    audio.js           # Procedural Web Audio API Classic Ivory sound effects
    game.js            # Socket.IO client, reconnect, UI rendering, interactions
  assets/              # Classic WebP tabletop and tile sprites (43 tiles + felt board)
test/                  # Unit, engine, static-isolation, and Socket.IO smoke tests
docs/                  # Intent, specs (SPEC.md, SPEC-hk-variant.md), and task plans
```

## Adding Rule Variants

All win checks, `Chi`/`Pong`/`Kong` validators, `wallRemaining === 0` handling, and claim priority live in [`game/rules.js`](game/rules.js), and Hong Kong scoring/payouts/guide data live in [`game/hkScoring.js`](game/hkScoring.js). New variants (e.g., Riichi, Taiwanese, custom scoring) can plug into the same engine, transport, and UI without rewriting networking or layout. See [`docs/specs/SPEC.md`](docs/specs/SPEC.md) and [`docs/specs/SPEC-hk-variant.md`](docs/specs/SPEC-hk-variant.md) for contracts.
