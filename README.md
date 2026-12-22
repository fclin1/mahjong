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
node --check server.js game/tiles.js game/rules.js game/bot.js game/engine.js public/tiles.js public/game.js
```

## Sharing with Friends (Cloudflare Tunnel)

The server is single-origin (same host for HTTP static assets and Socket.IO WebSocket/polling), so it works directly behind a quick tunnel:

```bash
cloudflared tunnel --url http://localhost:3000
```

Share the generated `https://*.trycloudflare.com` URL with your friends.

## Adding Rule Variants

V1 implements barebones 136-tile Mahjong (`4 melds + 1 pair`, no scoring, flowers, special hands, or robbing the Kong). All win checks, `Chi`/`Pong`/`Kong` validators, `wallRemaining === 0` handling, and claim priority live in [`game/rules.js`](game/rules.js) so future rulesets (Hong Kong Old Style, Riichi, Taiwanese, scoring) can swap or wrap that module without rewriting the engine, server transport, or UI.
