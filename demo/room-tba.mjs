import { chromium, webkit } from "playwright";
import { mkdir } from "node:fs/promises";

const engine = process.argv[2] ?? "chromium";
if (engine !== "chromium" && engine !== "webkit") throw new Error("Use chromium or webkit.");
const out = "hingecheck-report/room-tba/" + engine;
await mkdir(out, { recursive: true });

// Safari 27.1 CSS pixels, with the browser bars expanded and collapsed.
// https://webkit.org/blog/18486/webkit-features-for-safari-27-1/
const views = [
  [382, 580, 618],
  [594, 368, 406],
  [669, 867, 902],
  [951, 585, 620],
  [385, 571, 609],
];
const browser = await ({ chromium, webkit })[engine].launch();
const planner = "https://room-tba.uplb.tools/planner";
try {
  const page = await browser.newPage({ isMobile: true, hasTouch: true, viewport: { width: 382, height: 580 } });
  await page.goto(planner);
  await page.locator(".planner-header a.planner-action").waitFor();
  await page.evaluate(() => document.fonts.ready);
  for (const [width, ...heights] of views) {
    for (const height of heights) {
      await page.setViewportSize({ width, height });
      await page.screenshot({ path: `${out}/${width}x${height}.png`, animations: "disabled" });
      const overflow = await page.locator(".planner-header").evaluate((el) => el.scrollWidth - el.clientWidth);
      console.log(`${width}x${height} header overflow = ${overflow}px`);
      if (overflow > 1) process.exitCode = 1;
    }
  }

  // Use an isolated local plan with a class ending on the last grid line.
  const plan = { v: 1, t: 1262, s: [["CMSC 100", "C-2L", "LAB"]] };
  await page.setViewportSize({ width: 669, height: 867 });
  await page.goto(new URL("/?plan=" + Buffer.from(JSON.stringify(plan)).toString("base64url"), planner).href);
  const block = page.getByRole("button", { name: "CMSC 100 Lab C-2L", exact: true });
  await block.evaluate((el) => el.scrollIntoView({ block: "center" }));
  await block.tap();
  const menu = page.locator(".planner-block__actions");
  await menu.waitFor({ state: "attached" });
  await page.screenshot({ path: out + "/class-menu.png", animations: "disabled" });
  for (const name of ["Remove", "Open room"]) {
    const hit = await menu.getByRole("button", { name, exact: true }).evaluate((el) => {
      const r = el.getBoundingClientRect();
      return el.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2));
    });
    console.log(`${name} receives a tap at its center = ${hit}`);
    if (!hit) process.exitCode = 1;
  }
} finally {
  await browser.close();
}
