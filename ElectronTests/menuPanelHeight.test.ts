// SPDX-FileCopyrightText: 2026 Arshia Ghaf
// SPDX-License-Identifier: GPL-3.0-only

import { renderHook } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { useMenuPanelHeight } from "../src/renderer/hooks/useMenuPanelHeight";
import { menuPanelMaximumHeight } from "../src/shared/ipc";

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

it("skips style and overlay scans for a full panel but measures again when hidden content shrinks", async () => {
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe() {}
      disconnect() {}
    }
  );
  vi.spyOn(document, "hidden", "get").mockReturnValue(true);
  const send = vi.fn().mockResolvedValue(undefined);
  vi.stubGlobal("baseline", { setMenuPanelHeight: send });
  const shell = document.createElement("main");
  shell.innerHTML =
    '<header class="popover-titlebar"></header><div class="compact-feedback-body"></div><section class="content single"><div class="compact-panel-body">0%</div></section>';
  document.body.append(shell);
  const body = shell.querySelector(".compact-panel-body")!;
  let bodyHeight = menuPanelMaximumHeight + 1;
  const rect = (height: number) => DOMRect.fromRect({ width: window.outerWidth, height });
  vi.spyOn(shell, "getBoundingClientRect").mockImplementation(() => rect(100));
  const bodyBounds = vi
    .spyOn(body, "getBoundingClientRect")
    .mockImplementation(() => rect(bodyHeight));
  const styles = vi.spyOn(window, "getComputedStyle");
  const queries = vi.spyOn(document, "querySelectorAll");
  const mounted = renderHook(() => useMenuPanelHeight(true, { current: shell }));
  try {
    for (let tick = 1; tick <= 20; tick++) {
      body.firstChild!.nodeValue = tick + "%";
      await Promise.resolve();
    }
    expect(bodyBounds).toHaveBeenCalledTimes(21);
    expect(styles).not.toHaveBeenCalled();
    expect(queries).not.toHaveBeenCalledWith('[role="dialog"],[role="menu"]');
    expect(send.mock.calls).toEqual([[menuPanelMaximumHeight, window.outerWidth]]);

    bodyHeight = 40;
    body.firstChild!.nodeValue = "Done";
    await Promise.resolve();
    expect(send.mock.calls.at(-1)).toEqual([40, window.outerWidth]);
    expect(styles).toHaveBeenCalled();
  } finally {
    mounted.unmount();
    shell.remove();
  }
});
