import { mkdtemp, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createStudioBrowser, type StudioBrowser, type StudioInput } from "../src/studio-browser.js";

const input: StudioInput = { presetId: "z-fold-book", mode: "gap", css: "", selector: "#pane" };

describe("Studio browser", () => {
  let dir: string;
  let browser: StudioBrowser;

  beforeAll(async () => {
    dir = await mkdtemp(path.join(os.tmpdir(), "hingecheck-studio-"));
    const file = path.join(dir, "index.html");
    await writeFile(
      file,
      `<!doctype html>
      <meta name="viewport" content="width=device-width,initial-scale=1">
      <style>
        body { margin:0; height:2000px }
        #pane { width:100%; height:100vh }
        @media (horizontal-viewport-segments: 2) { #pane { width:env(viewport-segment-width 0 0) } }
        @media (vertical-viewport-segments: 2) { #pane { height:env(viewport-segment-height 0 0) } }
        [role=dialog] { position:fixed; left:50%; top:50%; transform:translate(-50%,-50%); width:200px; height:140px }
        button { position:absolute; top:0; left:0; width:88px; height:42px }
      </style>
      <main id="pane"></main>
      <div role="dialog" id="dialog"></div>
      <button id="action" onclick="this.id='tapped'">Tap</button>`,
    );
    browser = await createStudioBrowser(pathToFileURL(file).href);
  }, 15_000);

  afterAll(async () => {
    await browser?.close();
    if (dir) await rm(dir, { recursive: true, force: true });
  });

  it("measures native segments, CSS env values and posture through mode changes", async () => {
    const gap = await browser.render(input);
    expect(gap.image).toMatch(/^data:image\/jpeg;base64,\/9j/);
    expect(gap.signals).toMatchObject({ devicePosture: "folded", segmentCount: 2 });
    expect(gap.segments).toEqual([
      { x: 0, y: 0, width: 430, height: 1104 },
      { x: 454, y: 0, width: 430, height: 1104 },
    ]);
    expect(gap.element?.rect.width).toBe(430);
    expect(gap.media["(horizontal-viewport-segments: 2)"]).toBe(true);
    expect(gap.env["env(viewport-segment-width 0 0)"]).toBe("430px");
    expect(gap.env["env(viewport-segment-left 1 0)"]).toBe("454px");
    expect(gap.issues).toContainEqual(
      expect.objectContaining({ rule: "hinge-split-modal", severity: "error" }),
    );

    const flatGap = await browser.render({ ...input, mode: "flat-gap" });
    expect(flatGap.signals).toMatchObject({ devicePosture: "continuous", segmentCount: 2 });
    expect(flatGap.segments).toEqual(gap.segments);
    expect(flatGap.media["(horizontal-viewport-segments: 2)"]).toBe(true);
    expect(flatGap.media["(device-posture: folded)"]).toBe(false);
    expect(flatGap.element?.rect.width).toBe(430);

    const crease = await browser.render({ ...input, mode: "crease" });
    expect(crease.segments[1]).toMatchObject({ x: 442, width: 442 });
    expect(crease.element?.rect.width).toBe(442);
    expect(crease.issues).toContainEqual(
      expect.objectContaining({ rule: "hinge-split-modal", severity: "warn" }),
    );

    const horizontal = await browser.render({ ...input, presetId: "z-flip-flex", mode: "crease" });
    expect(horizontal.element?.rect.height).toBe(420);
    expect(horizontal.segments[1]).toMatchObject({ y: 420, height: 420 });

    const flat = await browser.render({ ...input, mode: "flat" });
    expect(flat.signals).toMatchObject({ devicePosture: "continuous", segmentCount: 1 });
    expect(flat.element?.rect.width).toBe(884);
    expect(flat.issues).toEqual([]);
    const cover = await browser.render({ ...input, presetId: "z-fold-cover" });
    expect(cover.signals).toMatchObject({ devicePosture: "continuous", cdpDisplayFeatureApplied: false });
    expect(cover.segments).toEqual([{ x: 0, y: 0, width: 344, height: 882 }]);
  }, 20_000);

  it("picks without tapping, replaces CSS, and preserves page state until reload", async () => {
    const point = { x: 30, y: 20 };
    const picked = await browser.render({ ...input, pick: point, reload: true });
    expect(picked.element?.selector).toBe("#action");
    const [clicked, unfolded] = await Promise.all([
      browser.render({ ...input, tap: point, selector: "#tapped", css: "#tapped { width: 150px }" }),
      browser.render({ ...input, mode: "flat", selector: "#tapped", css: "#tapped { height: 80px }" }),
    ]);
    expect(clicked.element?.rect.width).toBe(150);
    expect(unfolded.element?.rect).toMatchObject({ width: 88, height: 80 });
    const scrolled = await browser.render({ ...input, selector: "#tapped", scroll: 100 });
    expect(scrolled.element?.rect).toMatchObject({ y: -100, height: 42 });
    const reset = await browser.render({ ...input, reload: true, selector: "#tapped" });
    expect(reset.element).toBeNull();
  }, 20_000);

  it("simulates a Duo crease without dropping the odd pixel or inserting a gap", async () => {
    const landscape = { ...input, presetId: "iphone-duo-inner-landscape", mode: "crease" } as const;
    const book = await browser.render(landscape);
    expect(book.segments.map(s => s.width)).toEqual([475, 476]);
    const laptop = await browser.render({ ...landscape, presetId: "iphone-duo-inner-portrait" });
    expect(laptop.segments.map(s => s.height)).toEqual([433, 434]);
    await expect(browser.render({ ...landscape, mode: "gap" })).rejects.toThrow(/crease/);
  }, 30_000);

  it("recovers from bad inputs", async () => {
    await expect(browser.render({ ...input, tap: { x: -1, y: 0 } })).rejects.toThrow(/viewport/);
    await expect(browser.render({ ...input, selector: "[" })).rejects.toThrow();
    const docked = await browser.render({ ...input, mode: "crease", css: "#dialog { left:342px }" });
    expect(docked.issues).toEqual([]);
  }, 15_000);
});
