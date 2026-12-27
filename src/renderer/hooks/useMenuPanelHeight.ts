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
    let last = 0;
    const measure = () => {
      // Measure the intrinsic children, not their scroll viewports: those would
      // echo the current native window height back as new content.
      if (!shell.getBoundingClientRect().width) return;
      const frame = verticalInsets(shell);
      const rows =
        header.getBoundingClientRect().height +
        body.getBoundingClientRect().height +
        verticalInsets(content);
      const feedback = notices.getBoundingClientRect().height;
      // The feedback scroller can use at most half the inner panel.
      let natural = frame + Math.max(rows + feedback, feedback * 2);
      for (const overlay of document.querySelectorAll<HTMLElement>(overlaySelector)) {
        if (
          overlay.getAttribute("aria-modal") === "true" ||
          overlay.matches(".release-notes-panel")
        ) {
          // Detailed overlays have their own viewport-constrained scrolling.
          natural = menuPanelMaximumHeight;
          break;
        }
        natural = Math.max(
          natural,
          frame + header.getBoundingClientRect().height + overlay.scrollHeight + 12
        );
      }
      const height = Math.min(menuPanelMaximumHeight, Math.ceil(natural));
      if (height > 0 && height !== last) {
        last = height;
        void window.baseline.setMenuPanelHeight(height).catch(() => {
          // The native panel may already have been destroyed during teardown.
        });
      }
    };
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
    document.addEventListener("visibilitychange", measure);
    measure();
    return () => {
      layout.disconnect();
      overlays.disconnect();
      document.removeEventListener("visibilitychange", measure);
    };
  }, [compact, ref]);
}
