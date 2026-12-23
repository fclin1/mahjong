# Spec Delta: Variant Picker & Hong Kong Old Style Rules

Status: approved-in-chat (2026-12-22)
Base spec: [SPEC.md](SPEC.md)

## Objective

Add a Lobby **Variant Picker** supporting:
1. **`barebones-v1`** (existing default): 136 tiles, 4 melds + 1 pair, no scoring, standalone hands.
2. **`hk-old-style`**: 144-tile **Hong Kong Old Style** Mahjong with Flowers & Seasons, East/South round progression, dealer retention, running point balances & payouts, configurable **Min Fan** threshold (`0 / 1 / 2 / 3 / 4 / 5`, default `3`), configurable **Max Fan Limit** (`8 / 10 / 13`, default `10`), and an in-match **Scoring Guide** generated from the same data powering the server scorer.

## New Data & Tile Model (`game/tiles.js`, `public/tiles.js`)

Standard tiles remain `id: 0..135`, `index: 0..33` (`COUNT_KIND_COUNT = 34`).
Add 8 unique bonus tiles for `hk-old-style`:
- `id: 136..139`, `index: 34..37`, `suit: 'flower'`, `value: 1..4`, `code: 'F1'..'F4'`, `label: 'F1'..'F4'`, glyph `梅 蘭 菊 竹` (Plum, Orchid, Chrysanthemum, Bamboo)
- `id: 140..143`, `index: 38..41`, `suit: 'season'`, `value: 1..4`, `code: 'S1'..'S4'`, `label: 'S1'..'S4'`, glyph `春 夏 秋 冬` (Spring, Summer, Autumn, Winter)

Exports added to `game/tiles.js`:
- `BONUS_KIND_COUNT = 8`, `TOTAL_TILES_HK = 144`, `BONUS_DEFS` (frozen 8 entries), `ALL_TILE_DEFS` (42 entries)
- `createDeck(options?)` — `{ includeBonus?: boolean }` (default `false` so existing callers/tests remain 136 tiles!)
- `isBonusTile(tile)` — `tile.suit === 'flower' || tile.suit === 'season'`
- `countByIndex(tiles)` — continues returning length-`34` array ignoring bonus tiles (`index >= 34`).

`public/tiles.js` extends `window.MahjongTiles.renderTile` to render `flower` (`梅蘭菊竹`, red-accent corner badge + blossom/number) and `season` (`春夏秋冬`, emerald/gold corner badge + season mark) inline SVGs with zero external assets. `TILE_COUNT` stays `34` for normal tiles (add `ALL_TILE_COUNT: 42`).

## Hong Kong Scoring Engine (`game/hkScoring.js`)

Single source of truth for scoring, payouts, and the in-match Scoring Guide.

### Payout Table (`HK_PAYOUT_TABLE`, per opponent on self-draw)
Index = `cappedFan` (`0..13`):
`[1, 2, 4, 8, 16, 24, 32, 48, 64, 96, 128, 192, 256, 384]`
- **Starting points:** `500` per seat (may go negative).
- **Self-draw win:** Each of the 3 non-winners pays `table[cappedFan]`; winner receives `3 * table[cappedFan]`.
- **Discard win (Full Shooter):** Discarder pays `2 * table[cappedFan]`; winner receives `2 * table[cappedFan]`.
- **Exhaustive draw:** Zero point transfer.

### Supported Fans (Limit Hands stop additive stacking; capped to `maxFan`)

Limit Hands (evaluated first; highest matching wins and caps at `Math.min(fan, maxFan)`):
- Heavenly Hand (`天胡`, 13) — dealer wins on initial dealt hand (before any discard/claim)
- Earthly Hand (`地胡`, 13) — non-dealer wins on dealer's very first discard (no prior melds/discards)
- Thirteen Orphans (`十三么`, 13) — one of each terminal/honor (`0,8,9,17,18,26,27..33`) + 1 duplicate
- Nine Gates (`九蓮寶燈`, 13) — concealed `1112345678999` of one numbered suit + any tile of that suit
- Big Four Winds (`大四喜`, 13) — 4 pongs/kongs of E/S/W/N
- Four Kongs (`十八羅漢`, 13) — 4 kongs
- All Honors (`字一色`, 10) — all melds & pair are winds/dragons
- All Terminals (`清么九`, 10) — all melds & pair are 1s & 9s (no honors)
- Big Three Dragons (`大三元`, 8) — 3 pongs/kongs of Red/Green/White dragons

Regular Patterns (additive across the highest-scoring valid 4-meld+1-pair decomposition, capped at `maxFan`):
- Pure One Suit / Full Flush (`清一色`, 7)
- Small Four Winds (`小四喜`, 6) — 3 wind pongs/kongs + 1 wind pair
- Small Three Dragons (`小三元`, 5) — 2 dragon pongs/kongs + 1 dragon pair
- Mixed One Suit / Half Flush (`混一色`, 3) — 1 numbered suit + honors (mutually exclusive with Full Flush / All Honors)
- All Pongs (`對對胡`, 3) — all 4 melds are pongs/kongs
- Mixed Terminals (`花么九`, 1) — every meld & pair contains a 1, 9, or honor
- Common Hand / All Chows (`平胡`, 1) — all 4 melds are sequences (`chi`)
- Concealed Hand (`門前清`, 1) — zero open melds (concealed Kongs stay concealed)
- Self-Draw (`自摸`, 1)
- Dragon Pong/Kong (`三元牌`, 1 each) — omitted when Big/Small Three Dragons applies
- Round/Prevalent Wind Pong/Kong (`圈風`, 1) — omitted when Big/Small Four Winds applies
- Seat Wind Pong/Kong (`門風`, 1) — omitted when Big/Small Four Winds applies (stacks with Round Wind for Double East = 2)
- Win on Kong Replacement (`槓上開花`, 1)
- Win on Last Tile (`海底撈月 / 河底撈魚`, 1)

Flowers & Seasons (additive on regular hands, omitted on Limit hands):
- All 8 Flowers & Seasons (`八仙過海`, 8) — supersedes bouquets & seat matches
- All 4 Flowers (`一台花 · 花`, 2) — supersedes seat Flower match
- All 4 Seasons (`一台花 · 季`, 2) — supersedes seat Season match
- Matching Seat Flower (`正花`, 1) — Flower `1..4` matches seat wind (`E=1, S=2, W=3, N=4`)
- Matching Seat Season (`正季`, 1) — Season `1..4` matches seat wind (`E=1, S=2, W=3, N=4`)
- No Flowers / Seasons (`無花`, 2) — `flowers.length === 0`

### Exports from `game/hkScoring.js`
- `HK_PAYOUT_TABLE`
- `HK_SCORING_GUIDE` (structured sections: `limitHands`, `patterns`, `flowers`, `payoutTable`, `notes`)
- `STARTING_POINTS = 500`
- `isThirteenOrphans(closedCounts, openMeldsCount)`
- `evaluateHkHand({ closedTiles, openMelds, winningTile, flowers, winType, seatWind, roundWind, isLastTile, isKongReplacement, isFirstTurn, isDealer, maxFan })` → `{ valid, rawFan, cappedFan, isLimit, breakdown: [{ id, name, zh, fan, note }], pointsPerOpponent, discardPayout }`
- `computeRoundPayout({ winnerSeat, discarderSeat, winType, cappedFan })` → `number[4]` (deltas summing to `0`)

## Rules Seam (`game/rules.js`)

Preserve existing barebones functions intact (default behavior unchanged). Add variant-aware parameters via `ctx` (`{ variant, minFan, maxFan, flowers, winType, seatWind, roundWind, isLastTile, isKongReplacement, isFirstTurn, isDealer }`):
- `VALID_VARIANTS = ['barebones-v1', 'hk-old-style']`
- `DEFAULT_HK_CONFIG = { variant: 'hk-old-style', minFan: 3, maxFan: 10 }`
- `HK_MIN_FAN_OPTIONS = [0, 1, 2, 3, 4, 5]`
- `HK_MAX_FAN_OPTIONS = [8, 10, 13]`
- In `hk-old-style`, `isWinningHand` accepts 4 melds + 1 pair OR Thirteen Orphans.
- In `hk-old-style`, `getDiscardClaims` and `getSelfActions` mark `canWin = true` **only when** `evaluateHkHand(...).rawFan >= minFan`. (Sub-threshold "chicken hands" cannot win.)

## Engine & Round Progression (`game/engine.js`)

- Room config: `room.config = { variant: 'barebones-v1', minFan: 3, maxFan: 10 }`.
- New host-only Lobby action: `setRoomConfig(roomCode, playerToken, { variant, minFan, maxFan })` (validates `LOBBY` phase and allowed option values).
- **Hong Kong round progression:**
  - Tracks `roundWind` (`0='E'`, `1='S'`), `roundNumber` (`1..4`), `dealerSeat` (`0..3`), `scores: [500, 500, 500, 500]`, `matchComplete: false`.
  - Seat wind index for any seat: `seatWind = (seat - dealerSeat + 4) % 4` (`0=E, 1=S, 2=W, 3=N`).
  - **First hand of a new match (`startGame` or `newMatch`):** `dealerSeat = 0`, `roundWind = 0` (`E`), `roundNumber = 1`, `scores = [500, 500, 500, 500]`, `matchComplete = false`.
  - **On Win / Exhaustive Draw (`hk-old-style`):**
    - Apply `pointDeltas` to `seat.score`.
    - Store `hkScore` (`{ rawFan, cappedFan, isLimit, minFan, maxFan, breakdown, pointDeltas, updatedScores }`) in `roundResult`.
    - Determine next hand state on `playAgain`:
      - If winner is `dealerSeat` OR result is exhaustive `draw` → **dealer retains seat** (`dealerSeat`, `roundWind`, `roundNumber` unchanged).
      - Else → `dealerSeat = (dealerSeat + 1) % 4`; `roundNumber++`. If `roundNumber > 4`, `roundNumber = 1`, `roundWind++`. After `roundWind === 1 && roundNumber === 4` advances past South-4 → set `matchComplete = true` on `ROUND_END` (host gets **New Match** button resetting to E-1 / 500 pts + **Return to Lobby**).
  - **Bonus (Flower/Season) auto-replacement:**
    - Helper `drawPlayableTile(room, seat, fromTail)` loops drawing from head (or tail for Kong/replacement) moving any `isBonusTile` into `seat.flowers` and immediately drawing replacement from **tail** (`pop`) until a non-bonus tile is drawn or wall is empty.
    - Runs during initial deal (all 4 seats, starting from dealer) and on every subsequent draw / Kong replacement.
    - Tracks `isKongReplacement` (`true` on Kong replacement draw, cleared on next discard) and `isFirstTurn` / `discardCount === 0` / `meldCount === 0` (for Heavenly / Earthly Hand).
- **Snapshot additions (`buildSnapshotForSeat`):**
  - `config: { variant, minFan, maxFan }`
  - `match: { roundWind, roundNumber, dealerSeat, matchComplete }` (`roundWind: 'E'|'S'|null`)
  - Each `seats[i]` adds: `seatWind` (`0..3`), `score` (number | null), `flowers` (array of bonus tile objects, public!)
  - `roundResult` adds optional `hkScore` & `matchComplete` & `finalStandings` (sorted by score desc when `matchComplete`).
  - `barebones-v1` behavior remains completely unchanged (existing 43 tests continue passing!).

## Server API (`server.js`)

- Add Socket.IO event `room:setConfig` `{ variant, minFan?, maxFan? }` (host only, `LOBBY`, strict validation, returns `{ ok, config }`).
- Add `room:newMatch` (host only, `ROUND_END`, resets HK match to E-1 / 500 pts and starts fresh deal; also works like `playAgain` if `matchComplete`).
- Add read-only HTTP endpoint `GET /api/guide/hk-old-style` returning `{ guide: HK_SCORING_GUIDE, payoutTable: HK_PAYOUT_TABLE, minFanOptions, maxFanOptions, startingPoints: STARTING_POINTS }` so the UI Scoring Guide never drifts from `game/hkScoring.js`.

## UI & UX (`public/`)

- **Lobby Variant Picker:** Host selects `Barebones (136)` vs `Hong Kong Old Style (144)`. Selecting HK reveals `Min Fan` (`0..5`, default `3`) and `Max Fan` (`8 / 10 / 13`, default `10`) controls; non-hosts see a read-only rules pill.
- **In-Game HUD (HK mode):**
  - Show round badge (e.g. `East 1 · 3F min / 10F max`) in `.corner-tl` (staying within `max-width: 200px` at `1280×720`!).
  - Show each player's **points** (`500` etc.) and true **seat wind** (`E/S/W/N`, dealer highlighted) in seat headers + compact **flower/season badges** beside open melds.
  - Show **Guide** button in `.corner-tr` (only when `variant === 'hk-old-style'`) opening a clean modal displaying Limit Hands, Regular Patterns, Flowers & Seasons, Active Threshold/Cap badge, and Payout Table fetched from `/api/guide/hk-old-style` (strictly DOM/`textContent`, zero `innerHTML`).
- **End-of-Round Modal (HK mode):** Shows **Fan Breakdown** table (each matched pattern, Chinese name, fan count, capped total vs min fan), **Point Deltas** (`+24`, `-8`, etc.) and updated balances; shows **Final Standings** + **New Match** when `matchComplete === true` (after South-4).
- **Turn status hint:** In HK mode, keep the enlarged `#turn-status-hint` clear and unchanged for barebones.

## Non-Goals (Deferred)

- Robbing the Kong (Qiang Gang)
- Half-shooter / chicken-hand override toggles
- Riichi / Taiwanese variants (now pluggable via `game/rules.js`!)
- Persistent match history across server restarts
