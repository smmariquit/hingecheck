import { errors, type Page } from "playwright";
import { runDomAudit } from "./dom-audit.js";
import { applyFoldableEmulation, type EmulationStatus } from "./emulate.js";
import { FOLDABLE_PRESETS } from "./presets.js";
import { launchChromiumBrowser } from "./runner.js";
import type { ElementRect, FoldablePreset, LayoutIssue, PostureRuntimeSignals } from "./types.js";

type Point = { x: number; y: number };

export interface StudioInput {
  presetId: string;
  mode: "flat" | "crease" | "gap" | "flat-gap";
  css: string;
  selector: string;
  reload?: boolean;
  tap?: Point;
  pick?: Point;
  scroll?: number;
}

export interface StudioResult {
  image: string;
  width: number;
  height: number;
  signals: PostureRuntimeSignals;
  segments: ElementRect[];
  issues: LayoutIssue[];
  media: Record<string, boolean>;
  env: Record<string, string>;
  element: { selector: string; rect: ElementRect; display: string; position: string } | null;
}

export interface StudioBrowser {
  render(input: StudioInput): Promise<StudioResult>;
  close(): Promise<void>;
}

// Studio can bend a flat Duo viewport without changing the CLI's Safari size checks.
export const STUDIO_PRESETS = FOLDABLE_PRESETS.map((preset): FoldablePreset => {
  if (!preset.id.startsWith("iphone-duo-inner-")) return preset;
  const landscape = preset.width > preset.height;
  return {
    ...preset,
    posture: "folded",
    hinge: {
      orientation: landscape ? "vertical" : "horizontal",
      offset: Math.floor((landscape ? preset.width : preset.height) / 2),
      maskLength: 0,
    },
  };
});

function resolveInput(input: StudioInput): FoldablePreset {
  const preset = STUDIO_PRESETS.find((p) => p.id === input?.presetId);
  if (!preset) throw new Error("Unknown foldable preset.");
  if (!["flat", "crease", "gap", "flat-gap"].includes(input.mode)) throw new Error("Unknown fold mode.");
  if (typeof input.css !== "string" || typeof input.selector !== "string") {
    throw new Error("CSS and selector must be strings.");
  }
  if (input.reload !== undefined && typeof input.reload !== "boolean")
    throw new Error("Invalid reload flag.");
  if (input.scroll !== undefined && !Number.isFinite(input.scroll)) throw new Error("Invalid scroll delta.");
  if (input.tap && input.pick) throw new Error("Choose either a tap or a pick.");
  for (const point of [input.tap, input.pick]) {
    if (point === undefined) continue;
    if (
      !Number.isFinite(point?.x) ||
      !Number.isFinite(point?.y) ||
      point.x < 0 ||
      point.x >= preset.width ||
      point.y < 0 ||
      point.y >= preset.height
    ) {
      throw new Error("Point must be inside the viewport.");
    }
  }

  if (!preset.hinge || input.mode === "flat") return { ...preset, hinge: undefined, posture: "continuous" };
  if (!preset.hinge.maskLength && input.mode !== "crease") throw new Error("Use a flexible crease on iPhone Duo.");
  if (input.mode === "gap") return preset;
  if (input.mode === "flat-gap") return { ...preset, posture: "continuous" };
  const orientation = preset.hinge.orientation;
  const offset = Math.floor((orientation === "vertical" ? preset.width : preset.height) / 2);
  return { ...preset, hinge: { orientation, offset, maskLength: 0 } };
}

async function inspect(page: Page, selector: string, pick?: Point) {
  return page.evaluate(
    ({ selector, pick }) => {
      function rect({ x, y, width, height }: DOMRectReadOnly) {
        return { x, y, width, height };
      }
      const viewport = (window as Window & { viewport?: { segments?: DOMRectReadOnly[] } }).viewport;
      const segments = (viewport?.segments ?? []).map(rect);
      const el = pick
        ? document.elementFromPoint(pick.x, pick.y)
        : selector.trim()
          ? document.querySelector(selector)
          : null;
      if (!el) return { segments, element: null };
      if (pick) {
        const path = [];
        for (let node: Element | null = el; node; node = node.parentElement) {
          if (node.id) {
            path.unshift("#" + CSS.escape(node.id));
            break;
          }
          let index = 1;
          for (let sibling = node.previousElementSibling; sibling; sibling = sibling.previousElementSibling) {
            if (sibling.localName === node.localName) index++;
          }
          path.unshift(`${CSS.escape(node.localName)}:nth-of-type(${index})`);
        }
        selector = path.join(" > ");
      }
      const { display, position } = getComputedStyle(el);
      return { segments, element: { selector, rect: rect(el.getBoundingClientRect()), display, position } };
    },
    { selector, pick },
  );
}

async function cssReadings(page: Page) {
  return page.evaluate(() => {
    const media: Record<string, boolean> = {};
    for (const query of [
      "(device-posture: folded)",
      "(horizontal-viewport-segments: 2)",
      "(vertical-viewport-segments: 2)",
    ]) {
      media[query] = window.matchMedia(query).matches;
    }

    // Resolve env() through the cascade. A sentinel distinguishes absent values from a zero gap.
    const probe = document.createElement("div");
    const env: Record<string, string> = {};
    probe.style.cssText =
      "all:initial!important;position:fixed!important;visibility:hidden!important;pointer-events:none!important";
    const variables = ["width 0 0", "height 0 0", "right 0 0", "left 1 0", "bottom 0 0", "top 0 1"];
    for (const key of variables) {
      probe.style.setProperty(
        "--hc-" + key.replaceAll(" ", "-"),
        "env(viewport-segment-" + key + ", unavailable)",
      );
    }
    document.documentElement.appendChild(probe);
    try {
      const style = getComputedStyle(probe);
      for (const key of variables) {
        env["env(viewport-segment-" + key + ")"] = style
          .getPropertyValue("--hc-" + key.replaceAll(" ", "-"))
          .trim();
      }
    } finally {
      probe.remove();
    }
    return { media, env };
  });
}

export async function createStudioBrowser(url: string): Promise<StudioBrowser> {
  const browser = await launchChromiumBrowser();
  let page: Page;
  try {
    page = await browser.newPage({ isMobile: true, hasTouch: true });
  } catch (error) {
    await browser.close();
    throw error;
  }
  let loaded = false;
  let emulation: EmulationStatus | undefined;
  let active = "";

  async function render(input: StudioInput): Promise<StudioResult> {
    const preset = resolveInput(input);
    const { width, height } = preset;
    const key = preset.id + "/" + input.mode;
    if (!emulation || key !== active) {
      emulation = await applyFoldableEmulation(page, preset, emulation?.cdpSession);
      active = key;
    }
    if (!loaded || input.reload) {
      loaded = false;
      const response = await page.goto(url, { waitUntil: "load" });
      if (response && !response.ok()) throw new Error(`Navigation failed with HTTP ${response.status()}`);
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
      loaded = true;
    }

    await page.evaluate(
      ({ css, scroll }) => {
        let style = document.querySelector<HTMLStyleElement>("style[data-hingecheck]");
        if (!style && css) {
          style = document.createElement("style");
          style.dataset.hingecheck = "";
          document.head.appendChild(style);
        }
        if (style && style.textContent !== css) style.textContent = css;
        if (scroll) window.scrollBy({ top: scroll, behavior: "instant" });
      },
      { css: input.css, scroll: input.scroll },
    );
    if (input.tap) await page.touchscreen.tap(input.tap.x, input.tap.y);

    if (emulation.cdpPostureApplied) {
      await page.waitForFunction(
        (expected) => {
          const posture = (navigator as Navigator & { devicePosture?: { type: string } }).devicePosture;
          return !posture || posture.type === expected;
        },
        preset.posture,
        { timeout: 2000 },
      );
    }
    await page.evaluate(async () => {
      await document.fonts.ready;
      await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    });

    const { media, env } = await cssReadings(page);
    const { segments, element } = await inspect(page, input.selector, input.pick);
    const { signals, issues } = await runDomAudit(page, preset);
    const { cdpSession, cdpDisplayFeatureApplied, cdpPostureApplied } = emulation;
    const { data } = await cdpSession.send("Page.captureScreenshot", { format: "jpeg", quality: 85 });
    return {
      image: "data:image/jpeg;base64," + data,
      width,
      height,
      segments,
      element,
      issues,
      media,
      env,
      signals: { ...signals, cdpDisplayFeatureApplied, cdpPostureApplied },
    };
  }

  let pending = Promise.resolve();
  return {
    render(input) {
      const result = pending.then(() => render(input));
      pending = result.then(
        () => undefined,
        () => undefined,
      );
      return result;
    },
    close: () => browser.close(),
  };
}
