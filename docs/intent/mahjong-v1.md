# Intent: Multiplayer Mahjong Web App — V1

Confirmed: 2026-12-21

- **Outcome:** A minimalist, server-authoritative online multiplayer Mahjong v1 (136 tiles, barebones 4 melds + 1 pair, self-draw and discard wins, all three Kong types with replacement draws, Kong disallowed when 0 wall tiles remain, closest-seat-wins on double Win) served on port 3000 via `node server.js` for Cloudflare Tunnel sharing, with in-memory rooms (5–6 char codes excluding `0/O/1/I`, idle room expiry), strict payload validation, and server-side AI bots (800–1500ms delay).
- **User:** You and your fluent Mahjong-playing friends, primarily on laptops/desktops in landscape (mobile supported as a fallback).
- **Why now:** Get a clean, playable barebones table running fast, structured with a clean rules seam so variants and scoring can be layered on later.
- **Success:** 1–4 humans (plus bots) can create/join a room and play smooth hands with:
  - Always-visible action buttons (`Win`, `Kong`, `Pong`, `Chi`, `Pass`) enabled only when valid, plus a tile picker for multi-combo claims
  - Inline SVG tiles with subtle corner labels, separated 14th drawn tile, hover/select matching-tile highlights, click-to-select / click-again-to-discard, and brief callout tags (`PONG` / `CHI` / `KONG` / `WIN`)
  - Smart claim-window pauses (only when a valid claim exists, 15s auto-pass timer, immediate short-circuit resolution)
  - Full sanitized state snapshots guarded by a monotonic `actionSeq` (clearing timers on every transition)
  - `localStorage` `playerToken` reconnect preserving seat and host privileges, new-tab superseding, and a host **"Replace with Bot"** button for disconnected seats
  - Fresh standalone hands via **Play Again**
- **Constraint:** No build step, no database, no TypeScript/React, no external image assets; modular plain Node `.js` backend (`server.js` + `game/{tiles,rules,engine,bot}.js`) serving only `public/` statically.
- **Out of scope:** Variant rules & fan scoring, flowers/seasons (144-tile), special hands (Seven Pairs, Thirteen Orphans), robbing the Kong, dealer/wind/score progression across hands, beginner tutoring/tenpai hints, accounts/login, chat, and persistent history.
