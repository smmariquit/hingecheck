---
name: hingecheck
description: Audit and fix web UIs across foldable devices, narrow cover screens, unfolded inner displays, tabletop postures, and physical hinge seams using Chromium CDP (Viewport Segments API and Device Posture API). Use when testing responsive layouts on Galaxy Z Fold, Pixel Fold, or Galaxy Z Flip, fixing overflow on 344px cover screens, docking modals or toolbars away from the center fold crease, or generating a visual foldable contact sheet.
---

# Foldable UI Audit & Fix Workflow (`hingecheck`)

Use the installed local CLI. If it’s missing, install the [GitHub release](https://github.com/smmariquit/hingecheck/releases/tag/v1.0.0) using the README instructions before running the audit. Run `npx playwright install chromium` if Chromium is missing.


Run `npx hingecheck <url> --check-transition` to audit any local or live web UI across 6 foldable postures (Galaxy Z Fold cover, Z Fold inner book, Pixel 9 Pro Fold inner, Z Fold tabletop, Z Flip Flex tabletop, and Z Flip cover window).

1. Execute `npx hingecheck <url> --check-transition --out ./hingecheck-report`.
2. Read `./hingecheck-report/report.md` for selector-level failures (`horizontal-overflow`, `hinge-split-modal`, `hinge-occluded-control`, `clipped-fixed-chrome`, `overwide-prose`, `cramped-cover-target`, `unfold-transition-artifact`).
3. Inspect `./hingecheck-report/contact-sheet.png` visually to spot awkward single-column stretching or crease collisions.
4. Fix issues using fluid CSS (`min(100%, ...)`, `minmax(0, 1fr)`, `max-width: 65ch`) paired with `@media (horizontal-viewport-segments: 2)`, `@media (vertical-viewport-segments: 2)`, `env(viewport-segment-*)`, and `@media (max-height: 480px)` fallbacks.
5. Re-run `npx hingecheck <url> --check-transition` and verify all postures pass.
