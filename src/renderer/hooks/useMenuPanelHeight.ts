// SPDX-FileCopyrightText: 2026 Arshia Ghaf
// SPDX-License-Identifier: GPL-3.0-only

import { useLayoutEffect, type RefObject } from "react";
import { menuPanelMaximumHeight } from "../../shared/ipc";

function verticalInsets(element: Element): number {
  const s = getComputedStyle(element);
  return [s.paddingTop, s.paddingBottom, s.borderTopWidth, s.borderBottomWidth].reduce(
    (sum, value) => sum + (parseFloat(value) || 0),
    0
  );
}

export function useMenuPanelHeight(compact: boolean, ref: RefObject<HTMLElement | null>): void {
  useLayoutEffect(() => {
    const shell = ref.current;
    if (
      !compact ||
      !shell ||
      !window.baseline?.setMenuPanelHeight ||
      typeof ResizeObserver === "undefined"
    )
      return;
    const header = shell.querySelector(".popover-titlebar");
    const content = shell.querySelector(".content.single");
    const body = shell.querySelector(".compact-panel-body");
    const notices = shell.querySelector(".compact-feedback-body");
    if (!header || !content || !body || !notices) return;
    const overlaySelector = '[role="dialog"],[role="menu"]';
    let lastHeight = 0;
    let lastWidth = 0;
    const naturalHeight = (maximum: number) => {
      const bodyHeight = body.getBoundingClientRect().height;
      // All remaining contributions are nonnegative. A long list already
      // fills the panel, so its progress updates need no subtree or style scan.
      if (bodyHeight >= maximum) return maximum;
      const frame = verticalInsets(shell);
      const headerHeight = header.getBoundingClientRect().height;
      const rows = headerHeight + bodyHeight + verticalInsets(content);
      const feedback = notices.getBoundingClientRect().height;
      // The feedback scroller can use at most half the inner panel.
      let natural = frame + Math.max(rows + feedback, feedback * 2);
      for (const overlay of document.querySelectorAll<HTMLElement>(overlaySelector)) {
        if (
          overlay.matches(
            ".release-notes-panel, .operation-report-preview, .toolbar-popover-panel[role=dialog]"
          )
        ) {
          // Detailed overlays have their own viewport-constrained scrolling.
          natural = maximum;
          break;
        }
        if (overlay.getAttribute("aria-modal") === "true" && overlay.parentElement) {
          natural = Math.max(natural, overlay.scrollHeight + verticalInsets(overlay.parentElement));
          continue;
        }
        natural = Math.max(natural, frame + headerHeight + overlay.scrollHeight + 12);
      }
      return natural;
    };
    const report = (opening?: number, force = false) => {
      // Measure the intrinsic children, not their scroll viewports: those would
      // echo the current native window height back as new content.
      const cssWidth = shell.getBoundingClientRect().width;
      const width = window.outerWidth;
      if (!cssWidth || !width) return;
      // The native, frameless panel uses screen points, not zoomed CSS pixels.
      const scale = width / cssWidth;
      const natural = naturalHeight(menuPanelMaximumHeight / scale);
      const height = Math.min(menuPanelMaximumHeight, Math.ceil(natural * scale));
      if (
        height > 0 &&
        (force || opening !== undefined || height !== lastHeight || width !== lastWidth)
      ) {
        lastHeight = height;
        lastWidth = width;
        void window.baseline.setMenuPanelHeight(height, width, opening).catch(() => {
          // The native panel may already have been destroyed during teardown.
        });
      }
    };
    const measure = () => report();
    // A warm opening needs live geometry, even if no observer fired since the
    // last DOM commit, or the last delivered size happens to be identical.
    const unsubscribe = window.baseline.onMenuPanelMeasure(report);
    const layout = new ResizeObserver(measure);
    [header, body, notices].forEach((element) => layout.observe(element));
    // Portaled overlays do not contribute to the natural flow. Ignore DOM
    // changes unrelated to an overlay while visible. Hidden windows can throttle
    // ResizeObserver; prime the next opening from committed content changes.
    const overlays = new MutationObserver((records) => {
      if (
        document.hidden ||
        records.some((record) =>
          [...record.addedNodes, ...record.removedNodes].some(
            (node) =>
              node instanceof Element &&
              (node.matches(overlaySelector) || node.querySelector(overlaySelector))
          )
        )
      )
        measure();
    });
    overlays.observe(document.body, { childList: true, subtree: true, characterData: true });
    // A hidden Chromium window can deliver a native resize before any
    // observer notification (or skip the latter entirely). In particular,
    // a width-only change must refresh the width-keyed native cache.
    window.addEventListener("resize", measure);
    // If an opening timed out (including during a display switch), the
    // native panel may have fallen back to loading size despite the last
    // ordinary report. Replay current dimensions without requiring a change.
    const onVisibility = () => report(undefined, !document.hidden);
    document.addEventListener("visibilitychange", onVisibility);
    measure();
    return () => {
      unsubscribe();
      layout.disconnect();
      overlays.disconnect();
      window.removeEventListener("resize", measure);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [compact, ref]);
}
