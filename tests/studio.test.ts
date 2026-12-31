import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createServer } from "node:http";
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
    const open = (url: string, origin = server.origin) => fetch(server.origin + "/open", {
      method: "POST",
      headers: { origin, "content-type": "application/json" },
      body: JSON.stringify({ url }),
    });
    expect((await open("https://example.org", "https://example.org")).status).toBe(403);
    for (const url of ["file:///tmp/test", "https://user:secret@example.org", server.origin, "javascript:alert(1)"]) {
      expect((await open(url)).status).toBe(400);
    }
    expect((await fetch(server.origin + "/package.json")).status).toBe(404);
    expect((await fetch(server.origin + "/config")).status).toBe(200);
  });

  it("runs the bundled preview and applies and removes real CSS", async () => {
    const browser = await launchChromiumBrowser();
    try {
      const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
      await page.context().grantPermissions(["clipboard-read", "clipboard-write"]);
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
      if (webgl) {
        const ruler = page.locator("#angleRange");
        await ruler.press("ArrowRight");
        expect(await page.innerText("#degrees")).toBe("117°");
        const box = (await ruler.boundingBox())!;
        const x = box.x + box.width / 2;
        const y = box.y + box.height / 2;
        await page.mouse.move(x, y);
        await page.mouse.down();
        await page.mouse.move(x - box.width / 7, y);
        await page.mouse.up();
        expect(await ruler.inputValue()).toBe("125");
        await ruler.press("Home");
        expect(await page.innerText("#degrees")).toBe("45°");
      }
      await page.click('[data-mode="gap"]');
      await idle();
      expect(await page.innerText("#finding")).toContain("hides 24px");
      await page.click("#read");
      expect(await page.innerText("#readings")).toContain("454px");
      expect(await page.innerText("#segments")).toContain("issue");
      await page.click("#copyAudit");
      await page.waitForFunction(() => document.getElementById("copyStatus")?.textContent === "Copied.");
      const audit = await page.evaluate(() => navigator.clipboard.readText());
      const snapshot = JSON.parse(audit.slice(audit.indexOf("{")));
      expect(snapshot).toMatchObject({ presetId: "z-fold-book", mode: "gap", cssApplied: false });
      expect(snapshot.screen).toEqual({ width: 884, height: 1104 });
      expect(snapshot.issues.length).toBeGreaterThan(0);
      expect(snapshot).not.toHaveProperty("image");
      expect(snapshot).not.toHaveProperty("url");
      const inspect = page.locator("#values button").first();
      const selector = (await inspect.innerText()).slice("Inspect ".length);
      await inspect.click();
      await idle();
      expect(await page.inputValue("#selector")).toBe(selector);
      expect(await page.isVisible("#readings")).toBe(false);
      await page.fill("#selector", "#ticket");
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
      await page.selectOption("#device", "duo");
      await idle();
      expect(await page.locator("#duoSize option").count()).toBe(10);
      await page.selectOption("#duoSize", "iphone-duo-inner-landscape-large");
      await idle();
      expect(await page.innerText("#dimensions")).toContain("951 × 620");
      expect(await page.isDisabled('[data-mode="gap"]')).toBe(true);
      expect(await page.innerText("#flatten")).toBe("Bend");
      await page.click("#flatten");
      await page.waitForFunction(() => document.getElementById("segments")?.textContent?.includes("2 segments"));
      await page.selectOption("#duoSize", "iphone-duo-split");
      await idle();
      expect(await page.isDisabled("#angleRange")).toBe(true);
      await page.setViewportSize({ width: 320, height: 740 });
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320);
      expect(errors).toEqual([]);
      const site = createServer((req, res) => {
        res.writeHead(req.url === "/missing" ? 404 : 200, { "Content-Type": "text/html" });
        res.end(`<meta name="viewport" content="width=device-width"><main>Loading the planner…</main>
          <script>setTimeout(() => {
            document.querySelector("main").innerHTML = '<div style="width:670px">Example</div>';
          }, 600)</script>`);
      });
      await new Promise<void>(resolve => site.listen(0, "127.0.0.1", resolve));
      try {
        const address = site.address();
        if (!address || typeof address === "string") throw new Error("Missing site port");
        const url = "127.0.0.1:" + address.port;
        await page.fill("#host", url + "/test");
        await page.press("#host", "Enter");
        await idle();
        expect(await page.inputValue("#host")).toBe("http://" + url + "/test");
        expect(await page.inputValue("#selector")).toBe("body");
        expect(await page.innerText("#summary")).toBe("1 issue");
        expect(await page.innerText("#dimensions")).toMatch(/Screen 385 × 571 .*Layout 678 ×/);
        expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320);
        await page.click("#summary");
        expect(await page.innerText("#values")).toContain("293px past the 385px");
        await page.keyboard.press("Escape");
        await page.fill("#host", url + "/missing");
        await page.click("#checkUrl");
        await idle();
        expect(await page.innerText("#notice")).toContain("404");
        expect(await page.inputValue("#host")).toBe("http://" + url + "/test");
        const stale = await fetch(server.origin + "/render", {
          method: "POST", headers: { origin: server.origin, "content-type": "application/json" }, body: "{}",
        });
        expect(stale.status).toBe(409);
        await page.click("#reload");
        await idle();
        expect(await page.isVisible("#notice")).toBe(false);
      } finally {
        site.close();
      }
    } finally {
      await browser.close();
    }
  }, 60_000);
});
