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
  const hidden = vi.spyOn(document, "hidden", "get").mockReturnValue(true);
  const send = vi.fn().mockResolvedValue(undefined);
  let request!: (opening: number) => void;
  const unsubscribe = vi.fn();
  vi.stubGlobal("baseline", {
    setMenuPanelHeight: send,
    onMenuPanelMeasure: (callback: typeof request) => {
      request = callback;
      return unsubscribe;
    }
  });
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
    expect(send.mock.calls).toEqual([[menuPanelMaximumHeight, window.outerWidth, undefined]]);

    bodyHeight = 40;
    body.firstChild!.nodeValue = "Done";
    await Promise.resolve();
    expect(send.mock.calls.at(-1)).toEqual([40, window.outerWidth, undefined]);
    expect(styles).toHaveBeenCalled();
    // No resize or mutation delivery between the actual layout change and reopening.
    bodyHeight = 32;
    request(1);
    request(2);
    expect(send.mock.calls.slice(-2)).toEqual([
      [32, window.outerWidth, 1],
      [32, window.outerWidth, 2]
    ]);
    hidden.mockReturnValue(false);
    document.dispatchEvent(new Event("visibilitychange"));
    expect(send.mock.calls.at(-1)).toEqual([32, window.outerWidth, undefined]);
  } finally {
    mounted.unmount();
    expect(unsubscribe).toHaveBeenCalledOnce();
    shell.remove();
  }
});
