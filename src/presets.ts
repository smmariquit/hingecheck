import type { FoldablePreset } from "./types.js";

/**
 * Canonical foldable device and posture presets in CSS pixels.
 * Covers ultra-narrow outer screens, near-square book postures with vertical hinges,
 * half-folded tabletop (Flex) postures with horizontal hinges, and compact cover windows.
 */
const DEFAULT_PRESETS: readonly FoldablePreset[] = [
  {
    id: "z-fold-cover",
    name: "Galaxy Z Fold Cover",
    device: "Samsung Galaxy Z Fold 6 (Closed)",
    width: 344,
    height: 882,
    deviceScaleFactor: 3,
    posture: "continuous",
    notes: "Ultra-narrow tall cover screen; catches hardcoded 375px assumptions and horizontal overflow.",
  },
  {
    id: "z-fold-book",
    name: "Galaxy Z Fold Inner (Book)",
    device: "Samsung Galaxy Z Fold 6 (Unfolded)",
    width: 884,
    height: 1104,
    deviceScaleFactor: 2.5,
    posture: "folded",
    hinge: {
      orientation: "vertical",
      offset: 430,
      maskLength: 24,
    },
    notes: "Near-square inner display with center vertical crease; catches centered modals and buttons straddling the fold.",
  },
  {
    id: "pixel-fold-book",
    name: "Pixel 9 Pro Fold Inner",
    device: "Google Pixel 9 Pro Fold (Unfolded)",
    width: 1038,
    height: 1080,
    deviceScaleFactor: 2.5,
    posture: "folded",
    hinge: {
      orientation: "vertical",
      offset: 507,
      maskLength: 24,
    },
    notes: "Square 1:1 inner canvas right on the 1024px desktop breakpoint boundary.",
  },
  {
    id: "z-fold-tabletop",
    name: "Galaxy Z Fold Tabletop (Flex)",
    device: "Samsung Galaxy Z Fold 6 (Half-Folded)",
    width: 884,
    height: 1104,
    deviceScaleFactor: 2.5,
    posture: "folded",
    hinge: {
      orientation: "horizontal",
      offset: 540,
      maskLength: 24,
    },
    notes: "Laptop-style horizontal fold; top half is viewing area and bottom half is touch surface.",
  },
  {
    id: "z-flip-flex",
    name: "Galaxy Z Flip Tabletop (Flex)",
    device: "Samsung Galaxy Z Flip 6 (Half-Folded)",
    width: 360,
    height: 840,
    deviceScaleFactor: 3,
    posture: "folded",
    hinge: {
      orientation: "horizontal",
      offset: 408,
      maskLength: 24,
    },
    notes: "Clamshell horizontal crease; catches primary CTAs and inputs placed right across the mid-screen bend.",
  },
  {
    id: "z-flip-cover",
    name: "Galaxy Z Flip Cover Window",
    device: "Samsung Galaxy Z Flip 6 (Flex Window)",
    width: 360,
    height: 374,
    deviceScaleFactor: 2,
    posture: "continuous",
    notes: "Short square outer screen; catches oversized sticky headers and unscrollable modals.",
  },
];

// Safari 27.1 CSS pixels with the tab bar expanded and collapsed.
// https://webkit.org/blog/18486/webkit-features-for-safari-27-1/
const duoWindows = [
  ["cover", "Outer portrait", 382, 580, 618],
  ["cover-landscape", "Outer landscape", 594, 368, 406],
  ["inner-portrait", "Inner portrait", 669, 867, 902],
  ["inner-landscape", "Inner landscape", 951, 585, 620],
  ["split", "Split window", 385, 571, 609],
] as const;

const duo = duoWindows.flatMap(([id, name, width, small, large]) =>
  [small, large].map((height): FoldablePreset => ({
    id: `iphone-duo-${id}${height === large ? "-large" : ""}`,
    name: `iPhone Duo ${name}`,
    device: "iPhone Duo",
    width,
    height,
    deviceScaleFactor: 1,
    posture: "continuous",
    notes: `Chromium CSS viewport with Safari's tab bar ${height === large ? "collapsed" : "expanded"}.`,
  })),
);

export const FOLDABLE_PRESETS: readonly FoldablePreset[] = [...DEFAULT_PRESETS, ...duo];

export function resolvePresets(presetIds?: string[]): FoldablePreset[] {
  if (!presetIds || presetIds.length === 0) {
    return [...DEFAULT_PRESETS];
  }
  const byId = new Map(FOLDABLE_PRESETS.map((p) => [p.id, p]));
  const out: FoldablePreset[] = [];
  for (const raw of presetIds) {
    const id = raw.trim().toLowerCase();
    if (!id) continue;
    if (id === "iphone-duo") {
      out.push(...duo);
      continue;
    }
    const match = byId.get(id);
    if (!match) {
      const valid = FOLDABLE_PRESETS.map((p) => p.id).join(", ");
      throw new Error(`Unknown foldable preset "${raw}". Available presets: ${valid}`);
    }
    out.push(match);
  }
  if (!out.length) throw new Error("Expected at least one nonblank preset ID.");
  return [...new Set(out)];
}
