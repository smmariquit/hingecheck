# hingecheck

A centered print button can land right on the fold. Hingecheck opens a URL in Chromium, tests six foldable layouts and points to the CSS selectors that need attention.

[Watch the 19-second Studio demo](https://github.com/smmariquit/hingecheck/releases/download/v1.1.0/hingecheck-studio.mp4) | [Download v1.1.0](https://github.com/smmariquit/hingecheck/releases/tag/v1.1.0) | [View all six audit screenshots](demo/shots/before.png)

## Hingecheck Studio

![Studio shows a live train ticket crossing a flexible crease and the CSS that moves it to one pane.](demo/studio.png)

Use Node.js 20 or newer. Install Studio and the audit CLI from GitHub Releases in your project.

```sh
npm install -D https://github.com/smmariquit/hingecheck/releases/download/v1.1.0/hingecheck-1.1.0.tgz
npx playwright install chromium
npx hingecheck --studio
```

Open the local address printed by the CLI. Use **Pick element** to select the ticket, then switch to **24px gap**. Click **Apply CSS** to move the ticket out of the hinge. Tap the return button, unfold the device and watch the page keep your selection.

To try your own app, start its dev server, then run `npx hingecheck --studio http://localhost:3000`. Studio uses an isolated Chromium session. Only preview sites you trust. Taps reach the real page and can submit forms. CSS overrides stay in that preview. The local server binds to the loopback interface. Stop it with Ctrl+C.

### How the browser handles a fold

The page has one DOM. Centering a dialog still centers it across the whole viewport. On an 884px book display, Studio can emulate a flexible crease with two 442px panes, or two 430px panes separated by a 24px gap. Open the segment count in the inspector to see the browser’s actual media queries and environment variables.

```css
main {
  display: grid;
  place-items: center;
  height: 100dvh;
}
@media (horizontal-viewport-segments: 2) {
  main { width: env(viewport-segment-width 0 0); }
}
@media (vertical-viewport-segments: 2) {
  main { height: env(viewport-segment-height 0 0); }
}
```

The first segment starts at column and row zero. The first rule limits the container to the left pane. The second uses the top pane in tabletop mode. Browsers without these features keep the base layout.

Chromium performs layout and captures a frame after each interaction. Three.js bends that frame around the hinge. Drag to rotate, use the wheel to scroll and click the screen to tap. WebGL 2 enables the 3D view. A flat capture is available without it. Studio samples the page on demand, so animations on the target page won’t play continuously.

The angle slider controls the model. In this simulation, 180° selects continuous posture, while a bend selects folded posture. A fixed gap keeps both segments even when flat. Real hardware can choose different thresholds. See the [Device Posture specification](https://www.w3.org/TR/device-posture/) and [Chromium’s viewport segment guide](https://developer.chrome.com/blog/viewport-segments-api-shipped).

## Audit a URL

```sh
npx hingecheck http://localhost:3000 --check-transition
```

Open `hingecheck-report/contact-sheet.png` to compare layouts. Read `report.md` for the selectors and suggested fixes. The transition check unfolds the page without reloading it.

## Reproduce the audit demo

![The original ticket crosses the hinge. The fixed ticket fits in the left pane.](demo/preview.png)

[Download the offline comparison](https://github.com/smmariquit/hingecheck/releases/download/v1.0.0/hingecheck-demo.zip). Unzip the demo and open `demo/index.html` to compare the screenshots offline. To audit the ticket yourself, serve the demo folder from the repository root with `python3 -m http.server 4178 --bind 127.0.0.1 --directory demo`. Run these commands from the project where you installed Hingecheck.

```sh
npx hingecheck 'http://127.0.0.1:4178/ticket.html?before' --out before --fail-on none
npx hingecheck 'http://127.0.0.1:4178/ticket.html?fixed' --out fixed --fail-on warn
```

The original ticket exceeds the narrowest cover by 46px. The simulated hinge cuts through the print button on both book layouts. A fluid width and viewport segment CSS clear all seven errors and both warnings. [Compare the fixed audit](demo/shots/fixed.png).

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

- **`horizontal-overflow`** (`error`): Document `scrollWidth` exceeds viewport width; identifies overflowing containers and pixel delta.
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

  --studio               Launch the local simulator with the supplied URL or the demo
  --out <dir>            Output directory (default: ./hingecheck-report)
  --presets <ids>        Comma-separated preset IDs (default: all)
  --check-transition     Test live cover -> unfolded DOM continuity without reload
  --no-contact-sheet     Skip rendering contact-sheet.png
  --no-hinge-overlay     Omit visual dashed hinge seam overlay on screenshots
  --wait <ms>            Extra settle wait after page load in ms (default: 250)
  --timeout <ms>         Navigation timeout in ms (default: 30000)
  --fail-on <level>      Fail on errors (default), warnings too (warn), or neither (none)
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

## Limits

The presets model CSS geometry in Chromium. The 24px hinge bands are synthetic stress tests. A warning means a control overlaps that band. Real creases vary by device. Check glare, browser toolbars and reach on hardware before release.

## Development

Run `npm run studio` after setup to launch Studio from a checkout.

```sh
npm ci
npx playwright install chromium
npm run typecheck
npm run build
npm test
```

## License

MIT
