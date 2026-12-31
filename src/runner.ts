import { existsSync, readdirSync } from "node:fs";
import { mkdir, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { type Browser, type CDPSession, type Page, chromium, errors } from "playwright";
import { renderContactSheet } from "./contact-sheet.js";
import { runDomAudit } from "./dom-audit.js";
import { applyFoldableEmulation, injectHingeOverlay, removeHingeOverlay } from "./emulate.js";
import { FOLDABLE_PRESETS, resolvePresets } from "./presets.js";
import { formatMarkdownReport } from "./report.js";
import type {
  AuditOptions,
  AuditReport,
  PresetAuditResult,
  TransitionAuditResult,
} from "./types.js";

export async function waitForInitialContent(page: Page): Promise<void> {
  // Some client-rendered apps mount after the load event.
  try {
    await page.waitForFunction(() => {
      const text = document.body?.innerText.trim();
      if (text) return !/^loading\b.*$/i.test(text);
      return !!document.querySelector("img, svg, video, canvas, iframe, input, textarea, button");
    }, undefined, { timeout: 2500 });
  } catch (error) {
    if (!(error instanceof errors.TimeoutError)) throw error;
  }
}

async function captureViewport(session: CDPSession, file: string): Promise<void> {
  // Playwright's screenshot resets the display feature before capturing the page.
  const { data } = await session.send("Page.captureScreenshot", { format: "png" });
  await writeFile(file, Buffer.from(data, "base64"));
}

function findCachedPlaywrightChromium(): string | undefined {
  const roots = [
    process.env.PLAYWRIGHT_BROWSERS_PATH,
    path.join(os.homedir(), ".cache", "ms-playwright"),
    path.join(os.homedir(), "Library", "Caches", "ms-playwright"),
  ].filter((p): p is string => Boolean(p && existsSync(p)));

  const candidates = [
    ["chrome-headless-shell-linux64", "chrome-headless-shell"],
    ["chrome-linux", "chrome"],
    ["chrome-headless-shell-mac-arm64", "chrome-headless-shell"],
    ["chrome-headless-shell-mac-x64", "chrome-headless-shell"],
    ["chrome-win", "chrome.exe"],
  ];

  for (const root of roots) {
    const dirs = readdirSync(root)
      .filter((d) => d.startsWith("chromium_headless_shell-") || d.startsWith("chromium-"))
      .sort()
      .reverse();
    for (const dir of dirs) {
      for (const rel of candidates) {
        const bin = path.join(root, dir, ...rel);
        if (existsSync(bin)) return bin;
      }
    }
  }
  return undefined;
}

export async function launchChromiumBrowser(executablePath?: string): Promise<Browser> {
  const explicit = executablePath ?? process.env.HINGECHECK_CHROME_PATH;
  if (explicit) {
    return chromium.launch({ headless: true, executablePath: explicit });
  }
  try {
    return await chromium.launch({ headless: true });
  } catch (primaryErr) {
    const cached = findCachedPlaywrightChromium();
    if (cached) {
      try {
        return await chromium.launch({ headless: true, executablePath: cached });
      } catch {
        // Fall through to system channels
      }
    }
    for (const channel of ["chrome", "msedge"] as const) {
      try {
        return await chromium.launch({ headless: true, channel });
      } catch {
        // Try next channel
      }
    }
    throw primaryErr;
  }
}

export async function auditFoldables(options: AuditOptions): Promise<AuditReport> {
  const outDir = path.resolve(options.outDir ?? "./hingecheck-report");
  const shotsDir = path.join(outDir, "screenshots");
  await mkdir(shotsDir, { recursive: true });

  const presets = resolvePresets(options.presetIds);
  const waitMs = options.waitMs ?? 250;
  const timeoutMs = options.timeoutMs ?? 30_000;
  const overlayHinge = options.overlayHinge ?? true;
  const makeContactSheet = options.contactSheet ?? true;

  async function navigate(page: Page): Promise<void> {
    const response = await page.goto(options.url, { waitUntil: "load", timeout: timeoutMs });
    if (response && !response.ok()) {
      throw new Error(`Navigation failed with HTTP ${response.status()} ${response.statusText()}`);
    }
    await page.evaluate(() => {
      // The first Device Posture read subscribes to Chromium's asynchronous update.
      void (navigator as Navigator & { devicePosture?: { type: string } }).devicePosture?.type;
    });
    if (options.waitMs === undefined) await waitForInitialContent(page);
    if (waitMs > 0) await page.waitForTimeout(waitMs);
  }

  const browser = await launchChromiumBrowser(options.executablePath);
  try {
    const results: PresetAuditResult[] = [];

    const duoOnly = presets.every((p) => p.device === "iPhone Duo");
    const book = FOLDABLE_PRESETS.find((p) => p.id === (duoOnly ? "iphone-duo-inner-landscape" : "z-fold-book"))!;
    const needsBaseline = options.checkTransition && !presets.includes(book);
    const freshKeys = new Set<string>();

    for (const preset of needsBaseline ? [...presets, book] : presets) {
      const started = Date.now();
      const context = await browser.newContext({
        viewport: { width: preset.width, height: preset.height },
        deviceScaleFactor: preset.deviceScaleFactor,
        isMobile: true,
        hasTouch: true,
      });

      try {
        const page = await context.newPage();
        const emu = await applyFoldableEmulation(page, preset);
        await navigate(page);
        const domResult = await runDomAudit(page, preset);
        if (preset === book && options.checkTransition) {
          for (const issue of domResult.issues) freshKeys.add(`${issue.rule}::${issue.selector}`);
          if (needsBaseline) continue;
        }

        if (overlayHinge && preset.hinge) {
          await injectHingeOverlay(page, preset);
        }
        const screenshotPath = path.join(shotsDir, `${preset.id}.png`);
        await captureViewport(emu.cdpSession, screenshotPath);
        if (overlayHinge && preset.hinge) {
          await removeHingeOverlay(page);
        }

        results.push({
          preset,
          screenshotPath,
          signals: {
            ...domResult.signals,
            cdpPostureApplied: emu.cdpPostureApplied,
            cdpDisplayFeatureApplied: emu.cdpDisplayFeatureApplied,
          },
          issues: domResult.issues,
          durationMs: Date.now() - started,
        });
      } finally {
        await context.close();
      }
    }

    let transition: TransitionAuditResult | undefined;
    if (options.checkTransition) {
      const cover = FOLDABLE_PRESETS.find((p) => p.id === (duoOnly ? "iphone-duo-cover" : "z-fold-cover"))!;
      const context = await browser.newContext({
        viewport: { width: cover.width, height: cover.height },
        deviceScaleFactor: cover.deviceScaleFactor,
        isMobile: true,
        hasTouch: true,
      });
      try {
        const page = await context.newPage();
        const emu = await applyFoldableEmulation(page, cover);
        await navigate(page);

        // Unfold live on the same DOM without reloading
        await applyFoldableEmulation(page, book, emu.cdpSession);
        await page.waitForTimeout(Math.max(200, waitMs));

        const afterUnfold = await runDomAudit(page, book);
        const transitionOnly = afterUnfold.issues
          .filter((i) => !freshKeys.has(`${i.rule}::${i.selector}`))
          .map((i) => ({
            ...i,
            sourceRule: i.rule,
            rule: "unfold-transition-artifact" as const,
            message: `[After live unfold ${cover.width}px -> ${book.width}px] ${i.message}`,
          }));

        const transitionShot = path.join(shotsDir, "transition-unfold.png");
        if (overlayHinge && book.hinge) await injectHingeOverlay(page, book);
        await captureViewport(emu.cdpSession, transitionShot);

        transition = {
          fromPresetId: cover.id,
          toPresetId: book.id,
          issues: transitionOnly,
          screenshotPath: transitionShot,
        };
      } finally {
        await context.close();
      }
    }

    let contactSheetPath: string | undefined;
    if (makeContactSheet && results.length > 0) {
      contactSheetPath = path.join(outDir, "contact-sheet.png");
      await renderContactSheet(browser, options.url, results, contactSheetPath);
    }

    const allIssues = [
      ...results.flatMap((r) => r.issues),
      ...(transition?.issues ?? []),
    ];
    const errors = allIssues.filter((i) => i.severity === "error").length;
    const warnings = allIssues.filter((i) => i.severity === "warn").length;
    const passedPresets = results.filter((r) => r.issues.length === 0).length;

    const markdownPath = path.join(outDir, "report.md");
    const jsonPath = path.join(outDir, "report.json");

    const report: AuditReport = {
      url: options.url,
      auditedAt: new Date().toISOString(),
      outDir,
      contactSheetPath,
      markdownPath,
      jsonPath,
      results,
      transition,
      summary: {
        presetsChecked: results.length,
        errors,
        warnings,
        passedPresets,
      },
    };

    await writeFile(markdownPath, formatMarkdownReport(report), "utf8");
    await writeFile(jsonPath, JSON.stringify(report, null, 2), "utf8");

    return report;
  } finally {
    await browser.close();
  }
}
