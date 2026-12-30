export { runDomAudit, type DomAuditOutput } from "./dom-audit.js";
export { auditFoldables } from "./runner.js";
export { FOLDABLE_PRESETS, resolvePresets } from "./presets.js";
export { applyFoldableEmulation, injectHingeOverlay, removeHingeOverlay } from "./emulate.js";
export { formatMarkdownReport, formatTerminalSummary } from "./report.js";
export type {
  AuditOptions,
  AuditReport,
  DevicePostureType,
  DisplayFeatureSpec,
  ElementRect,
  FoldablePreset,
  HingeOrientation,
  IssueRuleId,
  IssueSeverity,
  LayoutIssue,
  PostureRuntimeSignals,
  PresetAuditResult,
  TransitionAuditResult,
} from "./types.js";
