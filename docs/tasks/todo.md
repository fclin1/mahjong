# Task List: Multiplayer Mahjong Web App — V1

Plan: [plan.md](plan.md) | Spec: [SPEC.md](../specs/SPEC.md)

## Phase 1: Foundation & Pure Game Core

### Task 1: Initialize project and `game/tiles.js`
**Description:** Create `package.json` (with `express`, `socket.io`, `start` and `test` scripts) and `game/tiles.js` defining the 34 tile kinds (`0..33`), 136 unique tile instances (`id: 0..135`), Fisher-Yates shuffle using `crypto.randomInt`, counts-array builder, and hand sorting.

**Acceptance criteria:**
- [ ] `package.json` declares `express` and `socket.io` with zero build tools or dev dependencies.
- [ ] `createDeck()` produces 136 unique `id`s, exactly 4 copies of each `index` (`0..33`), with `suit`, `value`, `code`, and `label`.
- [ ] `shuffle(deck)` returns a permutation preserving all 136 tile instances without mutating input.
- [ ] `sortTiles(tiles)` sorts deterministically by `index` then `id`; `countByIndex(tiles)` returns a 34-element array.

**Verification:**
- [ ] Tests pass: `node --test test/tiles.test.js`
- [ ] Syntax check: `node --check game/tiles.js`

**Dependencies:** None

**Files likely touched:**
- `package.json`
- `package-lock.json`
- `game/tiles.js`
- `test/tiles.test.js`

**Estimated scope:** Small (3 files + lockfile)

---

### Task 2: Implement rules seam `game/rules.js`
**Description:** Implement the pure V1 barebones rules module: 4-melds+1-pair recursive win checker over 34-slot count arrays, discard claim evaluator (`Win`, discard `Kong`, `Pong`, next-seat `Chi` with all distinct combos), self-action evaluator (self-draw `Win`, concealed `Kong`, added `Kong`), priority comparator with closest-seat double-Win tie-breaker, and `wallRemaining === 0` enforcement.

**Acceptance criteria:**
- [ ] `isWinningHand` correctly accepts valid hands across 0–4 open/concealed melds and rejects invalid counts, cross-suit sequences, and Seven Pairs.
- [ ] `getDiscardClaims` restricts `Chi` to `(discarder + 1) % 4` and numbered suits (`0..26`), returns all distinct valid pairs, and disables `Pong`/`Kong`/`Chi` when `wallRemaining === 0` while still allowing `Win`.
- [ ] `getSelfActions` detects self-draw `Win`, concealed `Kong` (4 in hand), and added `Kong` (4th copy of an open `Pong`), disabling all Kongs when `wallRemaining === 0`.
- [ ] `compareClaims` enforces `Win > Kong/Pong > Chi` and resolves double-Win by smallest counter-clockwise distance from discarder.

**Verification:**
- [ ] Tests pass: `node --test test/rules.test.js`
- [ ] Syntax check: `node --check game/rules.js`

**Dependencies:** Task 1

**Files likely touched:**
- `game/rules.js`
- `test/rules.test.js`

**Estimated scope:** Small (2 files)

---

### Task 3: Implement pure AI heuristics `game/bot.js`
**Description:** Build server-side, dependency-free, pure bot decision functions with zero timers or I/O: always win when eligible, keep pairs/triplets/adjacent suited tiles, discard isolated winds/dragons/terminals first, and selectively claim `Pong`/`Chi`/`Kong` when beneficial.

**Acceptance criteria:**
- [ ] `chooseSelfAction` always selects `win` if available, and chooses legal `kongOptions` when available.
- [ ] `chooseClaim` always selects `win` if available, never returns an illegal move, and selectively picks `pong`/`chi`/`kong` (preferring `pass` when claiming would break strong shapes).
- [ ] `chooseDiscard` discards isolated honors/terminals before pairs, triplets, or connected mid-suit tiles, and always returns a `tileId` present in `handTiles`.

**Verification:**
- [ ] Tests pass: `node --test test/bot.test.js`
- [ ] Syntax check: `node --check game/bot.js`

**Dependencies:** Task 1, Task 2

**Files likely touched:**
- `game/bot.js`
- `test/bot.test.js`

**Estimated scope:** Small (2 files)

---

## Checkpoint 1: Foundation & Pure Game Core
- [ ] `npm test` passes for `tiles`, `rules`, and `bot`
- [ ] All pure modules pass `node --check`

---

## Phase 2: Authoritative Engine & Server Transport

### Task 4: Implement core state machine in `game/engine.js`
**Description:** Build the room/game engine with injectable clock/random/scheduler (so unit tests can advance deterministically without flaky sleeps): 5-char room code generation (excluding `0/O/1/I`), lobby seat management, AI bot add/remove/delay (800–1500ms), random dealer deal (14/13 tiles), counter-clockwise turn loop, draw-head / Kong-tail replacement, smart `CLAIM_WINDOW` (15s auto-pass timer, immediate short-circuit resolution), `actionSeq` monotonic guard, `lastEvent` callout IDs, `ROUND_END` (self-draw / discard win / exhaustive draw), `playAgain`, `returnToLobby`, and per-recipient filtered `buildSnapshotForSeat`.

**Acceptance criteria:**
- [ ] Full hands run from `LOBBY` through `ROUND_END` (Win via discard, Win via self-draw, and Exhaustive Draw) and cleanly reset via `playAgain`.
- [ ] `CLAIM_WINDOW` is skipped when no seat has a valid move, short-circuits immediately when an unbeatable claim is submitted, and auto-passes remaining eligible seats on timeout.
- [ ] All 3 Kong types draw 1 replacement tile from the tail; stale `actionSeq` actions and obsolete timer callbacks are ignored safely.
- [ ] `buildSnapshotForSeat` never exposes another seat's `hand`, `drawnTileId`, or `availableActions`.

**Verification:**
- [ ] Tests pass: `node --test test/engine.test.js`
- [ ] Syntax check: `node --check game/engine.js`

**Dependencies:** Task 1, Task 2, Task 3

**Files likely touched:**
- `game/engine.js`
- `test/engine.test.js`

**Estimated scope:** Medium (2 files)

---

### Task 5: Add reconnect, host bot-swap, and room expiry to `game/engine.js`
**Description:** Extend the engine and its tests to support server-issued `playerToken` reconnect preserving seat/hand/host rights, socket superseding (returning old socket ID so `server.js` disconnects it without clearing the seat), host `replaceWithBot` for disconnected human seats during active games, lobby `leave` host transfer, and idle room cleanup with full timer cancellation.

**Acceptance criteria:**
- [ ] Joining with a valid `playerToken` restores seat, hidden hand, and `isHost` without interrupting play; returns `supersededSocketId` if an older socket was live.
- [ ] Disconnecting a seat during `CLAIM_WINDOW` preserves auto-pass behavior on deadline; `replaceWithBot` works only for host on disconnected human seats in active games and immediately schedules a bot action if owed.
- [ ] `sweepExpiredRooms` deletes idle rooms (2h idle, or 30m empty lobby) and clears all pending timers; room creation respects the 100-room cap.

**Verification:**
- [ ] Tests pass: `node --test test/engine.test.js`
- [ ] Syntax check: `node --check game/engine.js`

**Dependencies:** Task 4

**Files likely touched:**
- `game/engine.js`
- `test/engine.test.js`

**Estimated scope:** Small (2 files)

---

### Task 6: Implement Express + Socket.IO server in `server.js`
**Description:** Wire Express (serving only `public/` statically, `GET /healthz` optional) and Socket.IO to `game/engine.js`. Implement strict server-side payload validation for every event in `SPEC.md`, ack callbacks `{ ok, ... }`, direct per-socket `room:state` emits, `room:superseded` handling, guarded `disconnect` cleanup (ignoring superseded sockets), periodic idle room sweep, and graceful `SIGINT`/`SIGTERM` timer cleanup.

**Acceptance criteria:**
- [ ] Express serves `public/` on `process.env.PORT || 3000` and does NOT expose `server.js`, `game/`, `docs/`, or `tasks/`.
- [ ] Every client event validates types, string lengths, seat range `0..3`, and `actionSeq` integer before invoking the engine.
- [ ] Each seat receives only its own filtered `room:state` snapshot via its specific `socket.id`.
- [ ] Reconnecting with a second tab emits `room:superseded` to the old socket and keeps the new socket connected.

**Verification:**
- [ ] All tests pass: `npm test`
- [ ] Syntax check: `node --check server.js`
- [ ] Manual smoke check: start `node server.js`, verify `GET /` returns 200 and `GET /server.js` returns 404.

**Dependencies:** Task 5

**Files likely touched:**
- `server.js`
- `test/server.test.js` (HTTP static-isolation & startup smoke test using Node's `fetch`/`http`)

**Estimated scope:** Small (2 files)

---

## Checkpoint 2: Authoritative Engine & Server Transport
- [ ] `npm test` passes across all backend test files
- [ ] `node server.js` boots cleanly on port 3000 with zero warnings

---

## Phase 3: Tabletop Frontend & Interactive UX

### Task 7: Create inline SVG tile renderer `public/tiles.js`
**Description:** Build a standalone browser module rendering crisp inline SVG artwork for all 34 Mahjong tile kinds (`wan` numerals + 萬, `tong` dots, `suo` bamboo stalks, Winds 東南西北, Dragons 中發白), a clean tile back SVG, and subtle corner labels (`1W..9W`, `1P..9P`, `1S..9S`, `E/S/W/N`, `C/F/B`). Zero external images or fonts required.

**Acceptance criteria:**
- [ ] `renderTile(tile, opts)` returns a sharp vector tile DOM node with readable traditional glyph/pips, subtle corner label, and optional `selected`, `highlighted`, `latest`, `mini`, or `winning` CSS classes.
- [ ] `renderTileBack(opts)` returns a clean back-facing tile node for opponent closed hands and concealed Kongs.
- [ ] Works identically across Windows/macOS/mobile browsers without relying on Unicode Mahjong glyphs.

**Verification:**
- [ ] Syntax check: `node --check public/tiles.js`
- [ ] Manual check: visually inspect all 34 tile kinds + back in the browser during Checkpoint 3 (no overlapping pips or clipped text).

**Dependencies:** Task 1 (tile code/index contract from `SPEC.md`)

**Files likely touched:**
- `public/tiles.js`

**Estimated scope:** Small (1 file)

---

### Task 8: Build tabletop layout in `public/index.html` and `public/style.css`
**Description:** Create the minimalist single-page shell (Lobby view, 4-seat landscape-first emerald-felt tabletop grid, compact center compass/wall/last-discard/countdown hub, opponent zones with open melds & discard rivers, persistent fixed-height action bar, inline multi-combo picker strip, floating callout badge anchors, Round-End modal, and mobile portrait fallback `<= 768px`).

**Acceptance criteria:**
- [ ] Persistent action bar (`Win`, `Kong`, `Pong`, `Chi`, `Pass`) occupies a fixed reserved space above the hand so enabling/disabling buttons causes zero layout shift.
- [ ] Desktop landscape (`1280×720` and `1440×900`) displays all 4 seats, discard rivers, center hub, action bar, and full 14-tile hand without vertical scrolling.
- [ ] Mobile viewport (`390×844`) reflows cleanly without horizontal overflow hiding controls.
- [ ] Clean visual distinctions for active turn ring, most recent discard, disconnected seat badge, selected tile elevation, and matching-tile highlight ring.

**Verification:**
- [ ] Manual check: inspect Lobby, Table, Picker, and Modal states at desktop and mobile viewport sizes during Checkpoint 3.

**Dependencies:** None (follows `SPEC.md` UI contract; integrates with Task 7 & Task 9)

**Files likely touched:**
- `public/index.html`
- `public/style.css`

**Estimated scope:** Small (2 files)

---

### Task 9: Implement client state & interactions in `public/game.js`
**Description:** Wire Socket.IO client (`/socket.io/socket.io.js`), `localStorage` session persistence + automatic reconnect on load, `room:superseded` banner, Lobby controls (`Create`, `Join`, `Add/Remove Bot`, `Start Game`), full snapshot rendering using `textContent` for user names, separated 14th drawn tile, click-to-select / click-again-to-discard (+ `Enter`/`Escape`), hover/select matching-tile highlighting across all visible discards and melds, persistent action bar enable/disable logic, inline `Chi`/`Kong` picker overlay, clock-skew-safe claim countdown bar, deduplicated floating callout badges (`PONG`/`CHI`/`KONG`/`WIN`), host `Replace with Bot` button on disconnected seats, and Round-End modal (`Play Again` / `Return to Lobby`).

**Acceptance criteria:**
- [ ] All user-supplied text (`displayName`, `roomCode`) renders via `textContent` (no unsafe `innerHTML`).
- [ ] Refreshing a player or host tab automatically rejoins the seat via `localStorage` `playerToken` and restores the exact game state without replaying stale callout badges.
- [ ] First click selects a tile and highlights matching tiles on the board; second click on the same tile discards it during `AWAIT_DISCARD`.
- [ ] Multi-option `Chi` or `Kong` opens the inline tile picker; single-option submits immediately.
- [ ] Claim countdown animates smoothly using `serverNowMs` offset, and `room:superseded` displays a clear non-destructive notice.

**Verification:**
- [ ] Syntax check: `node --check public/game.js`
- [ ] Manual check: complete Checkpoint 3 end-to-end flow in browser.

**Dependencies:** Task 6, Task 7, Task 8

**Files likely touched:**
- `public/game.js`

**Estimated scope:** Small (1 file)

---

## Checkpoint 3: End-to-End Browser Verification
- [ ] Run `node server.js`, open 2 browser tabs (host + friend + 2 AI bots), complete a full hand through Win or Exhaustive Draw and click Play Again
- [ ] Verify all 34 SVG tiles + corner labels, separated 14th tile, zero layout shift on persistent action bar, hover match highlights, click-to-select / click-again-to-discard, multi-combo picker, and floating callout pills
- [ ] Verify mid-hand refresh reconnects both non-host and host seats seamlessly; verify opening a duplicate tab supersedes the old tab cleanly
- [ ] Verify disconnecting the second tab enables host **Replace with Bot** and finishes the hand
- [ ] Verify responsive fallback at `390×844` mobile viewport

---

## Phase 4: Hardening & Documentation

### Task 10: Write `README.md` and run final verification sweep
**Description:** Add concise setup, run, test, and Cloudflare Tunnel (`cloudflared tunnel --url http://localhost:3000`) instructions to `README.md`, audit WebSocket snapshots and static route isolation, verify zero stray files or debug logs, and confirm every success criterion in `SPEC.md`.

**Acceptance criteria:**
- [ ] `README.md` covers `npm install`, `node server.js`, `npm test`, and sharing via Cloudflare Tunnel in concise steps, plus a brief pointer to `game/rules.js` for adding variants later.
- [ ] All checks in `SPEC.md` Success Criteria pass.
- [ ] Zero console errors in server logs or browser DevTools during a full game.

**Verification:**
- [ ] Tests pass: `npm test`
- [ ] Syntax check passes: `node --check server.js game/tiles.js game/rules.js game/engine.js game/bot.js public/tiles.js public/game.js`

**Dependencies:** Task 9

**Files likely touched:**
- `README.md`

**Estimated scope:** Small (1 file)

---

## Checkpoint 4: Complete
- [ ] All tests pass, syntax checks clean, end-to-end checklist green
- [ ] Ready to play with friends over Cloudflare Tunnel
