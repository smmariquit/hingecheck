import { existsSync } from "node:fs";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { applyFoldableEmulation, auditFoldables, formatTerminalSummary, resolvePresets, runDomAudit } from "../src/index.js";

const BROKEN_HTML = `<!doctype html>
<html>
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <style>
    * { box-sizing: border-box; margin: 0; padding: 0; }
    header.sticky-giant {
      position: fixed;
      top: 0; left: 0; right: 0;
      height: 180px;
      background: #1e293b;
      color: white;
    }
    .fixed-380 {
      width: 380px;
      padding: 12px;
      background: #fee2e2;
    }
    .prose {
      font-size: 14px;
      width: 100%;
      margin-top: 200px;
    }
    .center-cta {
      position: fixed;
      top: 240px;
      left: 50%;
      transform: translateX(-50%);
      width: 140px;
      height: 44px;
    }
    dialog#split-modal {
      display: block;
      position: fixed;
      top: 300px;
      left: 50%;
      transform: translateX(-50%);
      width: 360px;
      height: 220px;
      border: 1px solid #000;
    }
  </style>
</head>
<body>
  <div style="position:absolute;top:560px;width:80px;overflow:clip" id="grid">
    <button id="remove" style="margin-left:90px">Remove</button>
  </div>
  <div style="position:absolute;top:620px;width:80px;overflow:auto">
    <button id="scrollable" style="margin-left:90px">Next</button>
  </div>
  <nav style="position:absolute;top:690px;width:312px;overflow:auto;white-space:nowrap">
    <a href="#" style="display:inline-block;width:312px">Home</a><a href="#" id="about">About</a>
  </nav>
  <header class="sticky-giant">Tall Fixed Header</header>
  <svg width="40" height="40" style="overflow:hidden"><rect width="900" height="40"/></svg>
  <div class="fixed-380">Hardcoded 380px card that overflows 344px Z Fold cover</div>
  <p class="prose">
    This long single-column paragraph has no max-width constraint, so when a user unfolds a Galaxy Z Fold or Pixel Fold inner display it stretches edge-to-edge across nearly a thousand CSS pixels and becomes tiring to read across multiple lines of text.
  </p>
  <button id="crease-btn" class="center-cta">Continue</button>
  <dialog id="split-modal" open role="dialog">Centered across the vertical hinge</dialog>
</body>
</html>`;

const CLEAN_HTML = `<!doctype html>
<html>
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <style>
    * { box-sizing: border-box; margin: 0; padding: 0; }
    body { font-family: system-ui, sans-serif; padding: 16px; }
    header.top-bar {
      position: sticky;
      top: 0;
      height: 56px;
      background: #0f172a;
      color: #fff;
      display: flex;
      align-items: center;
      padding-inline: 12px;
    }
    @media (max-height: 480px), (vertical-viewport-segments: 2) {
      header.top-bar { position: static; }
    }
    .card {
      width: min(100%, 26rem);
      padding: 16px;
    }
    .prose {
      max-width: 60ch;
      font-size: 16px;
      line-height: 1.5;
    }
    .primary-btn {
      min-width: 44px;
      min-height: 44px;
      padding: 10px 16px;
      margin-top: 12px;
    }
  </style>
</head>
<body>
  <header class="top-bar">Fold-Aware App</header>
  <main class="card">
    <p class="prose">
      This paragraph uses a fluid container and a 60ch measure so it reads cleanly on a 344px cover screen and an unfolded 884px inner display alike.
    </p>
    <button class="primary-btn">Save plan</button>
  </main>
</body>
</html>`;

describe("auditFoldables end-to-end", () => {
  let server: http.Server;
  let baseUrl = "";
  let tmpDir = "";

  beforeAll(async () => {
    tmpDir = await mkdtemp(path.join(os.tmpdir(), "hingecheck-test-"));
    server = http.createServer((req, res) => {
      res.writeHead(req.url === "/missing" ? 404 : 200, { "content-type": "text/html; charset=utf-8" });
      if (req.url === "/segments" || req.url === "/reference") {
        const media = req.url === "/segments" ? "(horizontal-viewport-segments: 2)" : "all";
        res.end(`<meta name="viewport" content="width=device-width"><style>
          body { background: red } @media ${media} { body { background: green } }
        </style>`);
      } else if (req.url === "/stale") {
        res.end(`<meta name="viewport" content="width=device-width">
          <div style="overflow:clip;width:150px"><button id="more">More</button></div>
          <script>
            if (innerWidth < 400) addEventListener("resize", () => {
              if (innerWidth > 700) document.querySelector("#more").style.marginLeft = "200px";
            });
          </script>`);
      } else if (req.url === "/delayed") {
        res.end(`<meta name="viewport" content="width=device-width"><main>Loading…</main>
          <script>setTimeout(() => document.body.innerHTML = '<div style="width:900px">Planner</div>', 800)</script>`);
      } else if (req.url === "/clean") {
        res.end(CLEAN_HTML);
      } else {
        res.end(BROKEN_HTML);
      }
    });
    await new Promise<void>((resolve) => {
      server.listen(0, "127.0.0.1", () => resolve());
    });
    const addr = server.address();
    if (addr && typeof addr === "object") {
      baseUrl = `http://127.0.0.1:${addr.port}`;
    }
  });

  afterAll(async () => {
    await new Promise<void>((resolve) => server.close(() => resolve()));
    if (tmpDir) await rm(tmpDir, { recursive: true, force: true });
  });

  it("keeps viewport segments active while capturing screenshots", async () => {
    async function capture(name: string) {
      const report = await auditFoldables({
        url: `${baseUrl}/${name}`,
        outDir: path.join(tmpDir, name),
        presetIds: ["z-fold-book"],
        contactSheet: false,
        waitMs: 100,
      });
      const result = report.results[0]!;
      expect(result.signals.segmentCount).toBe(2);
      return readFile(result.screenshotPath);
    }
    const segmented = await capture("segments");
    expect(segmented.equals(await capture("reference"))).toBe(true);
  }, 45_000);

  it("waits for delayed content by default before checking overflow", async () => {
    const report = await auditFoldables({
      url: `${baseUrl}/delayed`,
      outDir: path.join(tmpDir, "delayed"),
      presetIds: ["z-fold-cover"],
      contactSheet: false,
    });
    expect(report.results[0]!.issues.some((i) => i.rule === "horizontal-overflow")).toBe(true);
  }, 15_000);

  it("rejects an HTTP error page instead of reporting a clean audit", async () => {
    await expect(auditFoldables({
      url: `${baseUrl}/missing`,
      outDir: path.join(tmpDir, "missing"),
      presetIds: ["z-fold-cover"],
    })).rejects.toThrow(/HTTP 404/);
  }, 15_000);

  it("explains a clipped control that only appears after a live resize", async () => {
    const report = await auditFoldables({
      url: `${baseUrl}/stale`,
      outDir: path.join(tmpDir, "stale"),
      presetIds: ["z-fold-cover"],
      checkTransition: true,
      contactSheet: false,
    });
    expect(report.transition?.issues).toEqual([
      expect.objectContaining({ rule: "unfold-transition-artifact", sourceRule: "clipped-control", selector: "#more" }),
    ]);
    expect(formatTerminalSummary(report)).toContain("clipped-control @ #more");
    expect(await readFile(report.markdownPath, "utf8")).toContain("transition-unfold.png");
  }, 30_000);

  it("excludes existing book issues from filtered transition checks", async () => {
    const report = await auditFoldables({
      url: `${baseUrl}/broken`,
      outDir: path.join(tmpDir, "filtered"),
      presetIds: ["z-fold-cover"],
      checkTransition: true,
      contactSheet: false,
      waitMs: 50,
    });
    expect(report.results.map((r) => r.preset.id)).toEqual(["z-fold-cover"]);
    expect(report.transition?.issues).toHaveLength(0);
  }, 45_000);

  it("detects cover overflow, hinge-split modal, hinge-occluded button, sticky chrome, and overwide prose", async () => {
    const outDir = path.join(tmpDir, "broken");
    const report = await auditFoldables({
      url: `${baseUrl}/broken`,
      outDir,
      presetIds: ["z-fold-cover", "z-fold-book", "z-flip-cover"],
      waitMs: 50,
    });

    const cover = report.results.find((r) => r.preset.id === "z-fold-cover")!;
    expect(cover.issues.filter((i) => i.rule === "scrollable-navigation")).toEqual([
      expect.objectContaining({ selector: "#about", severity: "warn" }),
    ]);
    expect(cover.issues.filter((i) => i.rule === "clipped-control")).toEqual([
      expect.objectContaining({ selector: "#remove", message: expect.stringContaining("#grid") }),
    ]);
    expect(cover.issues.some((i) => i.rule === "horizontal-overflow")).toBe(true);
    expect(cover.issues.some((i) => i.selector.includes("rect"))).toBe(false);

    const book = report.results.find((r) => r.preset.id === "z-fold-book")!;
    expect(book.issues.some((i) => i.rule === "hinge-split-modal")).toBe(true);
    expect(book.issues.some((i) => i.rule === "hinge-occluded-control")).toBe(true);
    expect(book.issues.some((i) => i.rule === "overwide-prose")).toBe(true);

    const flipCover = report.results.find((r) => r.preset.id === "z-flip-cover")!;
    expect(flipCover.issues.some((i) => i.rule === "clipped-fixed-chrome")).toBe(true);

    expect(report.contactSheetPath && existsSync(report.contactSheetPath)).toBe(true);
    expect(existsSync(report.markdownPath)).toBe(true);
    expect(existsSync(report.jsonPath)).toBe(true);
  }, 45_000);

  it("passes cleanly on a fold-aware responsive layout across postures and live unfold transition", async () => {
    const outDir = path.join(tmpDir, "clean");
    const report = await auditFoldables({
      url: `${baseUrl}/clean`,
      outDir,
      presetIds: ["z-fold-cover", "z-fold-book", "z-flip-cover"],
      checkTransition: true,
      waitMs: 50,
    });

    expect(report.summary.errors).toBe(0);
    expect(report.summary.warnings).toBe(0);
    expect(report.transition?.issues).toHaveLength(0);
  }, 45_000);
});

it("lets an agent locate a clipped item in a repeated menu after unfolding", async () => {
  const { launchChromiumBrowser } = await import("../src/runner.js");
  const browser = await launchChromiumBrowser();
  try {
    const page = await browser.newPage();
    const [cover, book] = resolvePresets(["z-fold-cover", "z-fold-book"]);
    const { cdpSession } = await applyFoldableEmulation(page, cover);
    const row = '<section><div><div><div><button class="action">Remove</button></div></div></div></section>';
    await page.setContent(`<meta name="viewport" content="width=device-width,initial-scale=1"><style>
      section {overflow:hidden;width:100px}
      @media(min-width:700px) {section:last-of-type button {margin-left:120px}}
    </style>${row}${row}`);
    expect((await runDomAudit(page, cover)).issues.some(i => i.rule === "clipped-control")).toBe(false);
    await applyFoldableEmulation(page, book, cdpSession);
    const issue = (await runDomAudit(page, book)).issues.find(i => i.rule === "clipped-control")!;
    const target = page.locator(issue.selector);
    expect(await target.count()).toBe(1);
    expect(await target.evaluate(el => el.closest("section")?.matches(":last-of-type"))).toBe(true);
    await page.addStyleTag({ content: "section:last-of-type button {margin-left:0}" });
    await target.click({ trial: true });
    expect((await runDomAudit(page, book)).issues.some(i => i.rule === "clipped-control")).toBe(false);
  } finally {
    await browser.close();
  }
}, 15_000);

it("only reports the dialog when its parent fades in", async () => {
  const { launchChromiumBrowser } = await import("../src/runner.js");
  const browser = await launchChromiumBrowser();
  try {
    const page = await browser.newPage();
    const [book] = resolvePresets(["z-fold-book"]);
    await applyFoldableEmulation(page, book);
    await page.setContent(`<meta name="viewport" content="width=device-width">
      <section style="opacity:0"><div id="menu" role="dialog" style="width:240px;margin:auto">
        <button style="width:100%">Continue</button>
      </div></section>`);
    expect((await runDomAudit(page, book)).issues).toEqual([]);
    await page.locator("section").evaluate(el => el.style.opacity = "1");
    expect((await runDomAudit(page, book)).issues.map(i => i.selector)).toContain("#menu");
  } finally {
    await browser.close();
  }
}, 15_000);
