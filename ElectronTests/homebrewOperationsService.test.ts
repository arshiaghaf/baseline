// SPDX-FileCopyrightText: 2026 Arshia Ghaf
// SPDX-License-Identifier: GPL-3.0-only

import { describe, expect, it, vi } from "vitest";
import {
  defaultPersistedSnapshot,
  type HomebrewManagedItem,
  type ProfileStatsEvent
} from "../src/shared/domain";
import { version } from "../src/shared/version";
import { HomebrewWorkLock } from "../src/main/homebrewWorkLock";
import {
  HomebrewOperationsService,
  type HomebrewOperationsPatch,
  type HomebrewOperationsState
} from "../src/main/homebrewOperationsService";
import type { CommandOptions, CommandResult } from "../src/main/commandRunner";

function formula(patch: Partial<HomebrewManagedItem> = {}): HomebrewManagedItem {
  return {
    id: "formula:example",
    kind: "formula",
    token: "example",
    name: "Example",
    installedVersion: version("1.0"),
    isOutdated: true,
    formulaIdentity: {
      name: "example",
      fullName: "example",
      tap: "homebrew/core",
      oldNames: []
    },
    ...patch
  };
}

function harness(
  run: (
    args: string[],
    onLine?: (line: string) => void,
    options?: CommandOptions
  ) => Promise<CommandResult> = async () => ({
    success: true,
    status: 0,
    output: ""
  })
) {
  let state: HomebrewOperationsState = {
    ...defaultPersistedSnapshot(),
    homebrewItems: [formula()],
    homebrewUpdatingItemIDs: [],
    homebrewQueuedItemIDs: [],
    homebrewBatchFailedItemIDs: [],
    homebrewBatchProgressByItemID: {},
    homebrewUpdatedPendingRefreshItemIDs: [],
    homebrewDiscoverInstallingItemIDs: [],
    homebrewDiscoverFailedItemIDs: [],
    homebrewDiscoverProgressByItemID: {},
    homebrewDiscoverInstalledPendingRefreshItemIDs: [],
    homebrewUninstallingItemIDs: [],
    isRunningHomebrewMaintenance: false,
    isHomebrewInstalled: true
  };
  const runCommand = vi.fn(run);
  const refresh = vi.fn(async () => undefined);
  const stats = vi.fn(async () => undefined);
  const failure = vi.fn(async () => undefined);
  const failures = vi.fn(async () => undefined);
  const events: string[] = [];
  const lock = new HomebrewWorkLock<never>({
    hasOtherMutation: () =>
      state.isRunningHomebrewMaintenance ||
      state.homebrewUninstallingItemIDs.length > 0 ||
      state.homebrewDiscoverInstallingItemIDs.length > 0,
    onLockStateChange: () => undefined,
    onCommandReleased: () => void service.processHomebrewUpdateQueue()
  });
  const patch = vi.fn((delta: HomebrewOperationsPatch) => {
    state = { ...state, ...delta };
  });
  const service = new HomebrewOperationsService({
    getState: () => state,
    patch,
    lock,
    runBrewCommand: runCommand,
    emitHomebrewCommand: (event) => events.push(event.type),
    refresh: async (allowInventory) => {
      expect(allowInventory).toBe(true);
      await refresh();
    },
    recordProfileStatsEvents: stats,
    clearOperationFailure: () => undefined,
    recordOperationFailure: failure,
    recordOperationFailures: failures,
    hasCheckedHomebrewAvailability: () => true,
    markHomebrewAvailabilityChecked: () => undefined,
    requiresInventory: () => false,
    successRefreshDelayMS: 0
  });
  return {
    service,
    patch,
    lock,
    runCommand,
    refresh,
    stats,
    failure,
    failures,
    events,
    get state() {
      return state;
    },
    setState(patch: Partial<HomebrewOperationsState>) {
      state = { ...state, ...patch };
    }
  };
}

describe("HomebrewOperationsService", () => {
  it.each([
    ["single", false],
    ["single", true],
    ["queued", false],
    ["queued", true],
    ["batch", false],
    ["batch", true]
  ] as const)(
    "does not attribute explicit no-ops to updates in a %s run (streamed %s), even on retry",
    async (scenario, streamed) => {
      const h = harness(async (args, onLine) => {
        if (args[0] !== "upgrade") return { success: true, status: 0, output: "" };
        const output = "Warning: Not upgrading example, the latest version is already installed";
        if (streamed) onLine?.(output);
        // The second target's warning is only returned, without a streamed line.
        return {
          success: true,
          status: 0,
          output: output + "\nWarning: other 2.0 already installed"
        };
      });
      const items = [
        formula(),
        formula({
          id: "formula:other",
          token: "other",
          name: "Other",
          formulaIdentity: { name: "other", fullName: "other", tap: "homebrew/core", oldNames: [] }
        })
      ].slice(0, scenario === "single" ? 1 : 2);
      h.setState({ homebrewItems: items });
      // Deliberately retain stale inventory so the user can retry the same row.
      h.refresh.mockImplementation(async () => {
        expect(h.lock.activeCommandCount).toBe(1);
        expect(h.state.homebrewUpdatedPendingRefreshItemIDs).toEqual([]);
      });
      try {
        for (let attempt = 0; attempt < 2; attempt++) {
          if (scenario === "batch") await h.service.performHomebrewUpdateAll();
          else {
            h.lock.beginRefresh(80);
            const pending = Promise.allSettled(
              items.map((item) => h.service.performHomebrewUpdate(item.id))
            );
            h.lock.endRefresh(80);
            await h.service.processHomebrewUpdateQueue();
            expect((await pending).every((result) => result.status === "fulfilled")).toBe(true);
          }
        }
        expect(h.refresh).toHaveBeenCalledTimes(2);
        expect(h.stats).not.toHaveBeenCalled();
        expect(h.failure).not.toHaveBeenCalled();
        expect(h.failures).not.toHaveBeenCalled();
        expect(h.state.homebrewBatchFailedItemIDs).toEqual([]);
        expect(h.state.homebrewUpdatingItemIDs).toEqual([]);
        expect(h.lock.activeCommandCount).toBe(0);
      } finally {
        h.service.dispose();
      }
    }
  );

  it.each([false, true])(
    "gates supplied app-update history on package changes (rebuilt %s)",
    async (rebuilt) => {
      const h = harness(async (_args, onLine) => {
        onLine?.(
          rebuilt ? "🍺 /opt/homebrew/Cellar/example/1.0: 10 files, 1MB" : "example is up-to-date"
        );
        return { success: true, status: 0, output: "" };
      });
      const event: ProfileStatsEvent = {
        id: "fixture-app-update",
        type: "appUpdate",
        targetID: "/fixture/Example.app",
        displayName: "Example",
        channel: "homebrew",
        occurredAt: "2026-10-01T00:00:00.000Z"
      };
      try {
        await h.service.performHomebrewItemUpdate(formula(), { profileStatsEvent: event });
        if (rebuilt) expect(h.stats).toHaveBeenCalledExactlyOnceWith([event]);
        else expect(h.stats).not.toHaveBeenCalled();
        expect(h.refresh).toHaveBeenCalledOnce();
      } finally {
        h.service.dispose();
      }
    }
  );

  it.each(["queued", "batch"] as const)(
    "attributes a same-version rebuild separately from a same-token no-op in a %s run",
    async (scenario) => {
      const h = harness(async (args, onLine) => {
        if (args[0] === "upgrade") {
          if (args.includes("--cask")) onLine?.("Cask example was successfully installed!");
          else onLine?.("Warning: example 1.0 already installed");
        }
        return { success: true, status: 0, output: "" };
      });
      const cask = formula({
        id: "cask:example",
        kind: "cask",
        fullToken: "example",
        formulaIdentity: undefined,
        tap: "homebrew/cask"
      });
      h.setState({ homebrewItems: [formula(), cask] });
      h.refresh.mockImplementation(async () => {
        expect(h.state.homebrewUpdatedPendingRefreshItemIDs).toEqual([cask.id]);
        h.setState({
          homebrewItems: h.state.homebrewItems.map((item) => ({ ...item, isOutdated: false }))
        });
      });
      try {
        if (scenario === "batch") await h.service.performHomebrewUpdateAll();
        else {
          h.lock.beginRefresh(81);
          const pending = Promise.allSettled(
            h.state.homebrewItems.map((item) => h.service.performHomebrewUpdate(item.id))
          );
          h.lock.endRefresh(81);
          await h.service.processHomebrewUpdateQueue();
          expect((await pending).every((result) => result.status === "fulfilled")).toBe(true);
        }
        expect(h.stats).toHaveBeenCalledExactlyOnceWith([
          expect.objectContaining({ type: "homebrewUpdate", targetID: cask.id })
        ]);
        expect(h.state.homebrewItems.map((item) => item.installedVersion.raw)).toEqual([
          "1.0",
          "1.0"
        ]);
        expect(h.refresh).toHaveBeenCalledOnce();
      } finally {
        h.service.dispose();
      }
    }
  );

  it.each(["queued", "batch"] as const)(
    "continues to the eligible cask after deferring the entire formula group in %s",
    async (scenario) => {
      const cask = formula({
        id: "cask:example",
        kind: "cask",
        fullToken: "example",
        formulaIdentity: undefined,
        tap: "homebrew/cask"
      });
      const h = harness(async (args, onLine) => {
        if (args.includes("--cask")) onLine?.("🍺 /opt/homebrew/Cellar/example/2: 3 files, 1KB");
        if (args[0] === "upgrade" && !args.includes("--cask"))
          return {
            success: false,
            status: null,
            output: "",
            homebrewAction: [{ token: "example", reason: "unverified-package" }]
          };
        return { success: true, status: 0, output: "" };
      });
      h.setState({ homebrewItems: [formula(), cask] });
      try {
        if (scenario === "batch") await h.service.performHomebrewUpdateAll();
        else {
          h.lock.beginRefresh(81);
          const pending = h.state.homebrewItems.map((item) =>
            h.service.performHomebrewUpdate(item.id)
          );
          h.lock.endRefresh(81);
          await h.service.processHomebrewUpdateQueue();
          await Promise.all(pending);
        }
        expect(h.runCommand.mock.calls.map(([args]) => args)).toEqual([
          ...(scenario === "batch" ? [["update"]] : []),
          ["upgrade", "example"],
          ["upgrade", "--cask", "--greedy", "example"]
        ]);
        expect(h.stats).toHaveBeenCalledExactlyOnceWith([
          expect.objectContaining({ targetID: cask.id })
        ]);
        expect(h.failures).not.toHaveBeenCalled();
        expect(h.state.homebrewUpdatedPendingRefreshItemIDs).toEqual([cask.id]);
        expect(h.state.homebrewBatchProgressByItemID["formula:example"]).toBeUndefined();
        expect(h.state.homebrewUpdatingItemIDs).toEqual([]);
        expect(h.refresh).toHaveBeenCalledOnce();
      } finally {
        h.service.dispose();
      }
    }
  );
  it.each([
    "cancelled",
    "cleanup",
    "quarantine",
    "configuration-blocked",
    "unsupported-brew"
  ] as const)("does not continue to casks after a global %s stop", async (stop) => {
    const h = harness(async (args) => {
      if (args[0] === "update") return { success: true, status: 0, output: "" };
      if (stop === "quarantine") h.lock.blockAfterUnconfirmedCleanup();
      return {
        success: false,
        status: null,
        output: "",
        cancelled: stop === "cancelled",
        failure:
          stop === "cleanup" || stop === "configuration-blocked"
            ? { kind: stop, message: "fixture" }
            : undefined,
        homebrewAction:
          stop === "unsupported-brew" ? stop : [{ token: "example", reason: "unverified-package" }]
      };
    });
    h.setState({
      homebrewItems: [
        formula(),
        formula({
          id: "cask:example",
          kind: "cask",
          fullToken: "example",
          formulaIdentity: undefined,
          tap: "homebrew/cask"
        })
      ]
    });
    try {
      await h.service.performHomebrewUpdateAll();
      expect(h.runCommand.mock.calls.map(([args]) => args)).toEqual([
        ["update"],
        ["upgrade", "example"]
      ]);
      expect(h.stats).not.toHaveBeenCalled();
      expect(h.refresh).toHaveBeenCalledOnce();
    } finally {
      h.service.dispose();
    }
  });
  it("does not credit the formula named cask when Homebrew reports it is already installed", async () => {
    const item = formula({
      id: "formula:cask",
      token: "cask",
      formulaIdentity: { name: "cask", fullName: "cask", tap: "homebrew/core", oldNames: [] }
    });
    const h = harness(async (args) => ({
      success: true,
      status: 0,
      output: args[0] === "upgrade" ? "Warning: cask 0.9.1 already installed" : ""
    }));
    h.setState({ homebrewItems: [item] });
    try {
      await h.service.performHomebrewUpdateAll();
      expect(h.stats).not.toHaveBeenCalled();
      expect(h.state.homebrewUpdatedPendingRefreshItemIDs).toEqual([]);
      expect(h.refresh).toHaveBeenCalledOnce();
    } finally {
      h.service.dispose();
    }
  });

  it("only patches changed package progress when command output repeats or is replayed", async () => {
    const lines = [
      ...Array<string>(64).fill("Downloading example"),
      "Installing example",
      "Downloading example",
      "🍺 /opt/homebrew/Cellar/example/2: 10 files, 1MB"
    ];
    const h = harness(async (_args, onLine) => {
      for (const line of lines) onLine?.(line);
      return { success: true, status: 0, output: lines.join("\n") };
    });
    try {
      await h.service.performHomebrewUpdate("formula:example");
      expect(
        h.patch.mock.calls.flatMap(([delta]) => {
          const value = delta.homebrewBatchProgressByItemID?.["formula:example"];
          return value && Object.keys(delta).length === 1 ? [value] : [];
        })
      ).toEqual([0.32, 0.72, 1]);
      expect(h.stats).toHaveBeenCalledOnce();
    } finally {
      h.service.dispose();
    }
  });

  it("retains completed formula history if the following cask command streams a failure then rejects", async () => {
    vi.useFakeTimers();
    const cask = formula({
      id: "cask:viewer",
      token: "viewer",
      kind: "cask",
      fullToken: "viewer",
      tap: "homebrew/cask",
      formulaIdentity: undefined
    });
    const h = harness(async (args, onLine) => {
      if (args.includes("--cask")) {
        onLine?.("Error: failed to upgrade Cask viewer");
        throw new Error("fixture cask runner stopped");
      }
      return { success: true, status: 0, output: "" };
    });
    h.setState({ homebrewItems: [formula(), cask] });
    try {
      h.refresh.mockImplementation(async () => {
        expect(h.lock.activeCommandCount).toBe(1);
        expect(h.state.homebrewUpdatedPendingRefreshItemIDs).toEqual(["formula:example"]);
      });
      await expect(h.service.performHomebrewUpdateAll()).rejects.toThrow(
        "fixture cask runner stopped"
      );
      expect(h.stats).toHaveBeenCalledExactlyOnceWith([
        expect.objectContaining({ targetID: "formula:example" })
      ]);
      expect(h.failures).toHaveBeenCalledExactlyOnceWith([
        expect.objectContaining({ entityID: "homebrew:maintenance" }),
        expect.objectContaining({ entityID: "cask:viewer", reason: undefined })
      ]);
      expect(h.state.homebrewBatchFailedItemIDs).toEqual([cask.id]);
      expect(h.lock.activeCommandCount).toBe(0);
      await vi.advanceTimersByTimeAsync(4_001);
      expect(h.state.homebrewBatchFailedItemIDs).toEqual([]);
      expect(h.refresh).toHaveBeenCalledOnce();
    } finally {
      h.service.dispose();
      vi.useRealTimers();
    }
  });

  it("reports both a rejected command and failed recovery scan without stranding its lock", async () => {
    const h = harness();
    const commandError = new Error("fixture command stopped");
    const scanError = new Error("fixture scan unavailable");
    h.runCommand.mockRejectedValueOnce(commandError);
    h.refresh.mockRejectedValueOnce(scanError);
    try {
      await expect(h.service.performHomebrewUpdateAll()).rejects.toMatchObject({
        errors: [commandError, scanError],
        cause: scanError
      });
      expect(h.state.isRunningHomebrewMaintenance).toBe(false);
      expect(h.state.homebrewUpdatingItemIDs).toEqual([]);
      expect(h.lock.activeCommandCount).toBe(0);
    } finally {
      h.service.dispose();
    }
  });

  it("reconciles a rejected batch command before unlocking and permits a retry", async () => {
    const h = harness();
    h.runCommand.mockResolvedValueOnce({ success: true, status: 0, output: "" });
    h.runCommand.mockRejectedValueOnce(new Error("fixture runner stopped"));
    try {
      h.refresh.mockImplementation(async () => {
        expect(h.lock.activeCommandCount).toBe(1);
        expect(h.state.isRunningHomebrewMaintenance).toBe(false);
        expect(h.state.homebrewUpdatingItemIDs).toEqual([]);
      });
      await expect(h.service.performHomebrewUpdateAll()).rejects.toThrow("fixture runner stopped");
      expect(h.refresh).toHaveBeenCalledOnce();
      expect(h.lock.isCommandActive).toBe(false);
      expect(h.state.homebrewOperation).toBeUndefined();
      expect(h.state.homebrewBatchFailedItemIDs).toEqual(["formula:example"]);
      expect(h.stats).not.toHaveBeenCalled();
      await h.service.performHomebrewUpdateAll();
      expect(h.runCommand.mock.calls.map(([args]) => args[0])).toEqual([
        "update",
        "upgrade",
        "update",
        "upgrade"
      ]);
      expect(h.stats).toHaveBeenCalledOnce();
    } finally {
      h.service.dispose();
    }
  });

  it.each(["single", "batch"] as const)(
    "does not credit a same-name formula dependency when a %s cask upgrade fails",
    async (scenario) => {
      const item = formula({
        id: "cask:example",
        kind: "cask",
        fullToken: "example",
        formulaIdentity: undefined,
        tap: "homebrew/cask"
      });
      const h = harness(async (args, onLine) => {
        if (args[0] !== "upgrade") return { success: true, status: 0, output: "" };
        const dependency = "🍺 /opt/homebrew/Cellar/example/2.0: 10 files, 1MB";
        if (scenario === "single") onLine?.(dependency);
        return { success: false, status: 1, output: scenario === "batch" ? dependency : "" };
      });
      h.setState({ homebrewItems: [item] });
      try {
        if (scenario === "single") await h.service.performHomebrewUpdate(item.id);
        else await h.service.performHomebrewUpdateAll();
        expect(h.stats).not.toHaveBeenCalled();
        expect(h.state.homebrewUpdatedPendingRefreshItemIDs).toEqual([]);
        expect(h.state.homebrewBatchFailedItemIDs).toEqual([item.id]);
        expect(h.refresh).toHaveBeenCalledOnce();
      } finally {
        h.service.dispose();
      }
    }
  );

  it.each([false, true])(
    "does not treat no-op output as partial completion when cancelled=%s",
    async (cancelled) => {
      const h = harness(async (_args, onLine) => {
        onLine?.("Warning: Not upgrading example, the downloaded artifact has not changed");
        return {
          success: false,
          status: 1,
          output: "",
          ...(cancelled ? { cancelled: true as const } : {})
        };
      });
      try {
        await h.service.performHomebrewUpdate("formula:example");
        expect(h.stats).not.toHaveBeenCalled();
        expect(h.state.homebrewUpdatedPendingRefreshItemIDs).toEqual([]);
        expect(h.refresh).toHaveBeenCalledOnce();
      } finally {
        h.service.dispose();
      }
    }
  );

  it.each(["single", "queued", "batch"] as const)(
    "reconciles successful %s updates after a history save rejection without retrying commands",
    async (scenario) => {
      const h = harness();
      const items = [
        formula(),
        formula({
          id: "formula:other",
          token: "other",
          name: "Other",
          formulaIdentity: { name: "other", fullName: "other", tap: "homebrew/core", oldNames: [] }
        })
      ].slice(0, scenario === "single" ? 1 : 2);
      h.setState({ homebrewItems: items });
      h.stats.mockRejectedValueOnce(new Error("fixture history failure"));
      h.refresh.mockImplementation(async () => {
        expect(h.lock.activeCommandCount).toBe(1);
        expect(h.state.homebrewUpdatedPendingRefreshItemIDs).toEqual(items.map((item) => item.id));
        h.setState({
          homebrewItems: items.map((item) => ({
            ...item,
            installedVersion: version("2"),
            isOutdated: false
          })),
          homebrewUpdatedPendingRefreshItemIDs: [],
          lastRefreshNoticeMessage: "Inventory warning."
        });
      });
      try {
        if (scenario === "batch") await h.service.performHomebrewUpdateAll();
        else {
          h.lock.beginRefresh(71);
          const pending = Promise.allSettled(
            items.map((item) => h.service.performHomebrewUpdate(item.id))
          );
          h.lock.endRefresh(71);
          await h.service.processHomebrewUpdateQueue();
          expect((await pending).every((result) => result.status === "fulfilled")).toBe(true);
        }
        expect(h.refresh).toHaveBeenCalledOnce();
        expect(h.stats).toHaveBeenCalledOnce();
        expect(h.state.homebrewItems.map((item) => item.installedVersion.raw)).toEqual(
          items.map(() => "2")
        );
        expect(h.state.lastRefreshNoticeMessage).toMatch(
          /Inventory warning.*could not be saved to history/
        );
        expect(h.state.homebrewBatchFailedItemIDs).toEqual([]);
        expect(h.failure).not.toHaveBeenCalled();
        expect(h.failures).not.toHaveBeenCalled();
        expect(h.lock.activeCommandCount).toBe(0);
        expect(h.state.homebrewOperation).toBeUndefined();
        expect(h.state.homebrewUpdatingItemIDs).toEqual([]);
        const commands = h.runCommand.mock.calls.length;
        await h.service.performHomebrewUpdate(items[0]!.id);
        expect(h.runCommand).toHaveBeenCalledTimes(commands);
      } finally {
        h.service.dispose();
      }
    }
  );

  it.each(["batch", "queued"] as const)(
    "reconciles partial %s success after a later command failure and history save rejection",
    async (scenario) => {
      const h = harness(async (args) =>
        args.includes("--cask")
          ? { success: false, status: 1, output: "" }
          : { success: true, status: 0, output: "" }
      );
      const cask = formula({
        id: "cask:other",
        token: "other",
        fullToken: "other",
        kind: "cask",
        formulaIdentity: undefined,
        tap: "homebrew/cask"
      });
      h.setState({ homebrewItems: [formula(), cask] });
      h.stats.mockRejectedValueOnce(new Error("fixture history failure"));
      h.refresh.mockImplementation(async () => {
        expect(h.lock.activeCommandCount).toBe(1);
        expect(h.state.homebrewUpdatedPendingRefreshItemIDs).toEqual(["formula:example"]);
        h.setState({
          homebrewItems: [{ ...formula(), installedVersion: version("2"), isOutdated: false }, cask]
        });
      });
      try {
        if (scenario === "batch") await h.service.performHomebrewUpdateAll();
        else {
          h.lock.beginRefresh(72);
          const pending = Promise.allSettled(
            h.state.homebrewItems.map((item) => h.service.performHomebrewUpdate(item.id))
          );
          h.lock.endRefresh(72);
          await h.service.processHomebrewUpdateQueue();
          expect((await pending).every((result) => result.status === "fulfilled")).toBe(true);
        }
        expect(h.refresh).toHaveBeenCalledOnce();
        expect(h.stats).toHaveBeenCalledWith([
          expect.objectContaining({ targetID: "formula:example" })
        ]);
        expect(h.failures).toHaveBeenCalledWith(
          expect.arrayContaining([expect.objectContaining({ entityID: cask.id })])
        );
        expect(h.state.homebrewBatchFailedItemIDs).toEqual([cask.id]);
        expect(h.state.lastRefreshNoticeMessage).toContain("could not be saved to history");
        expect(h.state.homebrewItems[0]!.installedVersion.raw).toBe("2");
        expect(h.state.homebrewItems[1]!.isOutdated).toBe(true);
        expect(h.lock.activeCommandCount).toBe(0);
        expect(h.runCommand).toHaveBeenCalledTimes(scenario === "batch" ? 3 : 2);
      } finally {
        h.service.dispose();
      }
    }
  );

  it.each(["single", "queued", "batch"] as const)(
    "retains the history notice and releases the reservation when %s reconciliation also rejects",
    async (scenario) => {
      const h = harness();
      h.stats.mockRejectedValueOnce(new Error("fixture history failure"));
      h.refresh.mockRejectedValueOnce(new Error("fixture refresh failure"));
      if (scenario === "queued")
        h.setState({
          homebrewItems: [
            formula(),
            formula({
              id: "cask:other",
              token: "other",
              fullToken: "other",
              kind: "cask",
              formulaIdentity: undefined,
              tap: "homebrew/cask"
            })
          ]
        });
      try {
        if (scenario === "batch")
          await expect(h.service.performHomebrewUpdateAll()).rejects.toThrow(
            "fixture refresh failure"
          );
        else {
          h.lock.beginRefresh(73);
          const pending = Promise.allSettled(
            h.state.homebrewItems.map((item) => h.service.performHomebrewUpdate(item.id))
          );
          h.lock.endRefresh(73);
          await h.service.processHomebrewUpdateQueue();
          expect(await pending).toEqual(
            h.state.homebrewItems.map(() => ({
              status: "rejected",
              reason: expect.objectContaining({ message: "fixture refresh failure" })
            }))
          );
        }
        expect(h.refresh).toHaveBeenCalledOnce();
        expect(h.state.lastRefreshNoticeMessage).toContain("could not be saved to history");
        expect(h.state.homebrewUpdatedPendingRefreshItemIDs).toEqual(
          h.state.homebrewItems.map((item) => item.id)
        );
        expect(h.state.homebrewBatchFailedItemIDs).toEqual([]);
        expect(h.lock.activeCommandCount).toBe(0);
        expect(h.state.homebrewOperation).toBeUndefined();
      } finally {
        h.service.dispose();
      }
    }
  );

  it("keeps queued work reserved until reconciliation removes a stale target after history failure", async () => {
    const h = harness();
    const removed = formula({
      id: "formula:removed",
      token: "removed",
      name: "Removed",
      formulaIdentity: { name: "removed", fullName: "removed", tap: "homebrew/core", oldNames: [] }
    });
    h.setState({ homebrewItems: [formula(), removed] });
    h.stats.mockRejectedValueOnce(new Error("fixture history failure"));
    let releaseRefresh!: () => void;
    const refreshGate = new Promise<void>((resolve) => {
      releaseRefresh = resolve;
    });
    h.refresh.mockImplementationOnce(async () => {
      await refreshGate;
      h.setState({
        homebrewItems: [{ ...formula(), installedVersion: version("2"), isOutdated: false }]
      });
    });
    const pending: Promise<unknown>[] = [h.service.performHomebrewUpdate("formula:example")];
    // Observe settlement independently from the gate so a timeout cannot release
    // work that resumes the assertions during teardown.
    const settled = Promise.allSettled(pending);
    try {
      await vi.waitFor(() => expect(h.refresh).toHaveBeenCalledOnce());
      pending.push(h.service.performHomebrewUpdate(removed.id));
      expect(h.state.homebrewQueuedItemIDs).toEqual([removed.id]);
      expect(h.lock.activeCommandCount).toBe(1);
      expect(h.runCommand).toHaveBeenCalledExactlyOnceWith(
        ["upgrade", "example"],
        expect.any(Function),
        expect.objectContaining({ approvedPackages: expect.any(Array) })
      );
      releaseRefresh();
      expect((await Promise.allSettled(pending)).map((result) => result.status)).toEqual([
        "fulfilled",
        "fulfilled"
      ]);
      expect(h.runCommand).toHaveBeenCalledOnce();
      expect(h.state.homebrewItems.map((item) => item.id)).toEqual(["formula:example"]);
      expect(h.state.homebrewQueuedItemIDs).toEqual([]);
      expect(h.lock.activeCommandCount).toBe(0);
      expect(h.state.lastRefreshNoticeMessage).toContain("could not be saved to history");
    } finally {
      releaseRefresh();
      await Promise.allSettled(pending);
      await settled;
      h.service.dispose();
    }
  });

  it.each([
    ["single", true, false, false],
    ["queued", true, false, false],
    ["single", false, false, false],
    ["queued", false, false, false],
    ["single", true, true, false],
    ["queued", true, true, false],
    ["single", true, true, true],
    ["queued", true, true, true]
  ] as const)(
    "preserves only confirmed same-version %s completion on cancellation (complete:%s, save rejection:%s, cleanup fault:%s)",
    async (scenario, completed, saveRejects, cleanupFault) => {
      const item = formula({
        id: "cask:example",
        kind: "cask",
        formulaIdentity: undefined,
        fullToken: "example",
        tap: "homebrew/cask",
        latestVersion: version("1.0")
      });
      const queuedEvent: ProfileStatsEvent = {
        id: "fixture-update-event",
        type: "appUpdate",
        targetID: "fixture-app",
        displayName: "Fixture",
        channel: "homebrew",
        occurredAt: "2026-10-16T12:00:00Z"
      };
      const h = harness(async (_args, onLine) => {
        onLine?.("Installing example");
        if (completed) {
          onLine?.("Cask example was successfully installed!");
          onLine?.("Cask example was successfully installed!");
        }
        return {
          success: false,
          status: 1,
          output: "",
          cancelled: true,
          failure: cleanupFault ? { kind: "cleanup", message: "fixture" } : undefined
        };
      });
      h.setState({ homebrewItems: [item] });
      if (saveRejects) h.stats.mockRejectedValueOnce(new Error("fixture persistence failure"));
      h.refresh.mockImplementation(async () => {
        expect(h.lock.activeCommandCount).toBe(1);
        expect(h.state.homebrewOperation?.phase).toBe("reconciling");
        expect(h.state.homebrewUpdatingItemIDs).toEqual([]);
        expect(h.state.homebrewQueuedItemIDs).toEqual([]);
        expect(h.state.homebrewBatchProgressByItemID).toEqual({});
        expect(h.state.homebrewUpdatedPendingRefreshItemIDs).toEqual(completed ? [item.id] : []);
        expect(h.stats).toHaveBeenCalledTimes(completed ? 1 : 0);
      });
      if (scenario === "single") await h.service.performHomebrewUpdate(item.id);
      else {
        h.lock.beginRefresh(37);
        const pending = h.service.performHomebrewItemUpdate(item, {
          profileStatsEvent: queuedEvent
        });
        try {
          expect(h.runCommand).not.toHaveBeenCalled();
          h.lock.endRefresh(37);
          await h.service.processHomebrewUpdateQueue();
        } finally {
          await pending;
        }
      }
      if (completed)
        expect(h.stats).toHaveBeenCalledWith([
          scenario === "queued"
            ? queuedEvent
            : expect.objectContaining({ type: "homebrewUpdate", targetID: item.id })
        ]);
      expect(h.runCommand).toHaveBeenCalledOnce();
      expect(h.refresh).toHaveBeenCalledOnce();
      expect(h.failure).not.toHaveBeenCalled();
      expect(h.failures).not.toHaveBeenCalled();
      expect(h.state.homebrewBatchFailedItemIDs).toEqual([]);
      expect(h.state.homebrewOperation).toBeUndefined();
      expect(h.lock.activeCommandCount).toBe(0);
      if (saveRejects)
        expect(h.state.lastRefreshNoticeMessage).toContain("could not be saved to history");
      expect(h.state.refreshErrorMessage).toBeUndefined();
    }
  );

  it.each([
    ["batch", false],
    ["queued", false],
    ["batch", true],
    ["queued", true]
  ] as const)(
    "reconciles %s cancellation despite history persistence rejection (cleanup fault: %s)",
    async (scenario, cleanupFault) => {
      const h = harness(async (args) =>
        args.includes("--cask")
          ? {
              success: false,
              status: 1,
              output: "",
              cancelled: true,
              failure: cleanupFault ? { kind: "cleanup", message: "fixture" } : undefined
            }
          : { success: true, status: 0, output: "" }
      );
      h.setState({
        homebrewItems: [
          formula(),
          formula({
            id: "cask:other",
            kind: "cask",
            token: "other",
            fullToken: "other",
            formulaIdentity: undefined,
            tap: "homebrew/cask"
          })
        ]
      });
      h.stats.mockRejectedValueOnce(new Error("fixture persistence failure"));
      h.refresh.mockImplementation(async () => {
        expect(h.lock.activeCommandCount).toBe(1);
        expect(h.state.isRunningHomebrewMaintenance).toBe(false);
        expect(h.state.homebrewUpdatingItemIDs).toEqual([]);
        expect(h.state.homebrewQueuedItemIDs).toEqual([]);
        expect(h.state.homebrewBatchProgressByItemID).toEqual({});
        expect(h.state.homebrewUpdatedPendingRefreshItemIDs).toEqual(["formula:example"]);
        expect(h.state.homebrewOperation?.phase).toBe("reconciling");
      });
      if (scenario === "batch") await h.service.performHomebrewUpdateAll();
      else {
        h.lock.beginRefresh(29);
        const pending = h.state.homebrewItems.map((item) =>
          h.service.performHomebrewUpdate(item.id)
        );
        try {
          h.lock.endRefresh(29);
          await h.service.processHomebrewUpdateQueue();
        } finally {
          await Promise.all(pending);
        }
      }
      expect(h.stats).toHaveBeenCalledOnce();
      expect(h.refresh).toHaveBeenCalledOnce();
      expect(h.state.lastRefreshNoticeMessage).toContain("could not be saved to history");
      expect(h.state.refreshErrorMessage).toBeUndefined();
      expect(h.failure).not.toHaveBeenCalled();
      expect(h.failures).not.toHaveBeenCalled();
      expect(h.state.homebrewBatchFailedItemIDs).toEqual([]);
      expect(h.state.homebrewOperation).toBeUndefined();
      expect(h.lock.activeCommandCount).toBe(0);
    }
  );

  it.each(["formula", "cask"] as const)(
    "limits %s running targets to the actual command kind when installed tokens collide",
    async (kind) => {
      const h = harness(async () => {
        expect(h.state.homebrewOperation).toMatchObject({
          phase: "running",
          itemIDs: [`${kind}:example`],
          appIDs: kind === "cask" ? ["fixture-app"] : []
        });
        return { success: false, status: 1, output: "", cancelled: true };
      });
      h.setState({
        homebrewItems: [
          formula(),
          formula({
            id: "cask:example",
            kind: "cask",
            formulaIdentity: undefined,
            fullToken: "example",
            tap: "homebrew/cask",
            appID: "fixture-app"
          })
        ]
      });
      await h.service.performHomebrewUpdate(`${kind}:example`);
      expect(h.runCommand).toHaveBeenCalledOnce();
    }
  );

  it.each(["batch", "queued"] as const)(
    "preserves prior formula success and explicit cask completion when a later %s step is cancelled",
    async (scenario) => {
      const h = harness(async (args, onLine) => {
        if (args.includes("--cask")) {
          onLine?.("Cask completed was successfully installed!");
          onLine?.("Installing pending");
          return { success: false, status: 1, output: "", cancelled: true };
        }
        return { success: true, status: 0, output: "" };
      });
      const cask = (token: string) =>
        formula({
          id: `cask:${token}`,
          kind: "cask",
          token,
          fullToken: token,
          formulaIdentity: undefined,
          tap: "homebrew/cask"
        });
      h.setState({ homebrewItems: [formula(), cask("completed"), cask("pending")] });
      h.refresh.mockImplementation(async () => {
        expect(h.lock.activeCommandCount).toBe(1);
        expect(h.state.homebrewUpdatedPendingRefreshItemIDs).toEqual([
          "formula:example",
          "cask:completed"
        ]);
        expect(h.stats).toHaveBeenCalledOnce();
        expect(h.stats).toHaveBeenCalledWith([
          expect.objectContaining({ targetID: "formula:example" }),
          expect.objectContaining({ targetID: "cask:completed" })
        ]);
        expect(h.state.homebrewUpdatingItemIDs).toEqual([]);
        expect(h.state.homebrewBatchProgressByItemID).toEqual({});
      });
      if (scenario === "batch") await h.service.performHomebrewUpdateAll();
      else {
        h.lock.beginRefresh(19);
        const pending = h.state.homebrewItems.map((item) =>
          h.service.performHomebrewUpdate(item.id)
        );
        try {
          h.lock.endRefresh(19);
          await h.service.processHomebrewUpdateQueue();
        } finally {
          await Promise.all(pending);
        }
      }
      expect(h.refresh).toHaveBeenCalledOnce();
      expect(h.failure).not.toHaveBeenCalled();
      expect(h.failures).not.toHaveBeenCalled();
      expect(h.state.homebrewBatchFailedItemIDs).toEqual([]);
      expect(h.state.refreshErrorMessage).toBeUndefined();
      expect(h.state.homebrewOperation).toBeUndefined();
      expect(h.lock.activeCommandCount).toBe(0);
    }
  );

  it.each(["single", "batch", "queued", "install", "uninstall"] as const)(
    "reconciles cancelled %s without failure UI/history while holding the reservation",
    async (scenario) => {
      const cancelled = {
        success: false,
        status: 1,
        output: "sudo fixture rejected",
        cancelled: true
      };
      const h = harness(async (args) =>
        args[0] === "update" ? { success: true, status: 0, output: "" } : cancelled
      );
      const cask: HomebrewManagedItem = {
        id: "cask:fixture",
        kind: "cask",
        token: "fixture",
        fullToken: "fixture",
        tap: "homebrew/cask",
        name: "Fixture",
        installedVersion: version("1"),
        isOutdated: true
      };
      const other = { ...cask, id: "cask:other", token: "other", fullToken: "other" };
      h.setState({ homebrewItems: [cask, other] });
      h.refresh.mockImplementation(async () => {
        expect(h.lock.activeCommandCount).toBe(1);
        expect(h.state.homebrewOperation?.phase).toBe("reconciling");
      });
      if (scenario === "single") await h.service.performHomebrewUpdate(cask.id);
      if (scenario === "batch") await h.service.performHomebrewUpdateAll();
      if (scenario === "queued") {
        h.lock.beginRefresh(9);
        const pending = [
          h.service.performHomebrewUpdate(cask.id),
          h.service.performHomebrewUpdate(other.id)
        ];
        try {
          h.lock.endRefresh(9);
          await h.service.processHomebrewUpdateQueue();
        } finally {
          await Promise.all(pending);
        }
      }
      if (scenario === "install")
        await h.service.installHomebrewItem({
          id: "cask:fixture",
          kind: "cask",
          token: "fixture",
          displayName: "Fixture",
          version: version("2")
        });
      if (scenario === "uninstall") await h.service.uninstallHomebrewItem(cask.id);
      expect(h.failure).not.toHaveBeenCalled();
      expect(h.failures).not.toHaveBeenCalled();
      expect(h.stats).not.toHaveBeenCalled();
      expect(h.refresh).toHaveBeenCalledOnce();
      expect(h.state.refreshErrorMessage).toBeUndefined();
      expect(h.state.homebrewBatchFailedItemIDs).toEqual([]);
      expect(h.state.homebrewDiscoverFailedItemIDs).toEqual([]);
      expect(h.state.homebrewUpdatingItemIDs).toEqual([]);
      expect(h.state.homebrewDiscoverInstallingItemIDs).toEqual([]);
      expect(h.state.homebrewUninstallingItemIDs).toEqual([]);
      expect(h.state.homebrewOperation).toBeUndefined();
      expect(h.lock.activeCommandCount).toBe(0);
    }
  );

  it("queues during refresh and verifies fresh installed identity before execution", async () => {
    const h = harness();
    h.lock.beginRefresh(1);
    const pending = h.service.performHomebrewUpdate("formula:example");
    try {
      expect(h.state.homebrewQueuedItemIDs).toEqual(["formula:example"]);
      expect(h.runCommand).not.toHaveBeenCalled();
      h.setState({
        homebrewItems: [
          formula({
            token: "different",
            formulaIdentity: {
              name: "different",
              fullName: "different",
              tap: "homebrew/core",
              oldNames: []
            }
          })
        ]
      });
    } finally {
      h.lock.endRefresh(1);
      await h.service.processHomebrewUpdateQueue();
      await pending;
    }
    expect(h.runCommand).not.toHaveBeenCalled();
    expect(h.state.homebrewUpdatingItemIDs).toEqual([]);
  });

  it("reports streamed progress and completes before refresh", async () => {
    let finish!: (result: CommandResult) => void;
    const commandGate = new Promise<CommandResult>((resolve) => {
      finish = resolve;
    });
    const h = harness(async (_args, onLine) => {
      onLine?.("Downloading example");
      return commandGate;
    });
    const pending = h.service.performHomebrewUpdate("formula:example");
    try {
      await vi.waitFor(() => expect(h.runCommand).toHaveBeenCalled());
      expect(h.state.homebrewBatchProgressByItemID["formula:example"]).toBeGreaterThan(0);
    } finally {
      finish({ success: true, status: 0, output: "" });
      await pending;
    }
    expect(h.runCommand).toHaveBeenCalledWith(
      ["upgrade", "example"],
      expect.any(Function),
      expect.objectContaining({ approvedPackages: expect.any(Array) })
    );
    expect(h.state.homebrewUpdatedPendingRefreshItemIDs).toEqual(["formula:example"]);
    expect(h.stats).toHaveBeenCalledTimes(1);
    expect(h.refresh).toHaveBeenCalledTimes(1);
    expect(h.events).toEqual(["commandStarted", "outputLine", "commandFinished"]);
  });

  it("records a failed update and keeps its transient failure state through refresh", async () => {
    vi.useFakeTimers();
    try {
      const h = harness(async () => ({ success: false, status: 1, output: "failed" }));
      await h.service.performHomebrewUpdate("formula:example");
      expect(h.failure).toHaveBeenCalledWith(
        "formula:example",
        "update",
        expect.objectContaining({ success: false })
      );
      expect(h.state.homebrewBatchFailedItemIDs).toEqual(["formula:example"]);
      expect(h.state.refreshErrorMessage).toBe("Homebrew update failed for Example.");
      expect(h.stats).not.toHaveBeenCalled();
      expect(h.refresh).toHaveBeenCalledTimes(1);
    } finally {
      vi.clearAllTimers();
      vi.useRealTimers();
    }
  });
});

describe("single Homebrew completion followed by command failure", () => {
  it.each([
    ["formula", "single", true, true],
    ["cask", "single", false, true],
    ["formula", "queued", false, true],
    ["cask", "queued", true, true],
    ["formula", "single", true, false],
    ["cask", "queued", false, false]
  ] as const)(
    "preserves only proven %s completion (%s, streamed %s, completed %s)",
    async (kind, scenario, streamed, completed) => {
      const item = formula({
        id: `${kind}:example`,
        kind,
        latestVersion: version("1.0"),
        ...(kind === "cask"
          ? { formulaIdentity: undefined, fullToken: "example", tap: "homebrew/cask" }
          : {})
      });
      const completion =
        kind === "cask"
          ? "example was successfully upgraded."
          : "🍺  /opt/homebrew/Cellar/example/1.0: 10 files, 1MB";
      const cleanup =
        !completed && kind === "cask" ? "==> Purging files for version 2 of Cask example\n" : "";
      const output = `${completed ? completion + "\n" : cleanup}Error: later step failed`;
      const result: CommandResult = {
        success: false,
        status: 1,
        output: streamed ? "" : output.replaceAll("\n", "\r")
      };
      const h = harness(async (_args, onLine) => {
        if (streamed) output.split("\n").forEach((line) => onLine?.(line));
        return result;
      });
      h.setState({ homebrewItems: [item] });
      try {
        if (scenario === "queued") h.lock.beginRefresh(18);
        const pending = h.service.performHomebrewUpdate(item.id);
        if (scenario === "queued") {
          expect(h.runCommand).not.toHaveBeenCalled();
          h.lock.endRefresh(18);
          await h.service.processHomebrewUpdateQueue();
        }
        await pending;
        expect(h.runCommand).toHaveBeenCalledOnce();
        expect(h.stats).toHaveBeenCalledTimes(completed ? 1 : 0);
        expect(h.failure).toHaveBeenCalledWith(
          completed ? "homebrew:maintenance" : item.id,
          "update",
          expect.objectContaining({ status: 1 })
        );
        expect(h.state.homebrewBatchFailedItemIDs).toEqual(completed ? [] : [item.id]);
        expect(h.state.homebrewUpdatedPendingRefreshItemIDs).toEqual(completed ? [item.id] : []);
        expect(h.refresh).toHaveBeenCalledOnce();
        expect(h.lock.activeCommandCount).toBe(0);
      } finally {
        h.service.dispose();
      }
    }
  );

  it.each(["history", "refresh", "both"] as const)(
    "still settles confirmed completion when %s bookkeeping fails",
    async (failure) => {
      const h = harness(async () => ({
        success: false,
        status: 1,
        output: "🍺  /opt/homebrew/Cellar/example/1.0: 10 files, 1MB\nError: cleanup failed"
      }));
      if (failure !== "refresh")
        h.stats.mockRejectedValue(new Error("fixture history unavailable"));
      if (failure !== "history")
        h.refresh.mockRejectedValue(new Error("fixture refresh unavailable"));
      try {
        const pending = h.service.performHomebrewUpdate("formula:example");
        if (failure === "history") await pending;
        else await expect(pending).rejects.toThrow("fixture refresh unavailable");
        expect(h.stats).toHaveBeenCalledOnce();
        expect(h.refresh).toHaveBeenCalledOnce();
        expect(h.state.homebrewUpdatedPendingRefreshItemIDs).toEqual(["formula:example"]);
        expect(h.state.homebrewBatchFailedItemIDs).toEqual([]);
        expect(h.state.homebrewUpdatingItemIDs).toEqual([]);
        expect(h.lock.activeCommandCount).toBe(0);
        if (failure !== "refresh")
          expect(h.state.lastRefreshNoticeMessage).toContain("could not be saved to history");
      } finally {
        h.service.dispose();
      }
    }
  );
});
