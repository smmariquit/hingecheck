import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { parseCliArgs } from "../src/cli.js";
import { launchChromiumBrowser } from "../src/runner.js";
import { startStudio } from "../src/studio.js";

describe("Studio server", () => {
  let server: Awaited<ReturnType<typeof startStudio>>;

  beforeAll(async () => {
    server = await startStudio(undefined, 0);
  });

  afterAll(async () => {
    await server?.close();
  });

  it("accepts a demo or a single CLI target and only renders same-origin requests", async () => {
    expect(parseCliArgs(["--studio"])).toMatchObject({ studio: true });
    expect(parseCliArgs(["--studio", "localhost:3000"])).toMatchObject({
      studio: true,
      url: "localhost:3000",
    });
    await expect(startStudio("file:///tmp/example.html", 0)).rejects.toThrow(/HTTP/);
    const endpoint = server.origin + "/render";
    const foreign = await fetch(endpoint, {
      method: "POST",
      headers: { origin: "https://example.com", "content-type": "application/json" },
      body: "{}",
    });
    expect(foreign.status).toBe(403);
    expect((await fetch(server.origin + "/package.json")).status).toBe(404);
    expect((await fetch(server.origin + "/config")).status).toBe(200);
  });

  it("runs the bundled preview and applies and removes real CSS", async () => {
    const browser = await launchChromiumBrowser();
    try {
      const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
      const errors: string[] = [];
      page.on("pageerror", (error) => errors.push(error.message));
      page.on("console", (msg) => {
        if (msg.type() === "error") errors.push(msg.text());
      });
      const idle = () =>
        page.waitForFunction(
          () => !document.querySelector(".busy") && document.getElementById("loading")?.hidden,
        );
      await page.goto(server.origin);
      await idle();
      expect(await page.innerText("#finding")).toContain("442px");
      const webgl = await page.evaluate(() => !!document.createElement("canvas").getContext("webgl2"));
      expect(await page.isVisible(webgl ? "#screen" : "#still")).toBe(true);
      await page.click('[data-mode="gap"]');
      await idle();
      expect(await page.innerText("#finding")).toContain("hides 24px");
      await page.click("#read");
      expect(await page.innerText("#readings")).toContain("454px");
      await page.keyboard.press("Escape");
      await page.click("#apply");
      await idle();
      expect(await page.innerText("#finding")).toContain("left pane");
      await page.click('[data-posture="tabletop"]');
      await idle();
      expect(await page.innerText("#finding")).toContain("top pane");
      await page.click("#apply");
      await idle();
      expect(await page.innerText("#finding")).toContain("hides 24px");
      await page.setViewportSize({ width: 390, height: 844 });
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390);
      expect(errors).toEqual([]);
    } finally {
      await browser.close();
    }
  }, 60_000);
});
