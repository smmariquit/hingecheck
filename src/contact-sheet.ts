import { readFile } from "node:fs/promises";
import type { Browser } from "playwright";
import type { PresetAuditResult } from "./types.js";

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

export async function renderContactSheet(
  browser: Browser,
  url: string,
  results: PresetAuditResult[],
  outputPath: string,
): Promise<void> {
  const cardsHtml: string[] = [];

  for (const res of results) {
    const imgBytes = await readFile(res.screenshotPath);
    const dataUri = `data:image/png;base64,${imgBytes.toString("base64")}`;
    const errors = res.issues.filter((i) => i.severity === "error").length;
    const warns = res.issues.filter((i) => i.severity === "warn").length;

    let badgeClass = "badge-pass";
    let badgeText = "PASS";
    if (errors > 0) {
      badgeClass = "badge-err";
      badgeText = `${errors} ERROR${errors > 1 ? "S" : ""}${warns > 0 ? `, ${warns} WARN` : ""}`;
    } else if (warns > 0) {
      badgeClass = "badge-warn";
      badgeText = `${warns} WARN${warns > 1 ? "S" : ""}`;
    }

    const hingeMeta = res.preset.hinge
      ? `${res.preset.hinge.orientation} hinge @ ${res.preset.hinge.offset}px (${res.preset.hinge.maskLength}px)`
      : "continuous screen";

    const issueItems = res.issues
      .slice(0, 3)
      .map(
        (iss) =>
          `<li class="iss-${iss.severity}"><code>${escapeHtml(iss.rule)}</code> on <code>${escapeHtml(
            iss.selector,
          )}</code>: ${escapeHtml(iss.message)}</li>`,
      )
      .join("");

    cardsHtml.push(`
      <article class="card">
        <header class="card-head">
          <div>
            <h2>${escapeHtml(res.preset.name)}</h2>
            <p class="meta">${res.preset.width}&times;${res.preset.height} CSS px &bull; ${escapeHtml(
              res.preset.posture,
            )} &bull; ${escapeHtml(hingeMeta)}</p>
          </div>
          <span class="badge ${badgeClass}">${badgeText}</span>
        </header>
        <div class="frame-wrap">
          <img src="${dataUri}" alt="${escapeHtml(res.preset.name)}" />
        </div>
        ${
          issueItems
            ? `<ul class="issues">${issueItems}</ul>`
            : `<p class="clean">No layout or hinge issues detected.</p>`
        }
      </article>
    `);
  }

  const html = `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <style>
    * { box-sizing: border-box; margin: 0; padding: 0; }
    body {
      background: #0b1120;
      color: #f1f5f9;
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
      padding: 32px;
      width: 1440px;
    }
    .top {
      display: flex;
      justify-content: space-between;
      align-items: baseline;
      margin-bottom: 24px;
      padding-bottom: 16px;
      border-bottom: 1px solid #1e293b;
    }
    .top h1 { font-size: 22px; font-weight: 700; letter-spacing: -0.01em; }
    .top .url { color: #94a3b8; font-size: 14px; font-family: ui-monospace, monospace; }
    .grid {
      display: grid;
      grid-template-columns: repeat(3, minmax(0, 1fr));
      gap: 20px;
      align-items: start;
    }
    .card {
      background: #111827;
      border: 1px solid #1f2937;
      border-radius: 12px;
      padding: 16px;
      display: flex;
      flex-direction: column;
      gap: 12px;
    }
    .card-head {
      display: flex;
      justify-content: space-between;
      align-items: flex-start;
      gap: 8px;
    }
    .card-head h2 { font-size: 15px; font-weight: 600; color: #f8fafc; }
    .meta { font-size: 12px; color: #94a3b8; margin-top: 3px; }
    .badge {
      font-size: 11px;
      font-weight: 700;
      padding: 4px 8px;
      border-radius: 6px;
      white-space: nowrap;
    }
    .badge-pass { background: rgba(16, 185, 129, 0.16); color: #34d399; border: 1px solid rgba(52, 211, 153, 0.3); }
    .badge-warn { background: rgba(245, 158, 11, 0.16); color: #fbbf24; border: 1px solid rgba(251, 191, 36, 0.3); }
    .badge-err  { background: rgba(239, 68, 68, 0.18); color: #f87171; border: 1px solid rgba(248, 113, 113, 0.35); }
    .frame-wrap {
      background: #030712;
      border: 1px solid #1e293b;
      border-radius: 8px;
      padding: 10px;
      display: flex;
      justify-content: center;
      align-items: center;
      min-height: 260px;
      max-height: 420px;
      overflow: hidden;
    }
    .frame-wrap img {
      max-width: 100%;
      max-height: 396px;
      width: auto;
      height: auto;
      object-fit: contain;
      border-radius: 4px;
      box-shadow: 0 4px 16px rgba(0,0,0,0.45);
    }
    .issues {
      list-style: none;
      display: flex;
      flex-direction: column;
      gap: 6px;
      font-size: 12px;
      line-height: 1.4;
    }
    .issues li {
      padding: 6px 8px;
      border-radius: 6px;
      background: #0f172a;
      color: #cbd5e1;
      word-break: break-word;
    }
    .issues li.iss-error { border-left: 3px solid #ef4444; }
    .issues li.iss-warn  { border-left: 3px solid #f59e0b; }
    .issues code {
      font-family: ui-monospace, monospace;
      color: #e2e8f0;
      background: rgba(255,255,255,0.07);
      padding: 1px 4px;
      border-radius: 3px;
    }
    .clean { font-size: 12px; color: #64748b; }
  </style>
</head>
<body>
  <div class="top">
    <h1>hingecheck foldable posture audit</h1>
    <span class="url">${escapeHtml(url)}</span>
  </div>
  <div class="grid">
    ${cardsHtml.join("\n")}
  </div>
</body>
</html>`;

  const context = await browser.newContext({
    viewport: { width: 1440, height: 900 },
    deviceScaleFactor: 1.5,
  });
  try {
    const page = await context.newPage();
    await page.setContent(html, { waitUntil: "load" });
    await page.screenshot({ path: outputPath, fullPage: true });
  } finally {
    await context.close();
  }
}
