#!/usr/bin/env node
import { realpathSync } from "node:fs";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { FOLDABLE_PRESETS } from "./presets.js";
import { formatTerminalSummary } from "./report.js";
import { auditFoldables } from "./runner.js";

const VERSION: string = createRequire(import.meta.url)("../package.json").version;

function printHelp(): void {
  const presetList = FOLDABLE_PRESETS.map(
    (p) => `  ${p.id.padEnd(18, " ")} ${`${p.width}x${p.height}`.padEnd(10, " ")} ${p.device}`,
  ).join("\n");

  console.log(`hingecheck v${VERSION}
Audit web UIs across foldable devices, postures, and hinge seams.

Usage:
  hingecheck <url> [options]
  hingecheck --studio [url]
  hingecheck --demo <before|fixed> [options]

Options:
  --demo <before|fixed>  Audit the bundled ticket offline
  --studio               Open the local 3D simulator server with a demo or a trusted URL
  --out <dir>            Output directory (default: ./hingecheck-report)
  --presets <ids>        Comma-separated preset IDs (default: six, iphone-duo: ten sizes)
  --check-transition     Unfold live using the Duo for Duo-only runs or the Z Fold otherwise
  --no-contact-sheet     Skip rendering contact-sheet.png
  --no-hinge-overlay     Omit visual dashed hinge seam overlay on screenshots
  --wait <ms>            Extra settle wait after page load in ms (default: 250)
  --timeout <ms>         Navigation timeout in ms (default: 30000)
  --fail-on <level>      Failure threshold: error (default), warn, or none
  --json                 Print JSON report to stdout
  --list-presets         List built-in foldable presets and exit
  -h, --help             Show this help
  -v, --version          Show version

Presets:
${presetList}
`);
}

interface ParsedCliArgs {
  studio: boolean;
  url?: string;
  outDir?: string;
  presetIds?: string[];
  checkTransition: boolean;
  contactSheet: boolean;
  overlayHinge: boolean;
  waitMs?: number;
  timeoutMs?: number;
  failOn: "error" | "warn" | "none";
  json: boolean;
  help: boolean;
  version: boolean;
  listPresets: boolean;
}

export function parseCliArgs(argv: string[]): ParsedCliArgs {
  const parsed: ParsedCliArgs = {
    studio: false,
    checkTransition: false,
    contactSheet: true,
    overlayHinge: true,
    failOn: "error",
    json: false,
    help: false,
    version: false,
    listPresets: false,
  };

  function value(i: number): string {
    const val = argv[i + 1];
    if (!val?.trim() || val.startsWith("-")) {
      throw new Error(`Expected a value for ${argv[i]}.`);
    }
    return val;
  }

  let demo: string | undefined;
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i]!;
    if (arg === "-h" || arg === "--help") {
      parsed.help = true;
    } else if (arg === "-v" || arg === "--version") {
      parsed.version = true;
    } else if (arg === "--list-presets") {
      parsed.listPresets = true;
    } else if (arg === "--demo") {
      if (demo) throw new Error("Use --demo only once.");
      demo = value(i++);
      if (demo !== "before" && demo !== "fixed") throw new Error("Use --demo before or --demo fixed.");
    } else if (arg === "--studio") {
      parsed.studio = true;
    } else if (arg === "--check-transition") {
      parsed.checkTransition = true;
    } else if (arg === "--no-contact-sheet") {
      parsed.contactSheet = false;
    } else if (arg === "--no-hinge-overlay") {
      parsed.overlayHinge = false;
    } else if (arg === "--json") {
      parsed.json = true;
    } else if (arg === "--out") {
      parsed.outDir = value(i++);
    } else if (arg === "--presets") {
      const val = value(i++);
      parsed.presetIds = val.split(",").map((s) => s.trim()).filter(Boolean);
      if (!parsed.presetIds.length) throw new Error("Expected preset IDs for --presets.");
    } else if (arg === "--wait" || arg === "--timeout") {
      const ms = Number(value(i++));
      if (!Number.isInteger(ms) || ms < 0 || ms > 2_147_483_647) {
        throw new Error(`Invalid ${arg} value. Expected milliseconds from 0 to 2147483647.`);
      }
      if (arg === "--wait") parsed.waitMs = ms;
      else parsed.timeoutMs = ms;
    } else if (arg === "--fail-on") {
      const val = argv[++i];
      if (val !== "error" && val !== "warn" && val !== "none") {
        throw new Error(`Invalid --fail-on value "${val}". Expected error, warn, or none.`);
      }
      parsed.failOn = val;
    } else if (arg.startsWith("-")) {
      throw new Error(`Unknown flag "${arg}". Run hingecheck --help for usage.`);
    } else if (!parsed.url) {
      parsed.url = arg;
    } else {
      throw new Error(`Unexpected positional argument "${arg}".`);
    }
  }

  if (demo) {
    if (parsed.url || parsed.studio) throw new Error("Use --demo without a URL or --studio.");
    parsed.url = new URL(`../demo/ticket.html?${demo}`, import.meta.url).href;
  }
  return parsed;
}

async function main(): Promise<void> {
  const args = parseCliArgs(process.argv.slice(2));
  if (args.help) {
    printHelp();
    return;
  }
  if (args.version) {
    console.log(VERSION);
    return;
  }
  if (args.listPresets) {
    for (const p of FOLDABLE_PRESETS) {
      console.log(`${p.id}\t${p.width}x${p.height}\t${p.posture}\t${p.device}`);
    }
    return;
  }
  if (args.studio) {
    const { startStudio } = await import("./studio.js");
    const target = args.url && !args.url.includes("://") ? `http://${args.url}` : args.url;
    const studio = await startStudio(target);
    console.log(`Hingecheck Studio is listening at ${studio.origin}. Press Ctrl+C to stop.`);
    const stop = () => void studio.close();
    process.once("SIGINT", stop);
    process.once("SIGTERM", stop);
    return;
  }
  if (!args.url) {
    printHelp();
    process.exitCode = 1;
    return;
  }

  const normalizedUrl =
    /^https?:\/\/|^file:\/\/|^data:/i.test(args.url) ? args.url : `http://${args.url}`;

  const report = await auditFoldables({
    url: normalizedUrl,
    outDir: args.outDir,
    presetIds: args.presetIds,
    checkTransition: args.checkTransition,
    contactSheet: args.contactSheet,
    overlayHinge: args.overlayHinge,
    waitMs: args.waitMs,
    timeoutMs: args.timeoutMs,
  });

  if (args.json) {
    console.log(JSON.stringify(report, null, 2));
  } else {
    console.log(formatTerminalSummary(report));
  }

  if (args.failOn === "error" && report.summary.errors > 0) {
    process.exitCode = 1;
  } else if (
    args.failOn === "warn" &&
    (report.summary.errors > 0 || report.summary.warnings > 0)
  ) {
    process.exitCode = 1;
  }
}

if (process.argv[1] && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((err: unknown) => {
    const message = err instanceof Error ? err.message : String(err);
    console.error(`hingecheck error: ${message}`);
    process.exit(1);
  });
}
