# hingecheck

Paste a URL into Hingecheck Studio to check how your site fits a foldable screen. Switch devices or bend the display to check the new layout.

[![Room TBA moves from the simulated iPhone Duo cover to its folding inner display. Download the 18-second video.](demo/room-tba.gif)](https://github.com/smmariquit/hingecheck/releases/download/v1.4.1/room-tba.mp4)

Try the demo with [Room TBA](https://room-tba.uplb.tools/). Choose **iPhone Duo**, switch from **Outer portrait** to **Inner landscape**, then click **Bend**. Click the issue count to see what Chromium measured.

[Download v1.4.2](https://github.com/smmariquit/hingecheck/releases/tag/v1.4.2) | [See the CSS fix for a ticket crossing the fold](demo/studio.png) | [View all six audit screenshots](demo/shots/before.png)

[Compare six layouts in the browser](https://hingecheck.pages.dev/) or [browse the foldable design resources](https://hingecheck.pages.dev/#resources).

## Hingecheck Studio

Use Node.js 20 or newer. Install Studio and the audit CLI from GitHub Releases in your project.

```sh
npm install -D https://github.com/smmariquit/hingecheck/releases/download/v1.4.2/hingecheck-1.4.2.tgz
npx playwright install chromium
npx hingecheck --studio
```

For Bun, keep Node.js installed for the CLI and run these commands.

```sh
bun add -D https://github.com/smmariquit/hingecheck/releases/download/v1.4.2/hingecheck-1.4.2.tgz
bunx --no-install playwright install chromium
bunx --no-install hingecheck --studio
```

Open the local address printed by the CLI. Use **Pick element** to select the ticket, then switch to **24px gap**. Click **Apply CSS** to move the ticket out of the hinge. Tap the return button, unfold the device and watch the page keep your selection.

Paste your site or `localhost:3000` into the URL field and press Enter. Studio checks the selected view automatically. Click the issue count to inspect the results. Changing the device or posture checks the new layout. Studio uses an isolated Chromium session. Only preview sites you trust. Taps reach the real page and can submit forms. CSS overrides stay in that preview. The local server binds to the loopback interface. Stop it with Ctrl+C.

### How the browser handles a fold

The page has one DOM. Centering a dialog still centers it across the whole viewport. On an 884px book display, Studio can emulate a flexible crease with two 442px panes, or two 430px panes separated by a 24px gap. Select the segment count to inspect reported issues and jump to a selector. Open the same panel to see the browser’s actual media queries and environment variables.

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

## Test iPhone Duo

Choose **iPhone Duo** in Studio and select a window size. The ten choices cover outer and inner screens in both orientations plus a single split window, with Safari’s bars expanded or collapsed.

Choose an inner iPhone Duo screen in Studio and click **Bend**. A simulated crease runs vertically in landscape and horizontally in portrait. It hides zero pixels. Click **Flat** to reset the view. CLI audits still use flat viewports.

```sh
npx --no-install hingecheck --demo fixed --presets iphone-duo --check-transition
npx --no-install hingecheck http://localhost:3000 --presets iphone-duo
```

Duo-only audits unfold from 382×580 to 951×585 without reloading. The default six presets stay unchanged. The Duo views reproduce WebKit's CSS dimensions in Chromium at scale 1. They don’t simulate Safari, a physical gap or a specific screen density. Safari 27.1 gates posture and segment APIs behind flags.

### Check Room TBA on iPhone Duo

To try the public planner in Studio, run `npx hingecheck --studio https://room-tba.uplb.tools/planner`. Studio uses Chromium. Its 24px gap simulates an obstruction. A flexible crease can hide zero pixels.

The Room TBA example checks [WebKit’s five iPhone Duo window sizes](https://webkit.org/blog/18486/webkit-features-for-safari-27-1/) with browser bars expanded and collapsed. Run it from a source checkout after `npm ci`.

```sh
npx playwright install chromium webkit
node demo/room-tba.mjs chromium
node demo/room-tba.mjs webkit
```

The script opens the public site in a fresh session. It resizes the same page and measures the planner header. It then opens a sample plan and taps the Wednesday lab. It checks whether the class menu receives taps without activating either action. Screenshots go to `hingecheck-report/room-tba/`. Exit code 1 means a check failed or the script couldn't finish. Update the sample plan and its label if the class changes.

These runs test CSS dimensions in desktop browser engines. They can't reproduce the phone’s controls or input hardware.

## Reproduce the audit demo

![The original ticket crosses the hinge. The fixed ticket fits in the left pane.](demo/preview.png)

The package includes both versions of the ticket. Once you've installed Chromium, you can run these checks offline without a server.

```sh
npx --no-install hingecheck --demo before --out before --fail-on none
npx --no-install hingecheck --demo fixed --out fixed --fail-on warn
```

The original ticket exceeds the narrowest cover by 46px. The simulated hinge cuts through the print button on both book layouts. A fluid width and viewport segment CSS clear all seven errors and both warnings. [Compare the fixed audit](demo/shots/fixed.png).

## Share a finding with a coding agent

In Studio, select the segment count and choose **Copy for agent**. Paste the result into your coding assistant with the steps that opened the affected view. Review the selectors before sharing. The text includes measurements and findings. It leaves out the page URL, screenshot and CSS source.

## Install as an AI coding skill

Works with Codex CLI, Claude Code, Antigravity, Cursor, and OpenCode:

```bash
npx skills add smmariquit/hingecheck
```

Or copy [`SKILL.md`](./SKILL.md) into `.agents/skills/hingecheck/SKILL.md` or `.claude/skills/hingecheck/SKILL.md`.

## Built-in foldable postures

The CLI uses a synthetic 24px gap for its folded presets. Treat crossings as stress test results. The mask width doesn’t describe the hardware listed below.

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
- **`hinge-occluded-control`** (`warn`) flags controls that overlap the simulated gap. It ignores intentionally wide bars.
- **`clipped-fixed-chrome`** (`warn`): `position: fixed` or `sticky` bars consuming over 38% of the viewing pane height on compact or tabletop postures.
- **`overwide-prose`** (`warn`): Multi-line text blocks stretching past `760px` (`> 90` chars/line) on unfolded inner displays.
- **`scrollable-navigation`** points to the first item whose center falls outside a horizontally scrolling navigation bar or tab list. Check the scroll cue before changing intentional scrolling.
- **`clipped-control`** warns when a tap at the center of a control misses and that point falls outside a container with hidden or clipped overflow. It checks centers inside the viewport and skips scrollable axes.
- **`cramped-cover-target`** (`warn`): Interactive controls squished below `24x24px` (WCAG 2.2 AA minimum) or clipping labels on `<= 360px` cover displays.
- **`unfold-transition-artifact`** (`error`/`warn`): Regressions that appear only when resizing live from `344x882` cover to `884x1104` inner without reloading (`--check-transition`).

## Outputs

Running `hingecheck` writes three artifacts to `--out` (default `./hingecheck-report`):

- `contact-sheet.png` - Side-by-side grid of all audited postures with dashed hinge overlays and pass/warn/error badges (rendered via headless Chromium with zero native C++ image dependencies).
- `report.md` - Selector-level breakdown with CSS fix hints for coding agents and PR reviews.
- `report.json` - The report records posture and segment count. Each finding includes the available element bounds.

## CLI options

```text
hingecheck <url> [options]

  --studio               Launch the local simulator with the supplied URL or the demo
  --demo <before|fixed>  Audit the bundled ticket offline
  --out <dir>            Output directory (default: ./hingecheck-report)
  --presets <ids>        Comma-separated preset IDs (default: six, iphone-duo: ten sizes)
  --check-transition     Unfold from the Duo cover on Duo-only runs or the Z Fold otherwise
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

## Check a page that loads data

Check the screenshot before trusting a clean report. By default, Studio and the CLI wait up to 2.5 seconds for a blank page or a single “Loading…” line to change. A map can still be missing its tiles when the controls appear.

Pass `--wait 2000` to replace the CLI’s automatic wait with a fixed two seconds after page load. In Playwright, wait for the content you need before calling `runDomAudit`. The example below waits for the menu after unfolding.

On Room TBA, the controls appeared before the map. This command captured the tiles on our test connection. Adjust the delay for yours.

```sh
npx hingecheck https://room-tba.uplb.tools/ --presets iphone-duo-inner-landscape --wait 8000
```

## Test an open menu with Playwright

Use `runDomAudit` to check a page in your existing Chromium test without reloading it.

```js
import { applyFoldableEmulation, resolvePresets, runDomAudit } from "hingecheck"

const [cover, book] = resolvePresets(["z-fold-cover", "z-fold-book"])
const { cdpSession } = await applyFoldableEmulation(page, cover)
await page.goto("http://localhost:3000")
await page.getByRole("button", { name: "Options" }).click()
console.log((await runDomAudit(page, cover)).issues)
await applyFoldableEmulation(page, book, cdpSession)
await page.getByRole("menu").waitFor()
console.log((await runDomAudit(page, book)).issues)
```

Replace the URL and locators with yours. The audit reads the current layout without tapping anything. Use a trial click to check whether Playwright can reach a specific menu item.

## Limits

The presets model CSS geometry in Chromium. The 24px hinge bands are synthetic stress tests. A `hinge-occluded-control` warning means a control overlaps that band. Real creases vary by device. Check glare, browser toolbars and reach on hardware before release.

[Report a missed issue or a false alarm](https://github.com/smmariquit/hingecheck/issues/new?template=layout.md). A small example with the steps to reproduce it helps us check the fix.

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
