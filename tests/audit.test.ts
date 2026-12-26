import { existsSync } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { auditFoldables } from "../src/index.js";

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
  <header class="sticky-giant">Tall Fixed Header</header>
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
      res.writeHead(200, { "content-type": "text/html; charset=utf-8" });
      if (req.url === "/clean") {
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

  it("detects cover overflow, hinge-split modal, hinge-occluded button, sticky chrome, and overwide prose", async () => {
    const outDir = path.join(tmpDir, "broken");
    const report = await auditFoldables({
      url: `${baseUrl}/broken`,
      outDir,
      presetIds: ["z-fold-cover", "z-fold-book", "z-flip-cover"],
      waitMs: 50,
    });

    const cover = report.results.find((r) => r.preset.id === "z-fold-cover")!;
    expect(cover.issues.some((i) => i.rule === "horizontal-overflow")).toBe(true);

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
