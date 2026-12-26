# Spec Delta: Fuzhou 16-Tile Mahjong Variant (`fuzhou`)

Status: proposed (documents shipped commit `1d6488a`, awaiting review)
Base spec: [SPEC.md](SPEC.md)
Related spec: [SPEC-hk-variant.md](SPEC-hk-variant.md) (shared 144-tile deck, bonus rendering, Lobby variant picker, Scoring Guide modal, and running-score architecture)

## Objective

Specify the **`fuzhou`** 16-tile Fuzhou Mahjong variant selectable from the Lobby Variant Picker alongside `barebones-v1` (136 tiles) and `hk-old-style` (144 tiles).

Fuzhou Mahjong uses the 144-tile deck with **all 36 Honors (Winds & Dragons) and Flowers/Seasons treated as bonus replacement tiles**, **16-tile starting hands** (17 for dealer, winning with 5 melds + 1 pair), a **face-up Jin (`金`) wildcard** flipped from the wall tail, **additive base scoring × win-tier multiplier** (no minimum fan threshold), **Full-Shooter discard payouts (`包三家`)**, a **growing reserved dead wall**, and **endless dealer-streak (`連莊`) progression** starting at `500` points per seat.

### Assumptions
1. This delta spec documents the exact Fuzhou ruleset already implemented in commit `1d6488a` so the repository has a canonical source of truth alongside `SPEC.md` and `SPEC-hk-variant.md`.
2. It inherits runtime stack, Express/Socket.IO transport, security/XSS rules, `actionSeq` invariants, reconnect lifecycle, and static-serving isolation from [SPEC.md](SPEC.md).
3. It inherits the 144-tile deck (`createDeck({ includeBonus: true })`), bonus tile artwork, Lobby Variant Picker, Scoring Guide modal pattern, and visual style switcher from [SPEC-hk-variant.md](SPEC-hk-variant.md).
4. Optional house rules (fixed round limit, disabling `sanjindao`, half-shooter payouts, configurable base score / dead wall) are deferred until explicitly requested.

## Tech Stack, Project Structure & Commands (Deltas)

Zero new runtime or dev dependencies are added. Key files participating in this variant:

```text
game/
  tiles.js            # Adds SUITED_KIND_COUNT=27, TOTAL_TILES_FUZHOU=144, isHonorTile, isFuzhouBonusTile
  fuzhouScoring.js    # Single source of truth: wildcard hand solver, win tiers, bonuses, dead wall, payouts, guide
  rules.js            # Adds 'fuzhou' to VALID_VARIANTS; Jin & dead-wall claim/self-action guards; winRank tie-break
  bot.js              # Preserves Jin, refuses Jin claims/melds, avoids Jin-only post-claim hands
  engine.js           # 16/17 deal, honor+flower replacement, Open Jin, Qiangjin flows, lianzhuang, snapshots
server.js             # Exposes GET /api/guide/fuzhou
public/
  index.html          # Fuzhou Lobby button, Jin hub slot, shared live tracker & Scoring Guide markup
  css/style.css       # .is-fuzhou sizing, .is-jin highlights, .tag-jin-out, .fd-stage.is-honor, mobile layout
  js/game.js          # Fuzhou UI rendering, Qiangjin button label, live tracker, guide fetch, round-end breakdown
test/
  fuzhou.test.js      # Tile, scorer, rules, bot, and engine integration tests (incl. full bot game)
  rules.test.js       # Asserts VALID_VARIANTS === ['barebones-v1', 'hk-old-style', 'fuzhou']
  server.test.js      # Verifies GET /api/guide/fuzhou response shape and constants
```

Executable verification commands:

```bash
# Run all tests (including test/fuzhou.test.js)
npm test

# Run only Fuzhou tests
node --test test/fuzhou.test.js

# Syntax check all backend and frontend modules
node --check server.js game/tiles.js game/hkScoring.js game/fuzhouScoring.js game/rules.js game/bot.js game/engine.js public/js/tiles.js public/js/audio.js public/js/game.js
```

## Data & Tile Model (`game/tiles.js`)

Reuses the 144-tile deck created by `createDeck({ includeBonus: true })`:
- **Playable suited tiles (`108`):** `index 0..26` (`wan`, `tong`, `suo`, 4 copies each).
- **Fuzhou bonus / replacement tiles (`36`):**
  - All `28` honors: Winds (`index 27..30`) + Dragons (`index 31..33`).
  - All `8` Flowers & Seasons: `F1..F4` (`index 34..37`, `梅 蘭 菊 竹`) + `S1..S4` (`index 38..41`, `春 夏 秋 冬`).

Exports added without altering `isBonusTile` or `barebones-v1` / `hk-old-style` behavior:
- `SUITED_KIND_COUNT = 27`
- `TOTAL_TILES_FUZHOU = 144`
- `isHonorTile(tile)` — `tile.suit === 'wind' || tile.suit === 'dragon'`
- `isFuzhouBonusTile(tile)` — `isBonusTile(tile) || isHonorTile(tile)`

## Fuzhou Scoring Engine (`game/fuzhouScoring.js`)

Single source of truth for hand evaluation, scoring, dead-wall calculation, payouts, live status, and `GET /api/guide/fuzhou`.

### Constants
- `STARTING_POINTS = 500` (balances may go negative)
- `BASE_POINTS = 3`
- `BASE_RESERVED_WALL = 18` (includes the flipped face-up Jin tile; `17` tiles remain reserved in `room.wall` once `jinTile` is popped)
- `FUZHOU_HAND_SIZE = 16`

### Win Tiers & Multipliers (`WIN_DEFS`)

When multiple tiers apply, the **highest multiplier** wins. On discard claims, `winRank` determines claim priority before counter-clockwise seat distance.

| `id` | Name | `zh` | Multiplier | `rank` | Condition |
|---|---|---|---|---|---|
| `jinlong` | Golden Dragon | `金龍` | `×6` | `3` | Self-draw valid 5-meld + 1-pair win with **exact 3 Jins** used strictly as their own natural triplet (remaining melds + pair formed with zero wildcards) |
| `tianhu` | Heavenly Hand | `天胡` | `×5` | `4` | Dealer wins immediately on initial 17-tile hand after bonus replacements (`discardCount === 0 && meldCount === 0 && !isKongReplacement`) |
| `qiangjin` | Robbing the Jin | `搶金` | `×5` | `2` | Opening-turn self-draw win robbing the face-up Jin tile, or non-dealer drawing a Jin on their first draw to win. Requires a **valid standard 5-meld + 1-pair shape with `<= 3` Jins** (rejects `discard_win` and 3/4-Jin non-standard hands) |
| `jinque` | Golden Sparrow | `金雀` | `×4` | `1` | Valid 5-meld + 1-pair win using **2 Jin tiles strictly as the pair (eyes)** (remaining 0 or 1 Jin acts as wildcard across melds) |
| `sanjindao` | Three Jins Down | `三金倒` | `×3` | `1` | Self-draw win holding `>= 3` Jin tiles with valid hand total (`3 * (5 - openMeldsCount) + 2`) and zero honor tiles, regardless of meld/pair structure (disallowed on `discard_win`) |
| `self_draw` | Self-Draw | `自摸` | `×2` | `0` | Standard 5-meld + 1-pair win drawn from the wall |
| `pinghu` | Common Hand | `平胡` | `×1` | `0` | Standard 5-meld + 1-pair win claimed off another player's discard |

### Additive Base Points (`BONUS_SCORE_DEFS`)

No minimum fan threshold exists. Final unit score is:

```text
unitScore = baseSum × multiplier
```

| `id` | Component | `zh` | Value | Rule |
|---|---|---|---|---|
| `base` | Base Score | `底分` | `+3` | Flat baseline added to every win before multiplying |
| `flowers` | Bonus / Honor Tile | `花牌` | `+1` each | Each exposed Wind, Dragon, Flower, or Season tile (`index 27..41`) |
| `honor_quad` | Four Identical Honors | `四字同花` | `+2` per set | All 4 copies of one Wind or Dragon count as 6 instead of 4 (also adds `+2` to reserved wall) |
| `all_flowers` | All 4 Flowers | `四花齊` | `+2` | All 4 Flowers (`梅蘭菊竹`, `index 34..37`) count as 6 instead of 4 |
| `all_seasons` | All 4 Seasons | `四季齊` | `+2` | All 4 Seasons (`春夏秋冬`, `index 38..41`) count as 6 instead of 4 |
| `jin` | Jin in Hand | `金牌` | `+1` each | Each Jin wildcard tile held in the winning closed hand |
| `open_kong` | Open Kong | `明槓` | `+1` each | Each `discard` or `added` Kong (also adds `+1` to reserved wall) |
| `concealed_kong` | Concealed Kong | `暗槓` | `+2` each | Each `concealed` Kong (also adds `+2` to reserved wall) |
| `lianzhuang` | Dealer Streak | `連莊` | `+1` each | Added only when the winner is `dealerSeat` and `lianzhuangCount > 0` |

> `scoreFuzhouFlowers` accepts either tile objects with `suit` or suitless `{ index }` objects for indices `27..41`.

### Payouts (`computeFuzhouPayout`)
All payouts are zero-sum (`number[4]` summing to `0`):
- **Self-draw (`self_draw`, incl. `tianhu`, `qiangjin`, `sanjindao`, `jinlong`):** Each of the 3 non-winners pays `unitScore`; winner receives `3 × unitScore`.
- **Discard win (`discard_win`, Full Shooter / `包三家`):** Discarder pays all 3 shares (`3 × unitScore`); winner receives `3 × unitScore`. Invalid/missing/self `discarderSeat` returns `[0, 0, 0, 0]`.
- **Exhaustive draw (`draw`):** `[0, 0, 0, 0]`.

### Reserved (Dead) Wall (`computeReservedWallCount`)
```text
reservedInWall = (jinPresent ? 17 : 18)
               + (1 × openKongCount)
               + (2 × concealedKongCount)
               + (2 × honorQuadCount)
playableWallCount = Math.max(0, room.wall.length - reservedInWall)
```
When `playableWallCount === 0`, the hand ends in an exhaustive draw (or final river-bottom win check only). If completing an honor quad on the last drawable tile expands `reservedInWall` past `room.wall.length`, `playableWallCount` clamps to `0` and `drawPlayableTile` returns `null` so all 144 tiles remain conserved.

### Wildcard Hand Solver (`analyzeFuzhouHandShape`)
- Input counts must have length `34`, `openMeldsCount` in `0..5`, zero honor counts (`27..33`), and `total === 3 * (5 - openMeldsCount) + 2`.
- Separates `jinCount` (`closedCounts[jinIndex]`) from non-Jin suited counts (`0..26`); never mutates caller input.
- Evaluates `isSanjindao` (`jinCount >= 3`), `isJinlong` (exact 3 Jins as natural triplet + zero-wildcard remainder), `isJinque` (2 Jins as pair + remainder using `jinCount - 2` wildcards), and general `validStandard` (2 real pair OR 1 real + 1 Jin pair).
- Recursive canonical solver (`canFormMeldsWithJins`) covers the smallest remaining non-zero index via an optional pure-Jin triplet, a triplet filled with Jins, or any aligned same-suit sequence including leading Jin slots (`i - 1`, `i - 2`) when those positions are empty.

### Exports from `game/fuzhouScoring.js`
- `STARTING_POINTS`, `BASE_POINTS`, `BASE_RESERVED_WALL`, `FUZHOU_HAND_SIZE`
- `WIN_DEFS`, `BONUS_SCORE_DEFS`, `FUZHOU_SCORING_GUIDE`
- `isValidSuitedIndex`, `countHonorQuads`, `scoreFuzhouFlowers`, `computeReservedWallCount`
- `analyzeFuzhouHandShape`, `isFuzhouWinningHand`, `canWinQiangjin`
- `evaluateFuzhouHand`, `computeFuzhouPayout`, `evaluateLiveFuzhouStatus`

## Rules Seam (`game/rules.js`)

Preserves `barebones-v1` and `hk-old-style` behavior unchanged; adds `'fuzhou'` to `VALID_VARIANTS = ['barebones-v1', 'hk-old-style', 'fuzhou']`.

- **`isWinningHand(closedCounts, openMeldsCount, ctx)`:** Delegates to `isFuzhouWinningHand` when `ctx.variant === 'fuzhou'` (permits `openMeldsCount` up to `5`).
- **`getDiscardClaims(..., ctx)`:**
  - Returns empty claims when `seat === discarder`, `!tile`, `isFuzhouBonusTile(tile)`, or `tile.index === jinIndex` (a discarded Jin cannot be claimed or won off directly).
  - Sets `canWin = false` when `ctx.hasDiscardedJin` is `true` (discarding a Jin locks that seat to self-draw wins only for the rest of the round).
  - Evaluates `canWin`, `winRank`, and `winKind` via `evaluateFuzhouHand({ winType: 'discard_win', ... })`.
  - When `wallRemaining <= 0`, only `canWin` is permitted.
  - Excludes `jinIndex` from `chiOptions` (`idxA === jinIndex || idxB === jinIndex` skipped).
  - **Dead-wall Kong guard:** `kongOption` requires `wallRemaining >= 2` (so replacing the Kong tile does not collide with the extra `+1` reserved wall).
- **`getSelfActions(..., ctx)`:**
  - Evaluates direct self-draw win with `isTianhu = isFirstTurn && isDealer` and `isQiangjin = isFirstDrawForSeat && !isTianhu && winningTile.index === jinIndex`.
  - **Dealer opening-turn Jin swap:** When `isTianhu && ctx.jinTile && isValidSuitedIndex(jinIndex)`, evaluates swapping any single non-Jin tile for `ctx.jinTile`. If `canWinQiangjin` passes and `qEval.unitScore > bestUnitScore`, sets `canWin = true`, `isDealerQiangjin = true`, `winKind = qEval.winId`, and `canQiangjin = (qEval.winId === 'qiangjin')` (allowing Tianhu to upgrade to higher-scoring Jinlong or +1 Jin).
  - **Dead-wall Kong guards:** Concealed Kong requires `wallRemaining >= 3` (`+2` reserved wall + replacement draw); added Kong requires `wallRemaining >= 2` (`+1` reserved wall + replacement draw). Both skip `jinIndex`.
- **`compareClaims(a, b, discarder)`:** Compares `PRIORITY` first; when both are `win`, compares `winRank` descending (`tianhu 4 > jinlong 3 > qiangjin 2 > jinque/sanjindao 1 > pinghu/self_draw 0`) before counter-clockwise seat distance.

## Bot Policy (`game/bot.js`)

- Keeps Jin tiles out of discard candidates whenever any non-Jin playable tile exists.
- Scores Jin heavily (`+350` each, `+200` extra for 2+ Jins) so post-claim evaluations preserve Jins.
- Always takes `canWin` (including `qiangjin`).
- Never claims Pong, Chi, or Kong on a discarded Jin or using Jin tiles in hand.
- Refuses Pong/Chi claims if the post-claim hand contains only Jin tiles to discard (prevents bots from forcing `discardedJin`).
- Treats all 36 honors/flowers/seasons as bonus tiles via `isFuzhouBonusTile`.

## Engine & Round Progression (`game/engine.js`)

### Deal, Bonus Replacement & Open Jin (`開金`)
1. Deals `16` tiles to each seat from wall head (starting at `dealerSeat`).
2. Starting from `dealerSeat` counter-clockwise, moves every `isFuzhouBonusTile` out of each seat's initial hand into `seat.flowers` and pops replacements from the wall tail (looping while replacements are also bonus tiles).
3. **Open Jin:** Pops from the wall tail until a suited tile is found; any flipped bonus tile is awarded to `dealerSeat.flowers`. Stores the suited tile as `room.jinTile` (`room.jinRobbed = false`).
4. Dealer draws their 17th playable tile from the wall head (with normal bonus auto-replacement from tail).
5. `room.jinTile` is counted in `computeVisibleCounts(room)` for bot live-tile tracking.

### Opening-Turn Qiangjin Flows
- **Dealer opening swap (`finishSelfDrawWin` with `isDealerQiangjin: true`):** Drops the highest-scoring non-Jin swap tile (`chooseDealerQiangjinDiscard`) into `seat.discards`, moves `room.jinTile` into `seat.hand` (`drawnTileId = room.jinTile.id`), sets `room.jinRobbed = true`, and evaluates with `isTianhu = false, isQiangjin = true` (upgrades cleanly to `jinlong` if `×6 > ×5`).
- **Non-dealer first-draw Jin:** If `!isTianhu && seat.discards.length === 0 && room.meldCount === 0 && !wasKongReplacement && winningTile.index === room.jinTile.index` and hand is valid standard with `<= 3` Jins, sets `isQiangjin = true`.
- **Non-dealer on dealer's first discard:** When `room.discardCount === 1 && room.meldCount === 0 && seat.seat === room.dealerSeat && tile.index !== room.jinTile.index && !other.discardedJin`, checks `[...other.hand, room.jinTile]` for `validStandard && jinCount <= 3`. If valid, sets `claims.canWin = true`, `claims.isQiangjin = true`, and updates `claims.winRank` / `claims.winKind` when `qEval.winRank >= prevRank`. Resolution moves `room.jinTile` into the winner's hand, sets `room.jinRobbed = true`, and scores as `self_draw` (144 tiles conserved).
- **Short-circuit claim resolution:** `canPendingSeatBeat` passes `claims.winRank || 0` to `compareClaims`, so a submitted `pinghu` (`winRank: 0`) waits for a pending higher-ranked claim such as `jinque` (`winRank: 1`) or `qiangjin` (`winRank: 2`).

### Discarded-Jin Flag & Dead-Wall Execution Guards
- Discarding a tile matching `room.jinTile.index` sets `seat.discardedJin = true` for the remainder of the round (reset on next round/new match).
- `executeSelfKong` rejects concealed Kong when `playableWallCount < 3` and added Kong when `playableWallCount < 2`.
- Claim resolution falls back cleanly to `advanceAfterNoClaim` if a pending discard Kong sees `playableWallCount < 2` at resolution time.

### Dealer Retention & Streak (`連莊`)
- New match (`startGame` / `newMatch`): `dealerSeat = 0`, `lianzhuangCount = 0`, all seats reset to `score = 500`, `matchComplete = false`.
- **Dealer win or exhaustive draw:** `dealerSeat` retained; `lianzhuangCount` remains unchanged during `ROUND_END` and increments by `1` on `playAgain()`.
- **Non-dealer win:** `dealerSeat = (dealerSeat + 1) % 4` and `lianzhuangCount = 0` on `playAgain()`.
- `matchComplete` is always `false` in Fuzhou (no fixed round limit; host can use **New Match** or **Return to Lobby** anytime at `ROUND_END`).

### Snapshot Additions (`buildSnapshotForSeat`)
- `config`: `{ variant: 'fuzhou', minFan, maxFan }` (`minFan` / `maxFan` retained unused on room config)
- `match`: `{ roundWind: null, roundNumber: null, dealerSeat, matchComplete: false, lianzhuangCount }`
- `fuzhou`: `{ jinTile, jinIndex, jinRobbed, reservedWallCount, lianzhuangCount }` (`null` in other variants)
- `wallCount`: `playableWallCount(room)` (excludes `reservedWallCount`)
- `seats[i]`: `{ ..., seatWind, score, flowers, discardedJin }` (all public)
- `availableActions`: adds `winKind` (`'jinlong' | 'tianhu' | 'qiangjin' | 'jinque' | 'sanjindao' | 'self_draw' | 'pinghu' | null`)
- `fuzhouLive` (recipient-private; `null` in `LOBBY` or non-Fuzhou rooms): `{ basePoints, currentBase, flowerCount, flowerPoints, honorQuads, allFlowers, allSeasons, jinCount, openKongs, concealedKongs, lianzhuangBonus, hasDiscardedJin, reservedWallCount }`
- `roundResult.fuzhouScore`: `{ winId, winName, winZh, baseSum, multiplier, unitScore, breakdown, pointDeltas, updatedScores }` (on draw: `winId: 'draw', winName: 'Exhaustive Draw', winZh: '流局', baseSum: 0, multiplier: 0, unitScore: 0, breakdown: [], pointDeltas: [0,0,0,0], updatedScores`)

## Server API (`server.js`)

- `room:setConfig` accepts `variant: 'fuzhou'` (host only, `LOBBY`; initializes seat scores to `500`).
- `room:newMatch` resets `dealerSeat = 0`, `lianzhuangCount = 0`, all seat scores to `500`, and deals a fresh hand.
- `game:discard` and `game:action` keep `tileId < TOTAL_TILES` (`136`) and `tileIndex < KIND_COUNT` (`34`) validation — valid for Fuzhou because bonus tiles (`136..143`) are always auto-replaced and Kongs only target suited indices `0..26`.
- Read-only endpoint `GET /api/guide/fuzhou` returns:
  ```json
  {
    "guide": { "winTiers": [...], "bonuses": [...], "notes": [...] },
    "startingPoints": 500,
    "basePoints": 3,
    "baseReservedWall": 18
  }
  ```

## UI & UX (`public/`)

- **Lobby Variant Picker:** Adds `Fuzhou (144)` radio button (`#variant-fuzhou-btn`) hiding HK `Min Fan` / `Max Fan` selects; guests see `Fuzhou · 16-tile · Jin wildcard`.
- **Center Hub Jin Slot (`#fuzhou-jin-box`):** Displays the face-up `JIN 金` wildcard tile with `.is-jin` highlight; switches to dimmed `ROBBED` state when `fuzhou.jinRobbed === true`.
- **HUD & Seat Tags:**
  - `.hud-round-chip.is-fuzhou` displays `Fuzhou · 金 <label>` (plus `· 連莊×<N>` when streak `> 0`).
  - Seat headers show running points (`500` etc.), true seat wind, and a `Jin Out` badge (`.tag-jin-out`) once `seatInfo.discardedJin === true`.
  - Exposed bonus strip displays all `36` honor/flower/season bonus tiles; bonus-draw overlay uses `.fd-stage.is-honor` (`Honor Bonus`) for honor-only draws or `Bonus Tiles` for mixed draws.
- **Jin Highlighting & Action Bar:** Every Jin tile in the player's hand, rivers, last discard, winning preview, and round-end hand carries `.is-jin`. `#btn-win` relabels to `Qiangjin` (`.is-qiangjin`) when `availableActions.winKind === 'qiangjin'`.
- **Live Tracker (shared `#hk-fan-tracker` card, `.is-fuzhou`):** Displays `Fuzhou` / `Base <N>`, `Self-draw only (打金)` warning if `hasDiscardedJin`, `Base`, `Jin`, `Bonus` (noting quads/full sets), `Kongs`, `Streak`, and `Dead wall` count; controlled by the renamed **Live Tracker** toggle in Settings.
- **Scoring Guide Modal:** Fetches `/api/guide/fuzhou` lazily (rendered strictly via DOM + `textContent`, zero `innerHTML`) showing Win Multipliers, Additive Base Points, and Rules Summary.
- **Win Celebration & Round-End Modal:** Uses `fzScore.winZh` / `winName` (`放胡` for discarder), displays `baseSum × multiplier` and per-seat point delta pill, renders Score Breakdown (noting `×3 shooter` for discard wins), and reports zero-sum deltas across all 4 seats.
- **Responsive Sizing (`.table-view.is-fuzhou`):** Compacts tile width/gap and enables overflow wrapping/scrolling on opponent strips so 16/17-tile hands and larger bonus strips fit desktop (`1280×720`) and mobile viewports without overlapping.

## Code Style

Inherits CommonJS (`'use strict';`), 2-space indent, single quotes, semicolons, and pure-module boundaries from [SPEC.md](SPEC.md). Example from `game/fuzhouScoring.js`:

```js
function computeReservedWallCount(seats, jinPresent = true) {
  let reserved = jinPresent ? BASE_RESERVED_WALL - 1 : BASE_RESERVED_WALL;
  if (!Array.isArray(seats)) return reserved;
  for (let i = 0; i < seats.length; i++) {
    const s = seats[i];
    if (!s) continue;
    if (Array.isArray(s.openMelds)) {
      for (const m of s.openMelds) {
        if (m && m.type === 'kong') {
          reserved += m.kongKind === 'concealed' ? 2 : 1;
        }
      }
    }
    reserved += countHonorQuads(s.flowers) * 2;
  }
  return reserved;
}
```

## Testing Strategy

Uses Node's built-in `node:test` and `node:assert/strict` (zero extra packages):
- **`test/fuzhou.test.js`:**
  - `isFuzhouBonusTile` / `isHonorTile` / `isBonusTile` classification (36 bonus, 108 suited).
  - Honor quads, all-flowers/all-seasons (including suitless objects), reserved wall growth.
  - Wildcard solver (pure hand, leading Jin sequence, double leading Jin, `jinque`, `sanjindao` self-draw vs discard rejection & size/honor guards, `jinlong`, 5 open melds, non-mutation).
  - Win multipliers, `qiangjin` gating, win-tier `winRank` ordering, zero-sum self-draw and `包三家` discard payouts, invalid `discarderSeat` returning zeroes.
  - Rules & bot guards (discarded Jin unclaimable, Jin excluded from Chi/Pong/Kong, `hasDiscardedJin` blocks discard wins, bot keeps Jin & refuses Jin-only claims).
  - Engine integration (16/17 deal, flipped tail bonus to dealer, snapshot privacy, dealer swap Qiangjin & Tianhu→Jinlong upgrade, non-dealer Qiangjin + 144-tile conservation, `jinque` over closer `pinghu` without premature short-circuit, reserved-wall exhaustive draw & `lianzhuang` increment on `playAgain`, dead-wall Kong guards in rules & engine, complete bot game with zero dangling timers).
- **`test/rules.test.js`:** Checks `VALID_VARIANTS` includes `'fuzhou'`.
- **`test/server.test.js`:** Checks `GET /api/guide/fuzhou` status `200` and payload constants/arrays.

## Boundaries (Delta from `SPEC.md`)

- **Always do:**
  - Keep `game/fuzhouScoring.js` as the single source of truth for scoring constants, win tiers, payouts, and `/api/guide/fuzhou`.
  - Conserve all `144` tiles across deal, bonus replacements, Open Jin, Qiangjin, and exhaustive draws.
  - Keep `fuzhouLive` strictly recipient-private (never leak `jinCount` or other seats' private fields in `seats[i]`).
  - Pass `winRank` into claim comparison and short-circuit logic so higher-tier wins are never preempted by closer lower-tier wins.
  - Keep `barebones-v1` and `hk-old-style` behavior unchanged.
- **Ask first:**
  - Changing scoring constants (`BASE_POINTS`, `BASE_RESERVED_WALL`, win multipliers, `STARTING_POINTS`) or payout semantics (`包三家`).
  - Adding configurable Fuzhou house rules in the Lobby (match round limit, toggling `sanjindao`, half-shooter, etc.).
  - Changing `server.js` `tileId` validation bounds or exposing bonus tiles to client actions.
- **Never do:**
  - Allow a discarded Jin tile to be claimed for Pong/Chi/Kong or directly won off.
  - Allow a Jin tile to be used inside a Chi/Pong/Kong meld.
  - Allow a seat with `discardedJin === true` to win off another player's discard.
  - Mutate caller `closedCounts` inside the wildcard hand solver.
  - Render guide strings or player names via `innerHTML`.

## Success Criteria

- [ ] `npm test` and the `node --check` command pass with zero errors.
- [ ] Host can select `Fuzhou (144)` in the Lobby; non-hosts see `Fuzhou · 16-tile · Jin wildcard`.
- [ ] Deals 16 suited tiles per non-dealer and 17 to dealer after auto-replacing all 36 honors/flowers/seasons from the tail and flipping a suited Jin tile (routing flipped bonus tiles to dealer).
- [ ] Reserved dead wall starts at `18` (incl. face-up Jin) and grows by `+1` per open Kong, `+2` per concealed Kong, and `+2` per honor quad; Kong declarations are blocked when remaining playable tiles cannot cover the extra reserve + replacement draw.
- [ ] Discarding a Jin sets `discardedJin = true` (blocking discard wins for that seat for the rest of the round) and opponents cannot claim or win off a discarded Jin.
- [ ] Opening-turn `qiangjin` (dealer swap incl. Tianhu→Jinlong upgrade, non-dealer first-draw Jin, and non-dealer rob on dealer's first discard) works with 144-tile conservation and zero-sum self-draw payout.
- [ ] Claim window orders simultaneous wins by `winRank` before counter-clockwise seat distance and never prematurely short-circuits a lower-ranked win.
- [ ] `GET /api/guide/fuzhou` returns `FUZHOU_SCORING_GUIDE` and matches runtime constants (`500`, `3`, `18`).
- [ ] Live Tracker, Jin indicator/highlights, `Jin Out` tag, `Qiangjin` button label, Score Breakdown, and `lianzhuang` dealer retention all render cleanly without leaking private fields.
- [ ] `barebones-v1` and `hk-old-style` rooms and tests remain unaffected.

## Out of Scope (Deferred)

- **Fixed match length / round cap & final standings** — Fuzhou currently runs endless dealer-rotation hands with manual **New Match** / **Return to Lobby** controls.
- **Robbing the Kong (`Qiang Gang`)** — deferred across all variants.
- **Lobby house-rule toggles** — e.g., enabling/disabling `sanjindao`, half-shooter vs `包三家`, alternate `BASE_POINTS` or multiplier tables, or disabling `jinlong` upgrade.
- **Three-gold-down / Double-Jin discard rules & extra local patterns** — e.g., `金坎`, `清一色`, `混一色`, `對對胡`, `無花無槓` (not part of this baseline Fuzhou ruleset).
- **Documentation sync in `README.md`** — separate follow-up doc update if desired.

## Open Questions

Please confirm or request adjustments to the shipped contract before finalizing:
1. **Spec status:** Should this stay as the approved baseline (`Status: implemented`), or would you like to change any Fuzhou rule below?
2. **Win-tier rules & multipliers:** Confirm `jinlong` (`×6`, self-draw exact 3 Jins as natural triplet), `tianhu` (`×5`), `qiangjin` (`×5`, standard shape with `<= 3` Jins), `jinque` (`×4`), `sanjindao` (`×3`, self-draw `>= 3` Jins), `self_draw` (`×2`), `pinghu` (`×1`).
3. **Discard-win precedence:** Currently `tianhu (rank 4) > jinlong (rank 3) > qiangjin (rank 2) > jinque / sanjindao (rank 1) > pinghu (rank 0)`. Confirm whether `jinque` should continue beating closer `pinghu` (or tie-break strictly by seat distance).
4. **Match length:** Keep endless dealer-rotation hands (current behavior), or add an East/South (or 16-hand) match limit with final standings like `hk-old-style`?
5. **Discarded Jin rule (`打金`):** Confirm whether discarding a Jin should strictly force self-draw only (`hasDiscardedJin`), and whether a dealer's discarded Jin on turn 1 should also block `qiangjin` (current behavior).
