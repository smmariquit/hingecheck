import { readFile } from "node:fs/promises";
import { createServer, type IncomingMessage } from "node:http";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { STUDIO_PRESETS, createStudioBrowser, type StudioBrowser, type StudioInput } from "./studio-browser.js";

const root = fileURLToPath(new URL("../studio/", import.meta.url));
const three = dirname(createRequire(import.meta.url).resolve("three"));
const files = new Map([
  ["/", [join(root, "index.html"), "text/html"]],
  ["/studio.css", [join(root, "studio.css"), "text/css"]],
  ["/app.js", [join(root, "app.js"), "text/javascript"]],
  ["/phone.js", [join(root, "phone.js"), "text/javascript"]],
  ["/three.module.js", [join(three, "three.module.js"), "text/javascript"]],
  ["/three.core.js", [join(three, "three.core.js"), "text/javascript"]],
]);

function websiteUrl(value: unknown, origin: string) {
  const raw = typeof value === "string" ? value.trim() : "";
  if (!raw || /[\s\\]/.test(raw)) throw new Error("Enter a website URL.");
  const local = /^(localhost|127\.0\.0\.1|\[::1\])(:|\/|$)/i.test(raw);
  const url = new URL(raw.includes("://") ? raw : (local ? "http://" : "https://") + raw);
  if (!["http:", "https:"].includes(url.protocol) || url.username || url.password ||
      url.origin === origin || (!local && !raw.includes("://") && !url.hostname.includes(".")))
    throw new Error("Use an HTTP or HTTPS website without embedded credentials.");
  return url;
}

async function readInput(req: IncomingMessage): Promise<StudioInput & { url?: string; revision?: number }> {
  let body = "";
  req.setEncoding("utf8");
  for await (const chunk of req) {
    body += chunk;
    if (body.length > 64_000) throw new Error("The preview request is too large.");
  }
  return JSON.parse(body);
}

export async function startStudio(target?: string, port = 4179) {
  if (target && !/^https?:\/\//i.test(target)) throw new Error("Use an HTTP or HTTPS URL for the preview.");
  const address = "127.0.0.1";
  let origin = "";
  let session: Promise<StudioBrowser> | undefined;
  let queued = 0;
  let opening = false;
  let revision = 0;
  const server = createServer(async (req, res) => {
    res.setHeader("Cache-Control", "no-store");
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("Cross-Origin-Resource-Policy", "same-origin");
    res.setHeader(
      "Content-Security-Policy",
      "default-src 'self'; img-src 'self' data: blob:; style-src 'self' 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'",
    );
    if ("http://" + req.headers.host !== origin || (req.headers.origin && req.headers.origin !== origin)) {
      res.writeHead(403).end();
      return;
    }
    try {
      const route = new URL(req.url!, origin).pathname;
      if (req.method === "POST" && (route === "/render" || route === "/open")) {
        if (req.headers.origin !== origin || req.headers["content-type"] !== "application/json") {
          res.writeHead(403).end();
          return;
        }
        const input = await readInput(req);
        if ((input.revision ?? 0) !== revision) {
          res.writeHead(409).end("Another tab changed the site. Refresh Studio to continue.");
          return;
        }
        if (opening || (route === "/open" && queued) || queued >= 4) {
          res.writeHead(429).end("Another preview is rendering. Try again.");
          return;
        }
        queued++;
        try {
          if (route === "/open") {
            const url = websiteUrl(input.url, origin);
            opening = true;
            const next = await createStudioBrowser(url.href);
            const result = await next.render({
              presetId: input.presetId, mode: input.mode, selector: "body", css: "",
            }).catch(async error => {
              await next.close();
              throw error;
            });
            const previous = session;
            session = Promise.resolve(next);
            target = url.href;
            revision++;
            await (await previous)?.close();
            res.writeHead(200, { "Content-Type": "application/json" }).end(
              JSON.stringify({ ...result, url: target, revision }),
            );
            return;
          }
          session ??= createStudioBrowser(
            target ?? new URL("../studio/ride.html", import.meta.url).href,
          ).catch((error) => {
            session = undefined;
            throw error;
          });
          const result = await (await session).render(input);
          res.writeHead(200, { "Content-Type": "application/json" }).end(JSON.stringify(result));
        } finally {
          if (route === "/open") opening = false;
          queued--;
        }
        return;
      }
      if (req.method === "GET" && route === "/config") {
        res.writeHead(200, { "Content-Type": "application/json" }).end(
          JSON.stringify({
            revision,
            url: target,
            host: target ? new URL(target).host : null,
            presets: STUDIO_PRESETS,
          }),
        );
        return;
      }
      const file = files.get(route);
      if (req.method !== "GET" || !file) {
        res.writeHead(404).end();
        return;
      }
      const bytes = await readFile(file[0]);
      res.writeHead(200, { "Content-Type": file[1] + "; charset=utf-8" }).end(bytes);
    } catch (error) {
      res
        .writeHead(400, { "Content-Type": "text/plain" })
        .end(error instanceof Error ? error.message : "Preview failed.");
    }
  });
  const listen = (number: number) =>
    new Promise<void>((resolve, reject) => {
      server.once("error", reject);
      server.listen(number, address, () => {
        server.off("error", reject);
        resolve();
      });
    });
  try {
    await listen(port);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "EADDRINUSE") throw error;
    await listen(0);
  }
  const bound = server.address();
  if (!bound || typeof bound === "string") throw new Error("Could not start the simulator.");
  origin = "http://" + address + ":" + bound.port;
  return {
    origin,
    async close() {
      server.close();
      await (await session)?.close();
    },
  };
}
