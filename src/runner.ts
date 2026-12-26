import { existsSync, readdirSync } from "node:fs";
import { mkdir, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { type Browser, chromium } from "playwright";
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

async function launchChromiumBrowser(executablePath?: string): Promise<Browser> {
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

  const browser = await launchChromiumBrowser(options.executablePath);
  try {
    const results: PresetAuditResult[] = [];

    for (const preset of presets) {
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
        await page.goto(options.url, { waitUntil: "load", timeout: timeoutMs });
        if (waitMs > 0) {
          await page.waitForTimeout(waitMs);
        }

        const domResult = await runDomAudit(page, preset);

        if (overlayHinge && preset.hinge) {
          await injectHingeOverlay(page, preset);
        }
        const screenshotPath = path.join(shotsDir, `${preset.id}.png`);
        await page.screenshot({ path: screenshotPath, fullPage: false });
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
      const cover = FOLDABLE_PRESETS.find((p) => p.id === "z-fold-cover")!;
      const book = FOLDABLE_PRESETS.find((p) => p.id === "z-fold-book")!;
      const context = await browser.newContext({
        viewport: { width: cover.width, height: cover.height },
        deviceScaleFactor: cover.deviceScaleFactor,
        isMobile: true,
        hasTouch: true,
      });
      try {
        const page = await context.newPage();
        const emu = await applyFoldableEmulation(page, cover);
        await page.goto(options.url, { waitUntil: "load", timeout: timeoutMs });
        if (waitMs > 0) await page.waitForTimeout(waitMs);

        // Unfold live on the same DOM without reloading
        await applyFoldableEmulation(page, book, emu.cdpSession);
        await page.waitForTimeout(Math.max(200, waitMs));

        const afterUnfold = await runDomAudit(page, book);
        const freshBook = results.find((r) => r.preset.id === "z-fold-book");
        const freshKeys = new Set(
          (freshBook?.issues ?? []).map((i) => `${i.rule}::${i.selector}`),
        );
        const transitionOnly = afterUnfold.issues
          .filter((i) => !freshKeys.has(`${i.rule}::${i.selector}`))
          .map((i) => ({
            ...i,
            rule: "unfold-transition-artifact" as const,
            message: `[After live unfold ${cover.width}px -> ${book.width}px] ${i.message}`,
          }));

        const transitionShot = path.join(shotsDir, "transition-unfold.png");
        if (overlayHinge && book.hinge) await injectHingeOverlay(page, book);
        await page.screenshot({ path: transitionShot, fullPage: false });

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
