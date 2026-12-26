#!/usr/bin/env node
import { FOLDABLE_PRESETS } from "./presets.js";
import { formatTerminalSummary } from "./report.js";
import { auditFoldables } from "./runner.js";

const VERSION = "0.1.0";

function printHelp(): void {
  const presetList = FOLDABLE_PRESETS.map(
    (p) => `  ${p.id.padEnd(18, " ")} ${`${p.width}x${p.height}`.padEnd(10, " ")} ${p.device}`,
  ).join("\n");

  console.log(`hingecheck v${VERSION}
Audit web UIs across foldable devices, postures, and hinge seams.

Usage:
  hingecheck <url> [options]

Options:
  --out <dir>            Output directory (default: ./hingecheck-report)
  --presets <ids>        Comma-separated preset IDs (default: all)
  --check-transition     Test live cover -> unfolded DOM continuity without reload
  --no-contact-sheet     Skip rendering contact-sheet.png
  --no-hinge-overlay     Omit visual dashed hinge seam overlay on screenshots
  --wait <ms>            Extra settle wait after page load in ms (default: 250)
  --timeout <ms>         Navigation timeout in ms (default: 30000)
  --fail-on <level>      Exit code 1 on "error", "warn", or "none" (default: error)
  --json                 Print JSON report to stdout
  --list-presets         List built-in foldable presets and exit
  -h, --help             Show this help
  -v, --version          Show version

Presets:
${presetList}
`);
}

interface ParsedCliArgs {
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
    checkTransition: false,
    contactSheet: true,
    overlayHinge: true,
    failOn: "error",
    json: false,
    help: false,
    version: false,
    listPresets: false,
  };

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i]!;
    if (arg === "-h" || arg === "--help") {
      parsed.help = true;
    } else if (arg === "-v" || arg === "--version") {
      parsed.version = true;
    } else if (arg === "--list-presets") {
      parsed.listPresets = true;
    } else if (arg === "--check-transition") {
      parsed.checkTransition = true;
    } else if (arg === "--no-contact-sheet") {
      parsed.contactSheet = false;
    } else if (arg === "--no-hinge-overlay") {
      parsed.overlayHinge = false;
    } else if (arg === "--json") {
      parsed.json = true;
    } else if (arg === "--out") {
      parsed.outDir = argv[++i];
    } else if (arg === "--presets") {
      const val = argv[++i] ?? "";
      parsed.presetIds = val.split(",").map((s) => s.trim()).filter(Boolean);
    } else if (arg === "--wait") {
      parsed.waitMs = Number(argv[++i]);
    } else if (arg === "--timeout") {
      parsed.timeoutMs = Number(argv[++i]);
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

const isDirectRun =
  process.argv[1] &&
  (process.argv[1].endsWith("/cli.js") ||
    process.argv[1].endsWith("/cli.ts") ||
    process.argv[1].endsWith("/hingecheck"));

if (isDirectRun) {
  main().catch((err: unknown) => {
    const message = err instanceof Error ? err.message : String(err);
    console.error(`hingecheck error: ${message}`);
    process.exit(1);
  });
}
