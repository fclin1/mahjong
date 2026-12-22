# Spec: Multiplayer Mahjong Web App — V1

Source intent: [mahjong-v1.md](docs/intent/mahjong-v1.md)

## Objective

Build a minimalist, server-authoritative online multiplayer Mahjong web application run locally on a single Node.js server (shared with friends over Cloudflare Tunnel on port `3000`). V1 delivers a fast, bug-resistant barebones 136-tile table for fluent Mahjong players — primarily in landscape desktop browsers with mobile fallback — while isolating game rules behind a clean `game/rules.js` module so variants (Hong Kong Old Style, Riichi, Taiwanese, scoring) can be layered in later without rewriting networking or UI infrastructure.

### User Stories & Core Behaviors
- **Lobby & Room Setup:** Host creates a room (5–6 char code excluding `0/O/1/I`) or joins an existing room with a display name. Host adds/removes AI bots in empty seats and starts once all 4 seats are filled.
- **Reconnect:** Players receive a server-issued `playerToken` stored in `localStorage`. Refreshing or reconnecting restores their exact seat, hidden hand, and host rights. Opening the same token in a second tab supersedes the old socket cleanly.
- **Disconnected Turn Recovery:** If a human disconnects during a claim window, their claim auto-passes on timer expiry. If they disconnect on their own discard turn, the host sees a **Replace with Bot** button on that seat so the table never deadlocks.
- **Gameplay Loop:** 136-tile shuffle, 14 tiles to dealer (seat 0 initially, or random dealer each standalone hand), 13 to others, counter-clockwise turn order. Auto-sorted hand with the newly drawn 14th tile visually separated until discard.
- **Claims & Kongs:** Smart claim window opens only when at least one non-discarder has a valid move (`Win`, `Kong`, `Pong`, `Chi` for next seat only), with a 15-second auto-pass timer and immediate short-circuit resolution once the best submitted claim cannot be beaten. Self-draw `Win`, concealed `Kong`, and added `Kong` (upgrading an open `Pong`) are supported on the active player's turn. All `Kong` declarations draw 1 replacement tile from the tail of the wall and are disabled when `wallCount === 0`.
- **Fluent Table UX:** Persistent action bar (`Win`, `Kong`, `Pong`, `Chi`, `Pass`) always visible and never shifting layout; buttons disabled unless valid. Inline tile picker opens above the bar when multiple `Chi` or `Kong` options exist. Inline SVG tiles with subtle corner labels. Hover/select highlights matching visible tiles across the table. Click-to-select, click-again-to-discard. Brief callout tags (`PONG` / `CHI` / `KONG` / `WIN`) near the acting seat.
- **Standalone Round End:** Win modal displays winning tile, winning hand + open melds, win type (`Self-Draw` / `Discard Win` / `Exhaustive Draw`), and **Play Again** (starts a completely fresh standalone hand).

## Tech Stack

- **Runtime:** Node.js `>= 20` (verified locally: `v22.14.0`, npm `11.3.0`), CommonJS (`require` / `module.exports`).
- **Backend Dependencies (runtime only):**
  - `express` (HTTP static server strictly serving `public/`)
  - `socket.io` (real-time bidirectional transport with WebSocket + polling fallback over Cloudflare Tunnel)
- **Frontend:** Vanilla HTML5, CSS3, ES2022 browser JavaScript — zero bundler, zero transpiler, zero framework, zero external fonts/images required (inline SVG tiles).
- **Testing:** Built-in `node:test` and `node:assert/strict` (zero dev-dependencies). For Socket.IO end-to-end integration tests, either `socket.io-client` is avoided (test engine directly + lightweight HTTP/static smoke check + browser check) or asked before adding as a `devDependency`.

## Commands

```bash
# Install runtime dependencies (express, socket.io)
npm install

# Start server on port 3000 (override with PORT env var)
node server.js
# or
npm start

# Run all unit tests (Node built-in test runner)
npm test

# Run a single test file
node --test test/rules.test.js

# Syntax check all backend and frontend JS modules
node --check server.js game/tiles.js game/rules.js game/engine.js game/bot.js public/tiles.js public/game.js
```

## Project Structure

```text
mahjong/
├── docs/
│   └── intent/
│       └── mahjong-v1.md      # Confirmed interview statement of intent
├── tasks/
│   ├── plan.md                # Implementation plan
│   └── todo.md                # Ordered task checklist & checkpoints
├── game/
│   ├── tiles.js               # 136-tile deck definition, indices (0..33), shuffle, sort helpers
│   ├── rules.js               # Variant rules seam: win check, meld/kong/chi validators, priority
│   ├── engine.js              # Room/game state machine, actionSeq guard, timers, sanitized snapshots
│   └── bot.js                 # Pure server-side AI heuristic (no timers or I/O)
├── public/
│   ├── index.html             # Single-page markup (Lobby, Table, Round-End Modal)
│   ├── style.css              # Landscape-first tabletop layout, responsive mobile fallback, states
│   ├── tiles.js               # Inline SVG tile generator (34 kinds + tile back) & corner labels
│   └── game.js                # Socket.IO client, localStorage reconnect, input & DOM renderer
├── test/
│   ├── tiles.test.js          # Deck integrity, indexing, shuffle, sort tests
│   ├── rules.test.js          # Win checker, Chi/Pong/Kong validators, priority & edge-case tests
│   ├── engine.test.js         # State machine, actionSeq, short-circuit, reconnect, Kong/wall tests
│   └── bot.test.js            # Heuristic sanity (always wins, discards isolated honors, legal claims)
├── server.js                  # Express (static public/ only) + Socket.IO wiring + room expiry
├── package.json               # scripts: start, test; dependencies: express, socket.io
└── SPEC.md                    # This specification
```

> Note: `public/tiles.js` isolates inline SVG generation from `public/game.js` while keeping all frontend assets strictly inside `public/` with no build step.

## Data Model & Rules Seam

### Tile Representation (`game/tiles.js`)

34 unique tile kinds indexed `0..33`, 4 copies each (`id: 0..135`, `index = Math.floor(id / 4)`):

| `index` Range | Suit | `code` | Traditional | Corner Label |
|---|---|---|---|---|
| `0..8` | `wan` | `m1..m9` | 一萬..九萬 | `1W..9W` |
| `9..17` | `tong` | `p1..p9` | 1..9 Circles | `1P..9P` |
| `18..26` | `suo` | `s1..s9` | 1..9 Bamboo | `1S..9S` |
| `27..30` | `wind` | `E`, `S`, `W`, `N` | 東 南 西 北 | `E`, `S`, `W`, `N` |
| `31..33` | `dragon` | `RD`, `GD`, `WD` | 中 發 白 | `C`, `F`, `B` |

Every tile object has `{ id: number, index: number, suit: string, value: number, code: string, label: string }`.
Internal counts arrays are fixed length `34` (`counts[index]`) for O(1) lookup and fast win decomposition.

### Rules Interface (`game/rules.js`)

Isolates V1 rules so future variants can swap or wrap this module without changing `engine.js` or `server.js`:

- `RULES_ID`: `'barebones-v1'`
- `isWinningHand(closedCounts, openMeldsCount)` → `boolean`
  - True iff `closedTotal === 3 * (4 - openMeldsCount) + 2` and `closedCounts` decomposes into 1 pair + `(4 - openMeldsCount)` triplets/sequences (sequences only within `0..8`, `9..17`, `18..26`).
- `getDiscardClaims(seat, discarder, tile, handTiles, wallRemaining)` → `{ canWin, kongOption, canPong, chiOptions }`
  - `canWin`: `isWinningHand(counts + tile, openMelds.length)`
  - `kongOption`: `{ kind: 'discard', index: tile.index, tileIds }` iff `counts[tile.index] === 3 && wallRemaining > 0`
  - `canPong`: `counts[tile.index] >= 2`
  - `chiOptions`: empty unless `seat === (discarder + 1) % 4` and `tile.index <= 26` and `wallRemaining > 0`; returns all distinct `[a, b]` index pairs from the same suit completing `[d-2, d-1]`, `[d-1, d+1]`, or `[d+1, d+2]`.
  - When `wallRemaining === 0` (final river-bottom discard), only `canWin` is permitted (`Pong`/`Kong`/`Chi` disabled so the hand resolves cleanly to either a final `Win` or `Exhaustive Draw`).
- `getSelfActions(handTiles, openMelds, wallRemaining)` → `{ canWin, kongOptions }`
  - `canWin`: `isWinningHand(counts, openMelds.length)`
  - `kongOptions`:
    - Concealed (`kind: 'concealed'`): every `index` with `counts[index] === 4` (only if `wallRemaining > 0`)
    - Added (`kind: 'added'`): every open `pong` meld whose `index` appears in `counts[index] >= 1` (only if `wallRemaining > 0`)
- `PRIORITY`: `{ pass: 0, chi: 1, pong: 2, kong: 2, win: 3 }`
- `compareClaims(a, b, discarder)` → compares priority first; if both are `win`, smaller counter-clockwise distance `((seat - discarder + 4) % 4)` wins.

### State Machine (`game/engine.js`)

```mermaid
stateDiagram-v2
    [*] --> LOBBY
    LOBBY --> AWAIT_DISCARD: startGame (4 seats filled)
    AWAIT_DISCARD --> ROUND_END: self-draw Win
    AWAIT_DISCARD --> AWAIT_DISCARD: concealed/added Kong (pop tail replacement)
    AWAIT_DISCARD --> CLAIM_WINDOW: discard (≥1 eligible claimant)
    AWAIT_DISCARD --> ROUND_END: discard (no claim & wall=0)
    AWAIT_DISCARD --> AWAIT_DISCARD: discard (no claim & wall>0, next seat draws head)
    CLAIM_WINDOW --> ROUND_END: Win resolved (closest seat wins)
    CLAIM_WINDOW --> AWAIT_DISCARD: Kong resolved (pop tail replacement)
    CLAIM_WINDOW --> AWAIT_DISCARD: Pong / Chi resolved (no draw)
    CLAIM_WINDOW --> ROUND_END: all pass & wall=0
    CLAIM_WINDOW --> AWAIT_DISCARD: all pass & wall>0 (next seat draws head)
    ROUND_END --> AWAIT_DISCARD: playAgain (fresh standalone hand)
    ROUND_END --> LOBBY: returnToLobby
```

### Key State-Machine Invariants
- **Monotonic `actionSeq`:** Incremented on every state transition (start, draw, discard, kong, claim open, claim resolve, round end). Every client action and every `setTimeout` callback checks `actionSeq === room.actionSeq` and is silently ignored (or rejected with `STALE_ACTION`) if mismatched.
- **Timer Cleanup:** Exactly one pending timer handle per room (`room.timer`), cleared before scheduling the next timer, on `playAgain`, on `replaceWithBot` / `removeBot`, and on idle room expiry.
- **Bot Timers:** Bot moves execute after `800 + randomInt(0, 701)` ms (800–1500ms). Bot claims during `CLAIM_WINDOW` are each scheduled with independent staggered delays (stored in `room.botTimers[]`, all cleared on resolution/transition).
- **Short-Circuit Claim Resolution:** After each eligible seat submits (or auto-passes), compute the best submitted non-pass claim. If no remaining `pending` eligible seat can strictly beat it (or tie it with closer counter-clockwise seat distance for `win`), cancel all remaining timers and resolve immediately.
- **Turn Order:** Counter-clockwise `0 → 1 → 2 → 3 → 0`. On every `startGame` / `playAgain`, pick `dealerSeat = randomInt(0, 4)` (fresh standalone hand, no score/wind carryover).
- **Wall Drawing:** Normal turn draws come from the front (`wall.shift()` or head index pointer); Kong replacement draws come from the tail (`wall.pop()`).

## Socket.IO Contract

All payloads are strictly validated on the server (type checks, string trimming/length caps, integer bounds, seat `0..3`, active room membership, `actionSeq` match). Responses use ack callbacks `{ ok: true, ... }` or `{ ok: false, code, message }`.

### Client → Server Events

| Event | Payload | Authorization & Rules |
|---|---|---|
| `room:create` | `{ displayName }` | Name 1–20 chars. Generates 5-char room code (`ABCDEFGHJKLMNPQRSTUVWXYZ23456789`), 128-bit `playerToken`, assigns seat `0` as host. |
| `room:join` | `{ roomCode, displayName, playerToken? }` | Normalizes code uppercase. If `playerToken` matches an existing human seat in that room, reconnects (supersedes old socket if live). Otherwise requires `LOBBY` and an empty seat. |
| `room:leave` | `{}` | In `LOBBY`: vacates seat (transfers host to lowest remaining connected human, or deletes room if no humans remain). In game: marks disconnected (so reconnect still works). |
| `room:addBot` | `{ seat }` | Host only, `LOBBY`, target seat empty. |
| `room:removeBot` | `{ seat }` | Host only, `LOBBY`, target seat is a bot. |
| `room:replaceWithBot` | `{ seat }` | Host only, active game (`AWAIT_DISCARD`/`CLAIM_WINDOW`), target seat is human and `!connected`. Replaces with bot, preserves hand/melds/discards, schedules bot move immediately if that seat owes a discard or pending claim. |
| `room:start` | `{}` | Host only, `LOBBY`, all 4 seats filled (human or bot). |
| `room:playAgain` | `{}` | Host only, `ROUND_END`. Deals a fresh standalone hand. |
| `room:returnToLobby` | `{}` | Host only, `ROUND_END`. Returns to `LOBBY` keeping seats and bots. |
| `game:discard` | `{ actionSeq, tileId }` | Active seat only, `AWAIT_DISCARD`, `tileId` exists in player's closed hand. |
| `game:action` | `{ actionSeq, type, tileIndex?, tileIds? }` | `type` ∈ `'win' \| 'kong' \| 'pong' \| 'chi' \| 'pass'`. Validates against server-computed `availableActions` for that seat. |

### Server → Client Events

- `room:state` — **Per-recipient filtered snapshot** sent directly to each connected socket (never broadcast raw hands to the room):
  ```js
  {
    roomCode: 'K7P4M',
    phase: 'LOBBY' | 'AWAIT_DISCARD' | 'CLAIM_WINDOW' | 'ROUND_END',
    actionSeq: 14,
    mySeat: 0,
    isHost: true,
    dealerSeat: 0,
    activeSeat: 1,
    wallCount: 68,
    claimDeadlineMs: 1766364620000 | null, // server epoch ms; also send serverNowMs to avoid clock skew
    serverNowMs: 1766364608000,
    lastDiscard: { seat: 1, tile: { id, index, suit, value, code, label } } | null,
    lastEvent: { id: 9, type: 'pong', seat: 2, label: 'PONG' } | null, // deduped by id for callouts
    seats: [
      {
        seat: 0,
        occupied: true,
        name: 'Alice',
        isBot: false,
        isHost: true,
        connected: true,
        handCount: 13,
        openMelds: [
          { type: 'pong' | 'chi' | 'kong', kongKind?: 'discard' | 'concealed' | 'added', fromSeat?: 1, tiles: [...] }
        ],
        discards: [ { id, index, suit, value, code, label }, ... ]
      }
      // ...4 seats total
    ],
    // Recipient-private fields (never leaked to other seats):
    hand: [ ... ],               // sorted closed hand (excluding drawnTileId placement; client renders drawnTileId last with gap)
    drawnTileId: 52 | null,      // present only for recipient during their draw/kong replacement
    availableActions: {
      canWin: false,
      canPong: true,
      canPass: true,
      kongOptions: [],           // [{ kind: 'discard'|'concealed'|'added', index, tileIds }]
      chiOptions: []             // [{ tileIds: [idA, idB], indices: [idxA, idxB] }]
    },
    claimSubmitted: false,       // true if recipient already submitted during current CLAIM_WINDOW
    roundResult: null | {
      type: 'self_draw' | 'discard_win' | 'draw',
      winnerSeat: 2 | null,
      discarderSeat: 1 | null,
      winningTile: { ... } | null,
      winningHand: [ ... ] | null,
      winningMelds: [ ... ] | null
    }
  }
  ```
- `room:superseded` — `{ message }` sent to the older socket before disconnecting it when a newer tab reconnects with the same `playerToken`.

### Reconnect & Room Lifecycle
- Server issues `playerToken` (`crypto.randomBytes(16).toString('hex')`) on `room:create` and non-reconnect `room:join`.
- Client persists `{ roomCode, playerToken, displayName }` in `localStorage` under key `mahjong:v1:session`. On page load, client attempts automatic `room:join` with stored session; if the room no longer exists, clears `localStorage` and shows the lobby cleanly.
- If a host refreshes, `room.hostToken === playerToken` keeps them host seamlessly.
- Idle room sweep runs every 5 minutes and deletes rooms with no activity for 2 hours (or no connected humans for 30 minutes in `LOBBY`, 2 hours in-game), clearing all timers first.
- Safety cap: maximum `100` active rooms in memory; `room:create` rejects cleanly if reached.

## UI & Interaction Design (`public/`)

- **Visual Theme:** Minimalist warm-emerald felt tabletop (`#1f5c45` radial gradient), crisp ivory SVG tiles (`#faf7ef`) with soft shadow/bevel, high-contrast traditional markings plus subtle muted corner labels (`1W`, `9P`, `5S`, `E`, `C`).
- **Desktop-First Landscape:** CSS Grid 3×3 tabletop around a compact center hub (wall count, directional turn indicator, last discard card, claim countdown bar). Mobile viewport (`<= 768px`) adapts cleanly to compact tile sizes, scrollable/wrapped rivers, and thumb-friendly action bar.
- **Persistent Action Bar:** Always mounted immediately above the player's hand (`Win`, `Kong`, `Pong`, `Chi`, `Pass`) with fixed widths/heights — zero layout shift. Enabled buttons glow softly; invalid buttons remain visible and `disabled`.
- **Inline Tile Picker:** Clicking `Chi` with >1 `chiOptions` or `Kong` with >1 `kongOptions` opens a compact chooser strip overlaid cleanly above the action bar (showing the tile pairs/quads visually + Cancel). Single-option `Chi` or `Kong` submits immediately on click.
- **Hand Interaction:**
  - Closed hand is auto-sorted by `index`; `drawnTileId` is rendered at the far right separated by a small horizontal gap (`12px`).
  - Hovering or selecting a tile in hand adds a subtle highlight ring to every visible matching `index` across all 4 discard rivers and open melds.
  - First click selects/raises the tile; clicking the selected tile again (or pressing `Enter` while selected) discards it if it is the player's `AWAIT_DISCARD` turn. Clicking elsewhere or pressing `Escape` clears selection.
- **Callout Badges:** When `lastEvent.id` increases, show a brief (~1.2s) floating pill (`PONG`, `CHI`, `KONG`, `WIN`) near `lastEvent.seat`. Suppressed on initial load/reconnect snapshot so stale tags don't flash.
- **Clock-Skew Safe Claim Countdown:** Client computes `offsetMs = state.serverNowMs - Date.now()` on each snapshot and animates the countdown bar against `claimDeadlineMs`.
- **Static Serving Security:** `express.static(path.join(__dirname, 'public'))` only — never expose root directory, `game/`, `docs/`, or `tasks/`. Use `textContent` for all user-supplied strings (`displayName`, `roomCode`) to prevent XSS.

## Code Style

- CommonJS (`'use strict';`, `require`, `module.exports`), 2-space indentation, single quotes, semicolons.
- Pure functions in `game/tiles.js`, `game/rules.js`, and `game/bot.js` (no timers, no sockets, no hidden global mutation).
- Clear JSDoc-style headers on exported functions in `game/rules.js` to document the future variant extension seam.
- Example:

```js
'use strict';

const PRIORITY = Object.freeze({
  pass: 0,
  chi: 1,
  pong: 2,
  kong: 2,
  win: 3,
});

function isWinningHand(closedCounts, openMeldsCount) {
  const neededMelds = 4 - openMeldsCount;
  if (neededMelds < 0) return false;
  const total = closedCounts.reduce((sum, n) => sum + n, 0);
  if (total !== neededMelds * 3 + 2) return false;

  for (let i = 0; i < 34; i++) {
    if (closedCounts[i] >= 2) {
      closedCounts[i] -= 2;
      const ok = canFormMelds(closedCounts, neededMelds, 0);
      closedCounts[i] += 2;
      if (ok) return true;
    }
  }
  return false;
}
```

## Testing Strategy

- **Runner:** Node built-in `node --test` (`test/*.test.js`), zero extra packages.
- **Unit & Engine Tests:**
  - `test/tiles.test.js`: 136 unique IDs, 4 copies of each `0..33` index, Fisher-Yates preserves multiset, sorting order.
  - `test/rules.test.js`: winning hands (all triplets, all sequences, mixed, with 0–4 open/concealed melds, winds/dragons), non-winning hands (wrong counts, Seven Pairs rejected in v1, cross-suit sequence rejected), Chi eligibility (next seat only, edge `1/2` and `8/9`, honors rejected, multiple combos), Kong eligibility (discard/concealed/added, disabled at `wallRemaining === 0`), final-discard `wallRemaining === 0` allows only `Win`, claim priority and closest-seat double-Win tie-break.
  - `test/engine.test.js`: full lifecycle `LOBBY → AWAIT_DISCARD → CLAIM_WINDOW → ROUND_END → Play Again`, filtered snapshots never leak opponent `hand`/`drawnTileId`/`availableActions`, stale `actionSeq` rejected, short-circuit claim resolution, all 3 Kong types draw from wall tail, exhaustive draw ends cleanly, `playerToken` reconnect preserves seat/hand/host, superseded socket tracking, `replaceWithBot` on disconnected seat, timer cleanup on transitions.
  - `test/bot.test.js`: always takes `Win`, discards isolated winds/dragons before connected suited tiles, never returns illegal discard or claim.
- **Manual Browser Verification:** Launch `node server.js`, open 2 browser tabs (host + player + 2 bots), verify inline SVG tiles, persistent action bar (no shift), Chi/Kong picker, hover matching highlights, double-click discard, refresh reconnect, host Replace with Bot, mobile viewport check (`390×844`), and Play Again.

## Boundaries

- **Always do:**
  - Validate every Socket.IO payload server-side before mutating state.
  - Filter every `room:state` snapshot per recipient — never broadcast hidden hands or opponent `availableActions`.
  - Increment `actionSeq` and clear obsolete timers on every state transition.
  - Escape/render display names via `textContent` (never `innerHTML` with user input).
  - Run `npm test` and syntax checks before considering a task done.
- **Ask first:**
  - Adding any dependency beyond `express` and `socket.io` (including dev dependencies).
  - Changing the barebones v1 ruleset (adding scoring, flowers, special hands, robbing the Kong).
  - Adding persistence/database or a frontend build step.
- **Never do:**
  - Expose files outside `public/` via Express static hosting.
  - Trust client-supplied `seat`, `isHost`, or `availableActions` claims.
  - Silently swallow invalid state transitions or leave dangling `setTimeout` handles.

## Success Criteria

- [ ] `npm install && node server.js` serves the app on `http://localhost:3000` with zero build step and zero errors.
- [ ] All unit tests in `test/*.test.js` pass under `npm test`.
- [ ] 1–4 humans + AI bots can complete a full game from lobby creation through Win or Exhaustive Draw and cleanly start a new standalone hand via Play Again.
- [ ] Inspecting WebSocket frames confirms no client ever receives another player's `hand`, `drawnTileId`, or `availableActions`.
- [ ] Persistent action bar (`Win`, `Kong`, `Pong`, `Chi`, `Pass`) never shifts layout; buttons enable only when legal; multi-combo `Chi`/`Kong` opens an inline picker.
- [ ] Smart claim window pauses only when a valid claim exists, shows a clock-skew-safe 15s countdown, auto-passes on expiry, and short-circuits immediately when an unbeatable claim is submitted.
- [ ] Refreshing a player or host tab restores their exact seat, hand, and host rights via `playerToken`, superseding any old tab socket.
- [ ] Disconnecting a human on their active turn lets the host click **Replace with Bot** and finish the hand smoothly.
- [ ] Inline SVG tiles render cleanly with subtle corner labels, separated 14th drawn tile, hover/select match highlights, click-to-select / click-again-to-discard, and brief floating callouts (`PONG` / `CHI` / `KONG` / `WIN`).
- [ ] Server works cleanly behind `cloudflared tunnel --url http://localhost:3000` (single origin, no hardcoded `localhost` URLs in frontend, no CORS configuration needed).

## Out of Scope (Deferred to V2+)

- **Hong Kong / Riichi / Taiwanese rules & fan scoring** — deferred until the v1 rules seam is battle-tested.
- **Flowers & Seasons (144-tile deck)** — excluded from barebones 136-tile v1.
- **Special winning hands (Seven Pairs, Thirteen Orphans, etc.)** — excluded from v1 4-melds+1-pair win checker.
- **Robbing the Kong (Qiang Gang)** — deferred to keep the claim state machine clean for v1.
- **Dealer retention, round/seat winds, and cross-hand score tracking** — Play Again starts fresh standalone hands.
- **Beginner tutoring & tenpai / wait hints** — target audience plays Mahjong fluently.
- **User accounts, auth, chat, sound effects, persistent match history** — unnecessary for local friends rooms.

## Open Questions (Review Defaults)

Minor engineering defaults chosen in this spec — confirm or tweak during review:
1. **Claim timer duration:** Set to `15` seconds.
2. **Final river-bottom discard (`wallCount === 0`):** Only `Win` is enabled (`Pong`/`Kong`/`Chi` disabled) so the hand cleanly terminates in either final Win or Exhaustive Draw.
3. **Play Again / Return to Lobby permission:** Restricted to the host (with a "Waiting for host..." label for non-hosts) to avoid accidental double restarts.
4. **AI bot Kong policy:** Bots declare concealed/added Kongs when available and discard Kongs when holding 3 matching tiles (never breaking wall=0 rule).
