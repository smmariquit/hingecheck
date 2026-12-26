import type { CDPSession, Page } from "playwright";
import type { FoldablePreset } from "./types.js";

export interface EmulationStatus {
  cdpSession: CDPSession;
  cdpPostureApplied: boolean;
  cdpDisplayFeatureApplied: boolean;
}

export async function applyFoldableEmulation(
  page: Page,
  preset: FoldablePreset,
  existingSession?: CDPSession,
): Promise<EmulationStatus> {
  await page.setViewportSize({ width: preset.width, height: preset.height });

  const cdpSession = existingSession ?? (await page.context().newCDPSession(page));
  let cdpDisplayFeatureApplied = false;
  let cdpPostureApplied = false;

  const baseMetrics: Record<string, unknown> = {
    width: preset.width,
    height: preset.height,
    deviceScaleFactor: preset.deviceScaleFactor,
    mobile: true,
  };

  if (preset.hinge) {
    try {
      await cdpSession.send("Emulation.setDeviceMetricsOverride", {
        ...baseMetrics,
        displayFeature: {
          orientation: preset.hinge.orientation,
          offset: preset.hinge.offset,
          maskLength: preset.hinge.maskLength,
        },
      } as never);
      cdpDisplayFeatureApplied = true;
    } catch {
      await cdpSession.send("Emulation.setDeviceMetricsOverride", baseMetrics as never);
    }
  } else {
    await cdpSession.send("Emulation.setDeviceMetricsOverride", baseMetrics as never);
  }

  try {
    await cdpSession.send("Emulation.setDevicePostureOverride", {
      posture: { type: preset.posture },
    } as never);
    cdpPostureApplied = true;
  } catch {
    try {
      if (preset.posture === "continuous") {
        await cdpSession.send("Emulation.clearDevicePostureOverride" as never);
      }
    } catch {
      // Older Chromium builds without Device Posture CDP domain
    }
  }

  return {
    cdpSession,
    cdpPostureApplied,
    cdpDisplayFeatureApplied,
  };
}

const OVERLAY_ID = "__hingecheck_overlay__";

export async function injectHingeOverlay(page: Page, preset: FoldablePreset): Promise<void> {
  if (!preset.hinge) return;
  const { orientation, offset, maskLength } = preset.hinge;
  await page.evaluate(
    ({ id, orientation, offset, maskLength }) => {
      document.getElementById(id)?.remove();
      const el = document.createElement("div");
      el.id = id;
      el.setAttribute("aria-hidden", "true");
      const base = [
        "position:fixed",
        "pointer-events:none",
        "z-index:2147483647",
        "background:repeating-linear-gradient(45deg,rgba(239,68,68,0.24),rgba(239,68,68,0.24) 6px,rgba(15,23,42,0.28) 6px,rgba(15,23,42,0.28) 12px)",
        "box-sizing:border-box",
      ];
      if (orientation === "vertical") {
        base.push(
          `top:0`,
          `bottom:0`,
          `left:${offset}px`,
          `width:${maskLength}px`,
          `border-left:1.5px dashed rgba(239,68,68,0.85)`,
          `border-right:1.5px dashed rgba(239,68,68,0.85)`,
        );
      } else {
        base.push(
          `left:0`,
          `right:0`,
          `top:${offset}px`,
          `height:${maskLength}px`,
          `border-top:1.5px dashed rgba(239,68,68,0.85)`,
          `border-bottom:1.5px dashed rgba(239,68,68,0.85)`,
        );
      }
      el.style.cssText = base.join(";");
      document.documentElement.appendChild(el);
    },
    { id: OVERLAY_ID, orientation, offset, maskLength },
  );
}

export async function removeHingeOverlay(page: Page): Promise<void> {
  await page.evaluate((id) => {
    document.getElementById(id)?.remove();
  }, OVERLAY_ID);
}
