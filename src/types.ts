export type HingeOrientation = "vertical" | "horizontal";

export type DevicePostureType = "continuous" | "folded";

export interface DisplayFeatureSpec {
  orientation: HingeOrientation;
  /** Offset in CSS pixels from left (vertical hinge) or top (horizontal hinge). */
  offset: number;
  /** Width or height of the hinge seam / fold mask in CSS pixels. */
  maskLength: number;
}

export interface FoldablePreset {
  id: string;
  name: string;
  device: string;
  width: number;
  height: number;
  deviceScaleFactor: number;
  posture: DevicePostureType;
  hinge?: DisplayFeatureSpec;
  notes: string;
}

export type IssueSeverity = "error" | "warn";

export type IssueRuleId =
  | "horizontal-overflow"
  | "hinge-split-modal"
  | "hinge-occluded-control"
  | "clipped-fixed-chrome"
  | "overwide-prose"
  | "scrollable-navigation"
  | "clipped-control"
  | "cramped-cover-target"
  | "unfold-transition-artifact";

export interface ElementRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface LayoutIssue {
  rule: IssueRuleId;
  sourceRule?: IssueRuleId;
  severity: IssueSeverity;
  selector: string;
  message: string;
  fixHint: string;
  rect?: ElementRect;
}

export interface PostureRuntimeSignals {
  innerWidth: number;
  innerHeight: number;
  scrollWidth: number;
  scrollHeight: number;
  devicePosture: string | null;
  segmentCount: number;
  cdpPostureApplied: boolean;
  cdpDisplayFeatureApplied: boolean;
}

export interface PresetAuditResult {
  preset: FoldablePreset;
  screenshotPath: string;
  signals: PostureRuntimeSignals;
  issues: LayoutIssue[];
  durationMs: number;
}

export interface TransitionAuditResult {
  fromPresetId: string;
  toPresetId: string;
  issues: LayoutIssue[];
  screenshotPath?: string;
}

export interface AuditReport {
  url: string;
  auditedAt: string;
  outDir: string;
  contactSheetPath?: string;
  markdownPath: string;
  jsonPath: string;
  results: PresetAuditResult[];
  transition?: TransitionAuditResult;
  summary: {
    presetsChecked: number;
    errors: number;
    warnings: number;
    passedPresets: number;
  };
}

export interface AuditOptions {
  url: string;
  outDir?: string;
  presetIds?: string[];
  checkTransition?: boolean;
  contactSheet?: boolean;
  overlayHinge?: boolean;
  waitMs?: number;
  timeoutMs?: number;
  executablePath?: string;
}
