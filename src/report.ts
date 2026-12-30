import path from "node:path";
import type { AuditReport } from "./types.js";

export function formatMarkdownReport(report: AuditReport): string {
  const lines: string[] = [];
  lines.push(`# Foldable UI Audit Report`);
  lines.push("");
  lines.push(`- **Target:** \`${report.url}\``);
  lines.push(`- **Audited at:** \`${report.auditedAt}\``);
  lines.push(
    `- **Summary:** ${report.summary.presetsChecked} postures checked, **${report.summary.errors} error(s)**, **${report.summary.warnings} warning(s)**, ${report.summary.passedPresets}/${report.summary.presetsChecked} clean`,
  );
  if (report.contactSheetPath) {
    lines.push(`- **Contact sheet:** \`${report.contactSheetPath}\``);
  }
  lines.push("");

  lines.push(`## Posture Matrix`);
  lines.push("");
  lines.push(`| Preset | Viewport | Posture / Hinge | Segments | Errors | Warnings |`);
  lines.push(`|---|---|---|---|---:|---:|`);
  for (const r of report.results) {
    const errs = r.issues.filter((i) => i.severity === "error").length;
    const warns = r.issues.filter((i) => i.severity === "warn").length;
    const hingeLabel = r.preset.hinge
      ? `${r.preset.posture} (${r.preset.hinge.orientation} @ ${r.preset.hinge.offset}px)`
      : r.preset.posture;
    lines.push(
      `| \`${r.preset.id}\` | ${r.preset.width}x${r.preset.height} | ${hingeLabel} | ${r.signals.segmentCount} | ${errs} | ${warns} |`,
    );
  }
  lines.push("");

  for (const r of report.results) {
    if (r.issues.length === 0) continue;
    lines.push(`## ${r.preset.name} (\`${r.preset.id}\` - ${r.preset.width}x${r.preset.height})`);
    lines.push("");
    for (const iss of r.issues) {
      const tag = iss.severity === "error" ? "ERROR" : "WARN";
      lines.push(`- **[${tag}] \`${iss.rule}\`** on \`${iss.selector}\``);
      lines.push(`  - ${iss.message}`);
      lines.push(`  - *Fix:* ${iss.fixHint}`);
    }
    lines.push("");
  }

  if (report.transition) {
    lines.push(
      `## Live Fold Continuity (\`${report.transition.fromPresetId}\` -> \`${report.transition.toPresetId}\`)`,
    );
    lines.push("");
    if (report.transition.screenshotPath) {
      const shot = path.relative(path.dirname(report.markdownPath), report.transition.screenshotPath);
      lines.push(`[View the unfolded page](${shot.split(path.sep).map(encodeURIComponent).join("/")})`, "");
    }
    if (report.transition.issues.length === 0) {
      lines.push(`- Unfolding introduced no additional issues compared with a fresh load.`);
    } else {
      for (const iss of report.transition.issues) {
        const tag = iss.severity === "error" ? "ERROR" : "WARN";
        lines.push(`- **[${tag}] \`${iss.sourceRule ?? iss.rule}\`** on \`${iss.selector}\` ${iss.message}`);
        lines.push(`  - *Fix:* ${iss.fixHint}`);
      }
    }
    lines.push("");
  }

  return lines.join("\n");
}

export function formatTerminalSummary(report: AuditReport): string {
  const lines: string[] = [];
  lines.push(`hingecheck: ${report.url}`);
  lines.push("");
  for (const r of report.results) {
    const errs = r.issues.filter((i) => i.severity === "error").length;
    const warns = r.issues.filter((i) => i.severity === "warn").length;
    const status = errs > 0 ? "FAIL" : warns > 0 ? "WARN" : "PASS";
    const padId = r.preset.id.padEnd(16, " ");
    const dims = `${r.preset.width}x${r.preset.height}`.padEnd(10, " ");
    lines.push(`  [${status}] ${padId} ${dims} errors=${errs} warnings=${warns}`);
    for (const iss of r.issues) {
      lines.push(`         - (${iss.severity}) ${iss.rule} @ ${iss.selector}: ${iss.message}`);
    }
  }
  if (report.transition) {
    const tErrs = report.transition.issues.filter((i) => i.severity === "error").length;
    const tWarns = report.transition.issues.filter((i) => i.severity === "warn").length;
    const tStatus = tErrs > 0 ? "FAIL" : tWarns > 0 ? "WARN" : "PASS";
    lines.push(
      `  [${tStatus}] transition       ${report.transition.fromPresetId} -> ${report.transition.toPresetId} errors=${tErrs} warnings=${tWarns}`,
    );
    for (const issue of report.transition.issues) {
      lines.push(`         - (${issue.severity}) ${issue.sourceRule ?? issue.rule} @ ${issue.selector}: ${issue.message}`);
    }
  }
  lines.push("");
  lines.push(
    `Summary: ${report.summary.errors} error(s), ${report.summary.warnings} warning(s) across ${report.summary.presetsChecked} foldable postures.`,
  );
  if (report.contactSheetPath) {
    lines.push(`Contact sheet: ${report.contactSheetPath}`);
  }
  lines.push(`Markdown:      ${report.markdownPath}`);
  lines.push(`JSON:          ${report.jsonPath}`);
  return lines.join("\n");
}
