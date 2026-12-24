# Workspace Rules

## Change Approval & Conventional Commits

- After making any change to the repository, **stop and check with the user** whether they accept the change before committing or pushing.
- **Do not run `git commit` or `git push` until the user explicitly says `accept`** (or otherwise explicitly approves that change).
- Once the user accepts, create a commit using the **Conventional Commits** format (`<type>(<optional scope>): <description>`, e.g., `feat(rules): add kong replacement validation`, `fix(ui): align side opponent tile slots`, `style(ui): enlarge round indicator badge`) and run `git push` to publish it to the remote branch.
- Do not include unaccepted or unrelated staged changes in the commit without confirming with the user.

## Visual UI Verification

- When modifying `public/css/` or `public/js/` (especially layouts, overlays, modals, or keyframe animations), run:
  - `npm run test:visual` (captures deterministic `1920x1080` PNGs and checks console/page errors, broken tiles, overlay themes, overflow, and dialog bounds; add `--keyframes` to scrub and inspect `@keyframes` animations, `--video` for `.webm` clips, `--scenario=<id>` to filter, or `--viewport=mobile` / `--viewport=all`).
  - `npm run test:e2e` when changing interactive flows, turn/claim wiring, or round-end transitions (plays live rigged multi-player games across 3 real browser contexts).
- Inspect the generated screenshots in `test-results/visual/` or `test-results/e2e/` before asking the user to `accept`.
- Use `npm run preview:visual` for interactive browser inspection of all scenarios.
