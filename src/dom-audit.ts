import type { Page } from "playwright";
import type {
  DisplayFeatureSpec,
  FoldablePreset,
  LayoutIssue,
  PostureRuntimeSignals,
} from "./types.js";

export interface DomAuditOutput {
  signals: Omit<PostureRuntimeSignals, "cdpPostureApplied" | "cdpDisplayFeatureApplied">;
  issues: LayoutIssue[];
}

export async function runDomAudit(page: Page, preset: FoldablePreset): Promise<DomAuditOutput> {
  return page.evaluate(
    ({
      hinge,
      expectedWidth,
      expectedHeight,
    }: {
      hinge: DisplayFeatureSpec | null;
      expectedWidth: number;
      expectedHeight: number;
    }) => {
      const vw = window.innerWidth;
      const vh = window.innerHeight;
      const targetVw = Math.min(vw, expectedWidth);
      const docEl = document.documentElement;
      const scrollWidth = Math.max(docEl.scrollWidth, document.body?.scrollWidth ?? 0, vw);
      const scrollHeight = Math.max(docEl.scrollHeight, document.body?.scrollHeight ?? 0, vh);

      const navAny = navigator as unknown as { devicePosture?: { type?: string } };
      const vpAny = window as unknown as {
        visualViewport?: { segments?: unknown[] };
        viewport?: { segments?: unknown[] };
      };
      const devicePosture = navAny.devicePosture?.type ?? null;
      const segments = vpAny.visualViewport?.segments ?? vpAny.viewport?.segments;
      const segmentCount = Array.isArray(segments) ? segments.length : 1;

      const issues: LayoutIssue[] = [];

      function describeSelector(el: Element): string {
        const parts: string[] = [];
        for (let node: Element | null = el; node; node = node.parentElement) {
          let segment = CSS.escape(node.localName);
          if (node.id) {
            const id = "#" + CSS.escape(node.id);
            if (document.querySelectorAll(id).length === 1) return [id, ...parts].join(" > ");
          }
          const classes = Array.from(node.classList)
            .filter((name) => !name.startsWith("__hingecheck"))
            .slice(0, 2);
          for (const name of classes) segment += "." + CSS.escape(name);
          if (node.parentElement) {
            const tag = node.localName;
            const siblings = Array.from(node.parentElement.children).filter((s) => s.localName === tag);
            if (siblings.length > 1) segment += `:nth-of-type(${siblings.indexOf(node) + 1})`;
          }
          parts.unshift(segment);
          const selector = parts.join(" > ");
          if (document.querySelectorAll(selector).length === 1) return selector;
        }
        return parts.join(" > ");
      }

      function isVisible(el: Element): boolean {
        if (el.id === "__hingecheck_overlay__") return false;
        const style = window.getComputedStyle(el);
        if (
          style.display === "none" ||
          style.visibility === "hidden" ||
          parseFloat(style.opacity || "1") === 0
        ) {
          return false;
        }
        const r = el.getBoundingClientRect();
        if (r.width <= 0.5 || r.height <= 0.5) return false;
        // Exclude standard visually-hidden / screen-reader-only skip links (1x1px clipped)
        if (
          r.width <= 2 &&
          r.height <= 2 &&
          style.overflow === "hidden" &&
          (style.position === "absolute" || style.position === "fixed")
        ) {
          return false;
        }
        if (r.right <= 0 || r.bottom <= 0) return false;
        return true;
      }

      function roundRect(r: DOMRect) {
        return {
          x: Math.round(r.x),
          y: Math.round(r.y),
          width: Math.round(r.width),
          height: Math.round(r.height),
        };
      }

      // 1. Horizontal overflow check (catches both scrollbar overflow and mobile viewport zoom-out on 344px covers)
      if (scrollWidth > targetVw + 2) {
        const all = Array.from(document.querySelectorAll("body *"));
        const culprits: { el: Element; right: number; width: number }[] = [];
        function inLayout(el: Element) {
          // Clipped drawing coordinates inside an SVG can exceed its viewport.
          return !(el instanceof SVGElement && el.ownerSVGElement) &&
            getComputedStyle(el).position !== "fixed" && isVisible(el);
        }
        for (const el of all) {
          if (!inLayout(el)) continue;
          const r = el.getBoundingClientRect();
          if (r.right > targetVw + 2) {
            const parentRight = el.parentElement?.getBoundingClientRect().right ?? 0;
            if (parentRight <= targetVw + 2 || r.right > parentRight + 2 || el.parentElement === document.body) {
              culprits.push({ el, right: r.right, width: r.width });
            }
          }
        }
        culprits.sort((a, b) => b.right - a.right);
        const top = culprits.slice(0, 3);
        const zoomNote =
          vw > expectedWidth + 2
            ? ` (forced mobile layout viewport to zoom out from ${expectedWidth}px to ${vw}px)`
            : "";
        if (top.length > 0) {
          for (const item of top) {
            const r = item.el.getBoundingClientRect();
            const overPx = Math.round(r.right - targetVw);
            issues.push({
              rule: "horizontal-overflow",
              severity: "error",
              selector: describeSelector(item.el),
              message: `Extends ${overPx}px past the ${targetVw}px device width (scrollWidth=${scrollWidth}px)${zoomNote}.`,
              fixHint:
                "Replace fixed min-width/width with min(100%, ...), flex-wrap, or minmax(0, 1fr) so narrow cover screens do not overflow or zoom out.",
              rect: roundRect(r),
            });
          }
        } else {
          issues.push({
            rule: "horizontal-overflow",
            severity: "error",
            selector: "html",
            message: `Document width (${scrollWidth}px) exceeds ${targetVw}px device width by ${scrollWidth - targetVw}px${zoomNote}.`,
            fixHint: "Inspect wide fixed containers, tables, or nowrap rows overflowing the viewport.",
          });
        }
      }

      const controls = Array.from(
        document.querySelectorAll(
          'button, a[href], input:not([type="hidden"]), select, textarea, [role="button"], [role="tab"], [role="switch"], [role="menuitem"]',
        ),
      );

      for (const nav of document.querySelectorAll('nav, [role="navigation"], [role="tablist"]')) {
        if (!isVisible(nav) || nav.scrollWidth <= nav.clientWidth + 2) continue;
        if (!["auto", "scroll"].includes(getComputedStyle(nav).overflowX)) continue;
        const box = nav.getBoundingClientRect();
        if (box.top >= vh || box.left >= vw) continue;
        const hidden = controls.find((control) => {
          if (!nav.contains(control) || !isVisible(control) || control.closest('[aria-hidden="true"], [inert]')) return false;
          const r = control.getBoundingClientRect();
          const center = r.left + r.width / 2;
          return center < box.left || center >= box.right;
        });
        if (!hidden) continue;
        issues.push({
          rule: "scrollable-navigation",
          severity: "warn",
          selector: describeSelector(hidden),
          message: `This item needs horizontal scrolling in ${describeSelector(nav)} (${nav.scrollWidth}px of content in ${nav.clientWidth}px).`,
          fixHint: "Check whether users can discover the remaining items. Allow wrapping or show a scroll cue.",
          rect: roundRect(hidden.getBoundingClientRect()),
        });
      }

      let clipped = 0;
      for (const control of controls) {
        if (clipped >= 5) break;
        if (!isVisible(control) || control.matches(":disabled, [aria-disabled=true]") || control.closest("[inert], [aria-hidden=true]")) continue;
        const r = control.getBoundingClientRect();
        const x = r.left + r.width / 2;
        const y = r.top + r.height / 2;
        if (x < 0 || x >= vw || y < 0 || y >= vh || control.contains(document.elementFromPoint(x, y))) continue;
        for (let parent = control.parentElement; parent && parent !== docEl; parent = parent.parentElement) {
          const style = getComputedStyle(parent);
          if (style.display === "contents") continue;
          const box = parent.getBoundingClientRect();
          const cutsX = /^(hidden|clip)$/.test(style.overflowX) && (x < box.left || x >= box.right);
          const cutsY = /^(hidden|clip)$/.test(style.overflowY) && (y < box.top || y >= box.bottom);
          if (!cutsX && !cutsY) continue;
          issues.push({
            rule: "clipped-control",
            severity: "warn",
            selector: describeSelector(control),
            message: `The center of this control falls outside ${describeSelector(parent)} and doesn't receive taps.`,
            fixHint: "Check the container's overflow and reposition the control inside its visible bounds.",
            rect: roundRect(r),
          });
          clipped++;
          break;
        }
      }

      // 2. Hinge seam checks (modals and interactive controls straddling the physical fold)
      if (hinge) {
        const hStart = hinge.offset;
        const hEnd = hinge.offset + hinge.maskLength;
        const isVertical = hinge.orientation === "vertical";
        const viewportSpan = isVertical ? vw : vh;

        // A crossing can have zero overlap on a crease. Negative means no crossing.
        const hingeOverlap = (r: DOMRect): number => {
          const aStart = isVertical ? r.left : r.top;
          const aEnd = isVertical ? r.right : r.bottom;
          const inViewport = isVertical
            ? r.bottom > 0 && r.top < vh
            : r.right > 0 && r.left < vw;
          if (!inViewport || aEnd <= hStart || aStart >= hEnd) return -1;
          return Math.min(aEnd, hEnd) - Math.max(aStart, hStart);
        };

        // 2a. Modals / dialogs split across the hinge
        const modals = Array.from(
          document.querySelectorAll(
            'dialog[open], [role="dialog"], [role="alertdialog"], [aria-modal="true"]',
          ),
        );
        for (const modal of modals) {
          if (!isVisible(modal)) continue;
          const r = modal.getBoundingClientRect();
          const span = isVertical ? r.width : r.height;
          if (hingeOverlap(r) >= (hinge.maskLength ? 4 : 0) && span < viewportSpan * 0.92) {
            issues.push({
              rule: "hinge-split-modal",
              severity: hinge.maskLength ? "error" : "warn",
              selector: describeSelector(modal),
              message: hinge.maskLength
                ? `Dialog straddles the ${hinge.orientation} hinge seam (${hStart}px..${hEnd}px).`
                : `Dialog crosses the ${hinge.orientation} crease at ${hStart}px.`,
              fixHint: isVertical
                ? "Dock dialogs to a single segment using @media (horizontal-viewport-segments: 2) and env(viewport-segment-width 0 0)."
                : "Place active dialogs in the upper viewing segment above env(viewport-segment-bottom 0 0) in tabletop posture.",
              rect: roundRect(r),
            });
          }
        }

        // 2b. Interactive controls straddling the hinge dead zone
        let controlHits = 0;
        for (const ctrl of controls) {
          if (controlHits >= 5) break;
          if (!isVisible(ctrl)) continue;
          const r = ctrl.getBoundingClientRect();
          const span = isVertical ? r.width : r.height;
          // Ignore full-bleed containers/inputs intentionally spanning >70% of the canvas
          const overlap = hingeOverlap(r);
          if (overlap >= 6 && span < viewportSpan * 0.7) {
            controlHits++;
            issues.push({
              rule: "hinge-occluded-control",
              severity: "warn",
              selector: describeSelector(ctrl),
              message: `Interactive control overlaps ${Math.round(overlap)}px of the ${hinge.orientation} fold crease (${hStart}px..${hEnd}px).`,
              fixHint: isVertical
                ? "Add a central gutter matching env(viewport-segment-left 1 0) - env(viewport-segment-right 0 0) or split toolbars into left/right panes."
                : "Keep primary touch targets out of the horizontal fold bend in Flex/tabletop mode.",
              rect: roundRect(r),
            });
          }
        }
      }

      // 3. Fixed / sticky chrome consuming excessive vertical space on compact/tabletop heights
      const effectivePaneHeight =
        hinge && hinge.orientation === "horizontal" ? hinge.offset : vh;
      if (effectivePaneHeight <= 560) {
        const allEls = Array.from(document.querySelectorAll("body *"));
        let fixedHeightTotal = 0;
        const fixedSelectors: string[] = [];
        for (const el of allEls) {
          if (!isVisible(el)) continue;
          const style = window.getComputedStyle(el);
          if (style.position !== "fixed" && style.position !== "sticky") continue;
          const r = el.getBoundingClientRect();
          if (r.height >= 24 && r.height < effectivePaneHeight * 0.95 && r.width >= vw * 0.5) {
            fixedHeightTotal += r.height;
            fixedSelectors.push(describeSelector(el));
          }
        }
        if (fixedHeightTotal > effectivePaneHeight * 0.38) {
          issues.push({
            rule: "clipped-fixed-chrome",
            severity: "warn",
            selector: fixedSelectors[0] ?? "header",
            message: `Fixed/sticky chrome consumes ${Math.round(fixedHeightTotal)}px (${Math.round(
              (fixedHeightTotal / effectivePaneHeight) * 100,
            )}%) of the ${effectivePaneHeight}px viewing height.`,
            fixHint:
              "Collapse or unpin sticky bars when max-height <= 500px or @media (vertical-viewport-segments: 2) is active.",
          });
        }
      }

      // 4. Overwide prose on unfolded tablet-class screens (vw >= 760)
      if (vw >= 760) {
        const textBlocks = Array.from(document.querySelectorAll("p, li, blockquote"));
        for (const block of textBlocks) {
          if (!isVisible(block)) continue;
          const text = (block.textContent ?? "").trim();
          if (text.length < 140) continue;
          const r = block.getBoundingClientRect();
          const style = window.getComputedStyle(block);
          const fontSize = parseFloat(style.fontSize || "16") || 16;
          const approxCharsPerLine = r.width / (fontSize * 0.52);
          if (r.width > 760 && approxCharsPerLine > 90 && r.height > fontSize * 2.2) {
            issues.push({
              rule: "overwide-prose",
              severity: "warn",
              selector: describeSelector(block),
              message: `Prose block stretches ${Math.round(r.width)}px wide (~${Math.round(
                approxCharsPerLine,
              )} chars/line) across the unfolded display.`,
              fixHint:
                "Constrain reading measure to max-width: 65ch or switch to a two-pane layout on unfolded inner screens.",
              rect: roundRect(r),
            });
            break;
          }
        }
      }

      // 5. Cramped / clipped interactive controls on narrow cover screens (vw <= 360)
      if (vw <= 360) {
        const buttons = Array.from(
          document.querySelectorAll('button, a[href], [role="button"]'),
        );
        let crampedCount = 0;
        for (const btn of buttons) {
          if (crampedCount >= 3) break;
          if (!isVisible(btn)) continue;
          const r = btn.getBoundingClientRect();
          const htmlEl = btn as HTMLElement;
          const style = window.getComputedStyle(btn);
          const text = (btn.textContent ?? "").trim();
          const isTextTruncatedWithoutEllipsis =
            text.length > 0 &&
            htmlEl.scrollWidth > htmlEl.clientWidth + 6 &&
            style.overflowX === "hidden" &&
            style.textOverflow !== "ellipsis";
          if ((r.width < 24 || r.height < 24) && text.length > 0) {
            crampedCount++;
            issues.push({
              rule: "cramped-cover-target",
              severity: "warn",
              selector: describeSelector(btn),
              message: `Touch target is ${Math.round(r.width)}x${Math.round(r.height)}px (< 24x24px WCAG 2.2 minimum) on ${vw}px cover screen.`,
              fixHint: "Ensure interactive controls maintain min-width/min-height >= 24px (44px recommended) on 344px-360px cover displays.",
              rect: roundRect(r),
            });
          } else if (isTextTruncatedWithoutEllipsis) {
            crampedCount++;
            issues.push({
              rule: "cramped-cover-target",
              severity: "warn",
              selector: describeSelector(btn),
              message: `Control label overflows its ${Math.round(r.width)}px box (scrollWidth=${htmlEl.scrollWidth}px) and clips text on ${vw}px cover screen.`,
              fixHint: "Allow toolbar wrapping or compact labels below 360px width.",
              rect: roundRect(r),
            });
          }
        }
      }

      return {
        signals: {
          innerWidth: vw,
          innerHeight: vh,
          scrollWidth,
          scrollHeight,
          devicePosture,
          segmentCount,
        },
        issues,
      };
    },
    {
      hinge: preset.hinge ?? null,
      expectedWidth: preset.width,
      expectedHeight: preset.height,
    },
  );
}
