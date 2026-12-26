# hingecheck

Audit web UIs across foldable devices, postures, and physical hinge seams from the command line or any coding agent.

Most responsive checks test a 1440px laptop and a 390px phone. Foldables fail in the spaces between: **344px** outer cover displays (Galaxy Z Fold closed), **884x1104** and **1038x1080** near-square inner displays with a physical center crease, half-folded **tabletop (Flex)** postures, and **360x374** outer cover windows (Galaxy Z Flip).

`hingecheck` drives Playwright + Chromium DevTools Protocol (`Emulation.setDeviceMetricsOverride` `displayFeature` and `Emulation.setDevicePostureOverride`) to emulate real W3C **Viewport Segments** and **Device Posture** signals, run deterministic DOM layout checks, and render a single annotated contact sheet PNG.

## Quick start

```bash
npx hingecheck http://localhost:3000
```

Test live cover-to-inner unfolding without a page reload:

```bash
npx hingecheck http://localhost:3000 --check-transition --out ./hingecheck-report
```

## Install as an AI coding skill

Works with Codex CLI, Claude Code, Antigravity, Cursor, and OpenCode:

```bash
npx skills add smmariquit/hingecheck
```

Or copy [`SKILL.md`](./SKILL.md) into `.agents/skills/hingecheck/SKILL.md` or `.claude/skills/hingecheck/SKILL.md`.

## Built-in foldable postures

| Preset ID | Device / State | CSS Viewport | Posture & Hinge | What it catches |
|---|---|---|---|---|
| `z-fold-cover` | Galaxy Z Fold 6 (Closed) | `344x882` | `continuous` | Hardcoded 375px widths, horizontal overflow, clipped toolbars |
| `z-fold-book` | Galaxy Z Fold 6 (Unfolded) | `884x1104` | `folded`, vertical hinge @ `430px` (`24px`) | Centered modals and buttons straddling the vertical crease, 95ch prose |
| `pixel-fold-book` | Pixel 9 Pro Fold (Unfolded) | `1038x1080` | `folded`, vertical hinge @ `507px` (`24px`) | Desktop 1024px breakpoint collisions on a 1:1 touch screen |
| `z-fold-tabletop` | Galaxy Z Fold 6 (Half-Folded) | `884x1104` | `folded`, horizontal hinge @ `540px` (`24px`) | Dialogs and controls split across the horizontal tabletop bend |
| `z-flip-flex` | Galaxy Z Flip 6 (Half-Folded) | `360x840` | `folded`, horizontal hinge @ `408px` (`24px`) | Primary CTAs and inputs sitting inside the mid-screen clamshell fold |
| `z-flip-cover` | Galaxy Z Flip 6 (Flex Window) | `360x374` | `continuous` | Sticky headers and cookie banners eating >38% of vertical height |

## Rules checked

- **`horizontal-overflow`** (`error`): Document `scrollWidth` exceeds viewport width; pinpoints the deepest overflowing DOM selectors and pixel delta.
- **`hinge-split-modal`** (`error`): Open `<dialog>` or `[role="dialog"]` centered across the vertical or horizontal hinge seam instead of docking to one segment.
- **`hinge-occluded-control`** (`warn`): Interactive buttons, links, tabs, or inputs overlapping the physical fold dead zone (ignoring intentional full-bleed bars).
- **`clipped-fixed-chrome`** (`warn`): `position: fixed` or `sticky` bars consuming over 38% of the viewing pane height on compact or tabletop postures.
- **`overwide-prose`** (`warn`): Multi-line text blocks stretching past `760px` (`> 90` chars/line) on unfolded inner displays.
- **`cramped-cover-target`** (`warn`): Interactive controls squished below `24x24px` (WCAG 2.2 AA minimum) or clipping labels on `<= 360px` cover displays.
- **`unfold-transition-artifact`** (`error`/`warn`): Regressions that appear only when resizing live from `344x882` cover to `884x1104` inner without reloading (`--check-transition`).

## Outputs

Running `hingecheck` writes three artifacts to `--out` (default `./hingecheck-report`):

- `contact-sheet.png` - Side-by-side grid of all audited postures with dashed hinge overlays and pass/warn/error badges (rendered via headless Chromium with zero native C++ image dependencies).
- `report.md` - Selector-level breakdown with CSS fix hints for coding agents and PR reviews.
- `report.json` - Structured report including `navigator.devicePosture`, `visualViewport.segments`, bounding rects, and exit summary.

## CLI options

```text
hingecheck <url> [options]

  --out <dir>            Output directory (default: ./hingecheck-report)
  --presets <ids>        Comma-separated preset IDs (default: all)
  --check-transition     Test live cover -> unfolded DOM continuity without reload
  --no-contact-sheet     Skip rendering contact-sheet.png
  --no-hinge-overlay     Omit visual dashed hinge seam overlay on screenshots
  --wait <ms>            Extra settle wait after page load in ms (default: 250)
  --timeout <ms>         Navigation timeout in ms (default: 30000)
  --fail-on <level>      Exit code 1 on "error", "warn", or "none" (default: error)
  --json                 Print JSON report to stdout
  --list-presets         List built-in foldable presets and exit
```

## Programmatic API

```ts
import { auditFoldables } from "hingecheck";

const report = await auditFoldables({
  url: "http://localhost:5173",
  presetIds: ["z-fold-cover", "z-fold-book", "z-flip-cover"],
  checkTransition: true,
  outDir: "./hingecheck-report",
});

console.log(report.summary);
```

## What emulation covers vs physical hardware

`hingecheck` uses real Chromium CDP display features (Viewport Segments API in Chromium 138+ and Device Posture API in Chromium 132+). It accurately catches CSS geometry, hinge collisions, breakpoint gaps, and resize continuity bugs. It does not simulate optical crease glare, OEM browser toolbars (such as Samsung Internet's bottom bar or One UI taskbar), or physical thumb reachability. For final hardware sign-off without buying a device, pair `hingecheck` with Samsung Remote Test Lab or Android Studio's foldable AVD (`adb emu fold` / `adb emu posture`).

## License

MIT
