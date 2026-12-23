# Implementation Plan: Multiplayer Mahjong Web App — V1

Source spec: [SPEC.md](../specs/SPEC.md)
Source intent: [mahjong-v1.md](../intent/mahjong-v1.md)
Task list target: [todo.md](todo.md)

## Overview

Build the V1 minimalist, server-authoritative multiplayer Mahjong web app on Node.js (`v22.14.0`) + Express + Socket.IO with zero build step and zero database. Pure game modules (`game/tiles.js`, `game/rules.js`, `game/bot.js`) form the foundation, followed by the stateful engine (`game/engine.js`) and HTTP/Socket.IO server (`server.js`), then the vanilla frontend (`public/index.html`, `public/style.css`, `public/tiles.js`, `public/game.js`), closing with end-to-end verification and documentation.

## Architecture Decisions

- **Pure-module core before networking:** Keep `tiles.js`, `rules.js`, and `bot.js` free of timers, sockets, and global state so they are deterministic, fast to unit-test with `node --test`, and easy to extend for future Mahjong variants.
- **Engine-owned timers & `actionSeq`:** Only `game/engine.js` owns `setTimeout` handles (claim deadline + staggered bot delays). Every state transition bumps `room.actionSeq` and clears obsolete timers, preventing stale clicks or late bot callbacks from corrupting game state.
- **Per-recipient filtered snapshots:** Every update emits a freshly sanitized `room:state` object directly to each player's socket — zero risk of leaking hidden hands, `drawnTileId`, or opponent `availableActions`.
- **Single-origin static serving:** Express serves only `public/`; the Socket.IO client loads from `/socket.io/socket.io.js` with no hardcoded hostnames, working identically on `http://localhost:3000` and over Cloudflare Tunnel HTTPS/WSS.
- **Inline SVG tile module:** `public/tiles.js` renders crisp vector tiles + subtle corner labels directly in DOM with zero external assets and consistent rendering across OSes.

## Dependency Graph

```text
package.json (express, socket.io)
    │
    └── game/tiles.js (136-tile model, shuffle, sort)
            │
            ├── game/rules.js (win check, discard/self claims, priority)
            │       │
            │       ├── game/bot.js (pure AI heuristics)
            │       │
            │       └── game/engine.js (state machine, actionSeq, timers, reconnect, snapshots)
            │               │
            │               └── server.js (Express static public/ + Socket.IO + validation + expiry)
            │
            └── public/tiles.js (inline SVG tile renderer + corner labels)
                    │
                    └── public/index.html + public/style.css + public/game.js
```

## Task Sequence

Full task definitions, acceptance criteria, and verification commands live in [todo.md](todo.md).

### Phase 1: Foundation & Pure Game Core
- Task 1: Project setup (`package.json`, dependencies) and `game/tiles.js` + tests
- Task 2: `game/rules.js` (win checker, all 3 Kongs, Chi/Pong, priority, wall=0 rules) + tests
- Task 3: `game/bot.js` (pure AI heuristic for discard, claims, self actions) + tests
- **Checkpoint 1:** Pure core unit tests pass (`npm test`)

### Phase 2: Authoritative Engine & Server Transport
- Task 4: `game/engine.js` core room/game lifecycle (lobby, bots, deal, draw/discard, smart claim window + short-circuit, all 3 Kongs, round end, Play Again, sanitized snapshots, `actionSeq`) + tests
- Task 5: `game/engine.js` reconnect (`playerToken`, host preservation, socket superseding), `replaceWithBot`, timer cleanup & idle expiry + tests
- Task 6: `server.js` (Express static `public/` only, Socket.IO event handlers, strict payload validation, room sweep, graceful shutdown) + smoke test
- **Checkpoint 2:** Full backend tests pass; server starts cleanly on port 3000

### Phase 3: Tabletop Frontend & Interactive UX
- Task 7: `public/tiles.js` (inline SVG generator for all 34 tile kinds, tile back, corner labels)
- Task 8: `public/index.html` + `public/style.css` (Lobby, landscape-first 4-seat tabletop, center hub, persistent action bar, picker overlay, modal, mobile fallback)
- Task 9: `public/game.js` (Socket.IO client, `localStorage` auto-reconnect, hand sort + separated 14th tile, click-select / click-again-discard, match highlights, persistent bar + multi-combo picker, countdown bar, callout pills, host bot-swap, round-end modal)
- **Checkpoint 3:** Full two-tab browser + mobile viewport end-to-end verification

### Phase 4: Hardening & Run Instructions
- Task 10: Security/privacy audit (no leaked hidden state, `textContent` XSS safety, static path isolation, room-code & payload edge cases), `README.md` (install/run/Cloudflare Tunnel instructions), final check
- **Checkpoint 4:** All `SPEC.md` success criteria verified

## Parallelization Opportunities

- Once Task 2 (`game/rules.js`) completes, Task 3 (`game/bot.js`) and Task 4 (`game/engine.js`) can be developed in parallel.
- Task 7 (`public/tiles.js`) and Task 8 (`public/index.html` + `public/style.css`) depend only on the `SPEC.md` tile/UI contract and can be built in parallel with Phase 2 (`engine.js` / `server.js`).

## Risks and Mitigations

| Risk | Impact | Mitigation |
|------|--------|------------|
| Claim-window race conditions (late click, bot timer after transition, double resolve) | High | Monotonic `actionSeq` checked on every client event and timer callback; central `clearRoomTimers(room)` helper run before every state transition. |
| Leaking opponent hidden hand or `availableActions` | High | Single `buildSnapshotForSeat(room, seat)` function constructs per-socket payload from explicit allowlist fields; unit test asserts no leak. |
| Two tabs opening with the same `playerToken` causing ghost disconnect | Med | Update `seat.socketId` before disconnecting the old socket; ignore `disconnect` events whose `socket.id !== seat.socketId`. |
| Disconnected human stalling their `AWAIT_DISCARD` turn | Med | Host sees `Replace with Bot` button on any disconnected human seat; bot immediately takes over turn via normal engine flow. |
| Wall exhaustion bug during Kong replacement draw | Med | Disable all Kongs when `wallRemaining === 0` in `rules.js` and re-check in `engine.js` before popping from tail. |
| Clock skew breaking claim countdown bar across friends' laptops | Low | Include `serverNowMs` in every `room:state` snapshot and compute client offset. |
| Cloudflare Tunnel WebSocket drops or CORS issues | Low | Serve frontend and Socket.IO from the same Express origin on port 3000; full snapshots make every reconnect 100% consistent. |

## Open Questions

See `SPEC.md` **Open Questions (Review Defaults)** — confirm or adjust before starting Task 1:
1. Claim countdown timer: `15` seconds.
2. Final river-bottom discard (`wallCount === 0`): only `Win` allowed (`Pong`/`Kong`/`Chi` disabled).
3. `Play Again` / `Return to Lobby`: host only.
4. Bot Kong policy: declare concealed/added Kongs when available and discard Kongs when holding 3 matching tiles (while `wallCount > 0`).
