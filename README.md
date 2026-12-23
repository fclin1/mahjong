# Multiplayer Mahjong (V1)

Minimalist, server-authoritative 136-tile online multiplayer Mahjong run from a single Node.js process with zero build step and inline SVG tiles.

## Quick Start

Requires Node.js `>= 20`.

```bash
# 1. Install runtime dependencies (express, socket.io)
npm install

# 2. Start the server (defaults to port 3000; override with PORT)
node server.js
```

Open `http://localhost:3000` in your browser. Create a room, add AI bots or invite friends with the 5-character room code, and start once all 4 seats are filled.

## Running Tests

```bash
npm test
```

Syntax check all backend and frontend modules:

```bash
node --check server.js game/tiles.js game/hkScoring.js game/rules.js game/bot.js game/engine.js public/js/tiles.js public/js/audio.js public/js/game.js
```

## Project Structure

```text
server.js              # Express static server (public/ only) + Socket.IO transport
game/                  # Pure rules, HK scoring, bot heuristics, and game state machine
public/
  index.html           # Single-page lobby & tabletop shell
  css/style.css        # Tabletop layout, skins, and animations
  js/                  # tiles.js, audio.js, game.js
  assets/              # Classic WebP tabletop & tile sprites
test/                  # Node built-in test runner suite (node --test)
docs/                  # Intent, specs, and task plans
```

## Sharing with Friends (Cloudflare Tunnel)

The server is single-origin (same host for HTTP static assets and Socket.IO WebSocket/polling), so it works directly behind a quick tunnel:

```bash
cloudflared tunnel --url http://localhost:3000
```

Share the generated `https://*.trycloudflare.com` URL with your friends.

## Game Variants & Adding Rules

In the lobby, the host can choose between two built-in variants:

- **`barebones-v1` (default):** 136-tile standalone hands (`4 melds + 1 pair`, no scoring or flowers).
- **`hk-old-style`:** 144-tile Hong Kong Old Style with Flowers & Seasons (`梅蘭菊竹` / `春夏秋冬`), East/South round progression, dealer retention, running point balances (starting at 500), configurable **Min Fan** (`0–5`, default `3`) and **Max Fan Limit** (`8 / 10 / 13`, default `10`), full-shooter payouts, and an in-match Scoring Guide served from `GET /api/guide/hk-old-style`.

Win checks, `Chi`/`Pong`/`Kong` validators, `wallRemaining === 0` handling, and claim priority live in [`game/rules.js`](game/rules.js), and Hong Kong scoring/payouts/guide data live in [`game/hkScoring.js`](game/hkScoring.js) so future variants (Riichi, Taiwanese, custom scoring) can plug into the same engine, transport, and UI.
