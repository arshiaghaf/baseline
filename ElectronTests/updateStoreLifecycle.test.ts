// SPDX-FileCopyrightText: 2026 Arshia Ghaf
// SPDX-License-Identifier: GPL-3.0-only

import { mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  appProviderFingerprint,
  startIndependentSparkleLookups
} from "../src/main/appUpdateLookupService";
import type { SparkleAppcastClient } from "../src/main/sparkleAppcastClient";
import type { AppStoreLookupClient } from "../src/main/appStoreLookupClient";
import { SnapshotPersistence } from "../src/main/persistence";
import { UpdateStore } from "../src/main/updateStore";
import {
  defaultPersistedSnapshot,
  emptyHomebrewCaskIndex,
  emptyHomebrewFormulaIndex,
  type AppRecord,
  type SelfUpdateRecord
} from "../src/shared/domain";
import { version } from "../src/shared/version";

const directories: string[] = [];

afterEach(async () => {
  vi.useRealTimers();
  await Promise.all(
    directories.splice(0).map((directory) => rm(directory, { force: true, recursive: true }))
  );
});

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason: Error) => void;
  const promise = new Promise<T>((yes, no) => {
    resolve = yes;
    reject = no;
  });
  return { promise, resolve, reject };
}

function app(localVersion: string): AppRecord {
  return {
    id: "/fixture/Utility.app",
    bundlePath: "/fixture/Utility.app",
    displayName: "Utility",
    localVersion: version(localVersion),
    sourceHint: "unknown"
  };
}

async function makeStore(
  clients: ConstructorParameters<typeof UpdateStore>[0]["clients"] = {},
  commands: Pick<
    ConstructorParameters<typeof UpdateStore>[0],
    "runBrewCommand" | "runMasCommand"
  > = {},
  options: Partial<
    Pick<
      ConstructorParameters<typeof UpdateStore>[0],
      "persistence" | "profileStatsIntegrity" | "persisted" | "currentAppVersion"
    >
  > = {}
) {
  const directory = await mkdtemp(path.join(os.tmpdir(), "baseline-store-lifecycle-"));
  directories.push(directory);
  return new UpdateStore({
    persistence: new SnapshotPersistence(directory),
    persisted: defaultPersistedSnapshot(),
    openExternalURL: async () => false,
    openAppBundle: async () => undefined,
    profileStatsIntegrity: {
      verifyOrInitialize: async (stats) => stats,
      seal: async (stats) => stats
    },
    runBrewCommand: async () => ({ success: true, status: 0, output: "" }),
    runMasCommand: async () => ({ success: true, status: 0, output: "" }),
    ...commands,
    ...options,
    clients: {
      scanner: { scanApplications: async () => [] },
      appStore: { lookupOutcome: async () => ({ type: "completed" }) },
      sparkle: { lookupOutcome: async () => ({ type: "completed" }) },
      homebrew: {
        fetchIndex: async () => emptyHomebrewCaskIndex,
        lookupUpdate: () => undefined,
        searchCasks: () => []
      },
      homebrewFormula: {
        fetchIndex: async () => emptyHomebrewFormulaIndex,
        searchFormulae: () => []
      },
      homebrewInventory: {
        fetchInventory: async () => ({
          items: [],
          outdatedDetectionSucceeded: true,
          outdatedDetectionSucceededByKind: { formula: true, cask: true }
        })
      },
      selfUpdate: {
        lookup: async (currentVersion, checkedAt) => ({
          available: false,
          currentVersion,
          checkedAt
        })
      },
      ...clients
    }
  });
}

describe("update store lifecycle boundaries", () => {
  it.each(["known", "discovery"] as const)(
    "overlaps %s App Store checks with Homebrew but waits for both before completing Refresh",
    async (mode) => {
      const application = { ...app("1"), bundleIdentifier: "org.example.utility" };
      const identity = { productID: 123, platform: "mac" as const, storefront: "us" };
      const brew = deferred<ReturnType<typeof emptyInventory>>();
      const apple = deferred<void>();
      const checkedAt = new Date().toISOString();
      const outcome = {
        type: "completed" as const,
        providerFound: true,
        identity,
        checkedAt,
        value: { remoteVersion: version("2"), appStoreItemID: 123 }
      };
      const lookupOutcomes = vi.fn<AppStoreLookupClient["lookupOutcomes"]>(async (_, options) => {
        options?.onOutcome?.(0, outcome);
        // Streaming the answer does not yet mean the entire batch has drained.
        await apple.promise;
        return [outcome];
      });
      const fallback = vi.fn<AppStoreLookupClient["lookupOutcome"]>(async () => ({
        type: "completed"
      }));
      function emptyInventory() {
        return {
          items: [],
          outdatedDetectionSucceeded: true,
          outdatedDetectionSucceededByKind: { formula: true, cask: true }
        };
      }
      const directory = await mkdtemp(path.join(os.tmpdir(), "baseline-overlap-save-"));
      directories.push(directory);
      const persistence = new SnapshotPersistence(directory);
      const save = vi.spyOn(persistence, "save");
      const store = await makeStore(
        {
          scanner: { scanApplications: async () => [application] },
          appStore: { lookupOutcome: fallback, lookupOutcomes },
          homebrewInventory: { fetchInventory: () => brew.promise }
        },
        {},
        {
          persistence,
          persisted: {
            ...defaultPersistedSnapshot(),
            apps: [application],
            appProviderChecks:
              mode === "known"
                ? {
                    [application.id]: {
                      storefront: "us",
                      fingerprint: appProviderFingerprint(application),
                      appStoreIdentity: identity,
                      source: "appStore",
                      status: "checked",
                      discoveryCheckedAt: checkedAt
                    }
                  }
                : {}
          }
        }
      );
      const refresh = store.refresh(false);
      try {
        await vi.waitFor(() => expect(lookupOutcomes).toHaveBeenCalledOnce());
        expect(lookupOutcomes.mock.calls[0]?.[0]).toEqual([
          {
            bundleIdentifier: application.bundleIdentifier,
            identity: mode === "known" ? identity : undefined,
            localVersion: version("1"),
            platform: "mac"
          }
        ]);
        expect(lookupOutcomes.mock.calls[0]?.[1]?.force).toBe(true);
        expect(store.getSnapshot().updates).toEqual([]);
        expect(store.getSnapshot().isRefreshing).toBe(true);
        expect(save).not.toHaveBeenCalled();
        brew.resolve(emptyInventory());
        await vi.waitFor(() => expect(store.getSnapshot().updates).toHaveLength(1));
        expect(store.getSnapshot().isRefreshing).toBe(true);
        expect(save).not.toHaveBeenCalled();
        apple.resolve();
        await refresh;
        expect(store.getSnapshot().isRefreshing).toBe(false);
        expect(save).toHaveBeenCalledOnce();
        expect(save.mock.calls[0]?.[0].updates).toEqual(store.getSnapshot().updates);
        expect(lookupOutcomes).toHaveBeenCalledOnce();
        expect(fallback).not.toHaveBeenCalled();
      } finally {
        brew.resolve(emptyInventory());
        apple.resolve();
        await refresh;
        await store.prepareToQuit();
      }
    }
  );

  it("overlaps only Apple-independent Sparkle feeds and shares the four-slot limit", async () => {
    const checkedAt = new Date().toISOString();
    const feeds = Array.from({ length: 9 }, (_, i) => ({
      ...app("1"),
      id: `/fixture/Utility${i}.app`,
      bundlePath: `/fixture/Utility${i}.app`,
      bundleIdentifier: `org.example.utility${i}`,
      sparkleFeedURL: `https://example.org/${i}/appcast.xml`
    }));
    const identity = { productID: 123, platform: "mac" as const, storefront: "us" };
    const appProviderChecks = Object.fromEntries(
      feeds.slice(0, 8).map((application, i) => [
        application.id,
        {
          storefront: "us",
          fingerprint: appProviderFingerprint(application),
          status: "checked" as const,
          discoveryCheckedAt: checkedAt,
          ...(i === 6
            ? { source: "appStore" as const, appStoreIdentity: identity }
            : i === 7
              ? { source: "homebrew" as const }
              : { source: "sparkle" as const, sparkleFeedURL: application.sparkleFeedURL })
        }
      ])
    );
    const inventory = {
      items: [],
      outdatedDetectionSucceeded: true,
      outdatedDetectionSucceededByKind: { formula: true, cask: true }
    };
    const brew = deferred<typeof inventory>();
    const sparkle = deferred<void>();
    const lookupOutcomes = vi.fn<AppStoreLookupClient["lookupOutcomes"]>(async (requests) =>
      requests.map((request) => ({
        type: "completed",
        ...(request.bundleIdentifier.endsWith("8")
          ? { providerFound: false }
          : { providerFound: true, value: { remoteVersion: version("4"), appStoreItemID: 123 } })
      }))
    );
    let active = 0;
    let peak = 0;
    const lookupSparkle = vi.fn<SparkleAppcastClient["lookupOutcome"]>(async () => {
      active++;
      peak = Math.max(active, peak);
      try {
        await sparkle.promise;
        return {
          type: "completed" as const,
          value: { remoteVersion: version("3"), remoteBuildVersion: version("300") }
        };
      } finally {
        active--;
      }
    });
    const store = await makeStore(
      {
        scanner: { scanApplications: async () => feeds },
        appStore: {
          lookupOutcomes,
          lookupOutcome: async () => ({ type: "completed" })
        },
        sparkle: { lookupOutcome: lookupSparkle },
        homebrewInventory: { fetchInventory: () => brew.promise }
      },
      {},
      { persisted: { ...defaultPersistedSnapshot(), apps: feeds, appProviderChecks } }
    );
    const refresh = store.refresh(false);
    try {
      await vi.waitFor(() => expect(lookupSparkle).toHaveBeenCalledTimes(4));
      expect(lookupSparkle.mock.calls).toEqual(
        feeds
          .slice(0, 4)
          .map((record) => [
            record.sparkleFeedURL,
            record.localVersion,
            undefined,
            expect.objectContaining({ force: true })
          ])
      );
      expect(lookupOutcomes).toHaveBeenCalledOnce();
      expect(store.getSnapshot().updates).toEqual([]);
      brew.resolve(inventory);
      await vi.waitFor(() => expect(lookupOutcomes).toHaveBeenCalledTimes(2));
      expect(lookupSparkle).toHaveBeenCalledTimes(4);
      expect(store.getSnapshot().isRefreshing).toBe(true);
      sparkle.resolve();
      await refresh;
      expect(peak).toBe(4);
      expect(lookupSparkle.mock.calls.map(([feed]) => feed).sort()).toEqual(
        [...feeds.slice(0, 6), feeds[8]!].map((record) => record.sparkleFeedURL).sort()
      );
      const updates = store.getSnapshot().updates;
      expect(updates).toHaveLength(9);
      expect(
        updates.filter((record) => record.source === "appStore").map((record) => record.appID)
      ).toEqual([feeds[6]!.id, feeds[7]!.id]);
      expect(store.getSnapshot().isRefreshing).toBe(false);
    } finally {
      brew.resolve(inventory);
      sparkle.resolve();
      await refresh;
      await store.prepareToQuit();
    }
  });

  it("does not publish early Sparkle results when Homebrew reconciliation fails", async () => {
    const application = { ...app("1"), sparkleFeedURL: "https://example.org/appcast.xml" };
    const catalogue = deferred<typeof emptyHomebrewCaskIndex>();
    const lookupOutcome = vi.fn<SparkleAppcastClient["lookupOutcome"]>(async () => ({
      type: "completed",
      value: { remoteVersion: version("3"), remoteBuildVersion: version("300") }
    }));
    const store = await makeStore({
      scanner: { scanApplications: async () => [application] },
      homebrew: {
        fetchIndex: () => catalogue.promise,
        lookupUpdate: () => undefined,
        searchCasks: () => []
      },
      sparkle: { lookupOutcome }
    });
    const refresh = store.refresh(false);
    try {
      await vi.waitFor(() => expect(lookupOutcome).toHaveBeenCalledOnce());
      catalogue.reject(new Error("Fixture catalogue failure"));
      await refresh;
      expect(store.getSnapshot()).toMatchObject({
        updates: [],
        refreshCheckFailed: true,
        refreshErrorMessage: "Fixture catalogue failure",
        isRefreshing: false
      });
      expect(store.getSnapshot().lastRefreshDate).toBeUndefined();
    } finally {
      catalogue.resolve(emptyHomebrewCaskIndex);
      await refresh;
      await store.prepareToQuit();
    }
  });

  it("does not dispatch queued early Sparkle checks after cancellation", async () => {
    const signal = new AbortController();
    const feeds = Array.from({ length: 8 }, (_, i) => ({
      ...app("1"),
      id: `/fixture/Utility${i}.app`,
      sparkleFeedURL: `https://example.org/${i}/appcast.xml`
    }));
    const gate = deferred<void>();
    const lookupOutcome = vi.fn(async () => {
      await gate.promise;
      return { type: "completed" as const };
    });
    const prepared = startIndependentSparkleLookups(
      { sparkle: { lookupOutcome }, appStore: { lookupOutcome } },
      {
        apps: feeds,
        now: new Date().toISOString(),
        signal: signal.signal,
        force: true,
        isSelfApp: () => false
      }
    );
    expect(lookupOutcome).toHaveBeenCalledTimes(4);
    signal.abort();
    gate.resolve();
    await prepared?.drained;
    expect(lookupOutcome).toHaveBeenCalledTimes(4);
  });

  it.each(["Homebrew", "mas"] as const)(
    "continues checking apps and schedules automatic refresh after a rejected %s startup probe",
    async (tool) => {
      vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
      const scanApplications = vi.fn(async () => [app("1")]);
      const failure = new Error("Synthetic probe failure");
      const fail = async () => {
        throw failure;
      };
      const store = await makeStore(
        { scanner: { scanApplications } },
        tool === "Homebrew" ? { runBrewCommand: fail } : { runMasCommand: fail },
        { persisted: { ...defaultPersistedSnapshot(), refreshIntervalMinutes: 5 } }
      );
      try {
        await expect(store.start()).rejects.toBe(failure);
        await vi.waitFor(() => {
          expect(store.getSnapshot().apps).toEqual([app("1")]);
          expect(store.getSnapshot().isRefreshing).toBe(false);
        });
        expect(scanApplications).toHaveBeenCalledTimes(1);
        await vi.advanceTimersByTimeAsync(5 * 60 * 1000);
        await vi.waitFor(() => {
          expect(scanApplications).toHaveBeenCalledTimes(2);
          expect(store.getSnapshot().isRefreshing).toBe(false);
        });
      } finally {
        await store.prepareToQuit();
      }
    }
  );

  it("starts app refresh after Homebrew settles while mas is still pending", async () => {
    const brew = deferred<{ success: boolean; status: number; output: string }>();
    const mas = deferred<{ success: boolean; status: number; output: string }>();
    const scanApplications = vi.fn(async () => [app("1")]);
    const store = await makeStore(
      { scanner: { scanApplications } },
      { runBrewCommand: () => brew.promise, runMasCommand: () => mas.promise }
    );
    const result = { success: true, status: 0, output: "" };
    const starting = store.start();
    const duplicateStart = store.start();
    try {
      expect(scanApplications).not.toHaveBeenCalled();
      brew.resolve(result);
      await vi.waitFor(() => {
        expect(store.getSnapshot().apps).toEqual([app("1")]);
        expect(store.getSnapshot().isRefreshing).toBe(false);
      });
      expect(store.getSnapshot().masAvailability).toBe("unknown");
      mas.resolve(result);
      await Promise.all([starting, duplicateStart]);
      expect(store.getSnapshot().masAvailability).toBe("available");
      expect(scanApplications).toHaveBeenCalledOnce();
    } finally {
      brew.resolve(result);
      mas.resolve(result);
      await Promise.all([starting, duplicateStart]);
      await store.prepareToQuit();
    }
  });

  it("does not let a slow mas probe block app checks or schedule work after quitting", async () => {
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
    const mas = deferred<{ success: boolean; status: number; output: string }>();
    const scanApplications = vi.fn(async () => []);
    const store = await makeStore(
      { scanner: { scanApplications } },
      { runMasCommand: () => mas.promise }
    );
    const starting = store.start();
    const result = { success: true, status: 0, output: "" };
    let quitting: Promise<boolean> | undefined;
    try {
      await vi.waitFor(() => {
        expect(scanApplications).toHaveBeenCalledOnce();
        expect(store.getSnapshot().isRefreshing).toBe(false);
      });
      expect(store.getSnapshot().masAvailability).toBe("unknown");
      quitting = store.prepareToQuit();
      mas.resolve(result);
      await starting;
      await expect(quitting).resolves.toBe(true);
      await vi.advanceTimersByTimeAsync(2 * 60 * 60 * 1000);
      expect(scanApplications).toHaveBeenCalledOnce();
    } finally {
      mas.resolve(result);
      await starting;
      await (quitting ?? store.prepareToQuit());
    }
  });

  it("preserves the quit reservation while the startup Homebrew probe is running", async () => {
    const brew = deferred<{ success: boolean; status: number; output: string }>();
    const runBrewCommand = vi.fn(() => brew.promise);
    const scanApplications = vi.fn(async () => []);
    const store = await makeStore({ scanner: { scanApplications } }, { runBrewCommand });
    const starting = store.start();
    const result = { success: true, status: 0, output: "" };
    try {
      await vi.waitFor(() => expect(runBrewCommand).toHaveBeenCalledOnce());
      await expect(store.prepareToQuit()).resolves.toBe(false);
      expect(scanApplications).not.toHaveBeenCalled();
    } finally {
      brew.resolve(result);
      await starting;
      await store.prepareToQuit();
    }
  });

  it.each(["startup", "timer"])(
    "owns persistent %s refresh failures while preserving foreground and quit rejection, then recovers",
    async (entry) => {
      vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
      const directory = await mkdtemp(path.join(os.tmpdir(), "baseline-background-save-"));
      directories.push(directory);
      const persistence = new SnapshotPersistence(directory);
      const failure = new Error("Synthetic ENOSPC");
      let failing = entry === "startup";
      const save = vi.spyOn(persistence, "save").mockImplementation(async () => {
        if (failing) throw failure;
      });
      const scanApplications = vi.fn(async () => []);
      const store = await makeStore(
        { scanner: { scanApplications } },
        {},
        {
          persistence,
          persisted: {
            ...defaultPersistedSnapshot(),
            autoRefreshEnabled: true,
            refreshIntervalMinutes: entry === "startup" ? 5 : 60
          }
        }
      );
      const unhandled: unknown[] = [];
      const onUnhandled = (error: unknown) => {
        unhandled.push(error);
      };
      process.on("unhandledRejection", onUnhandled);
      try {
        if (entry === "startup") await store.start();
        else {
          // Install the timer through the public preference path before writes fail.
          await store.updatePreferences({ refreshIntervalMinutes: 5, autoRefreshEnabled: true });
          failing = true;
          save.mockClear();
          await vi.advanceTimersByTimeAsync(5 * 60 * 1000);
        }
        await vi.waitFor(() => {
          expect(save).toHaveBeenCalledTimes(2);
          expect(store.getSnapshot().isRefreshing).toBe(false);
        });
        await new Promise((resolve) => setImmediate(resolve));
        expect(unhandled).toEqual([]);
        expect(store.getSnapshot()).toMatchObject({
          refreshCheckFailed: true,
          refreshErrorMessage: failure.message
        });
        await expect(store.refresh(false)).rejects.toBe(failure);
        // A background error handler must never turn a failed durable quit into success.
        await expect(store.prepareToQuit()).rejects.toBe(failure);
        failing = false;
        const scans = scanApplications.mock.calls.length;
        await vi.advanceTimersByTimeAsync(5 * 60 * 1000);
        await vi.waitFor(() => {
          expect(scanApplications).toHaveBeenCalledTimes(scans + 1);
          expect(store.getSnapshot().isRefreshing).toBe(false);
        });
        expect(store.getSnapshot().refreshErrorMessage).toBeUndefined();
        expect(store.getSnapshot().refreshCheckFailed).toBe(false);
        expect(unhandled).toEqual([]);
        expect(await store.prepareToQuit()).toBe(true);
      } finally {
        failing = false;
        await store.prepareToQuit();
        process.removeListener("unhandledRejection", onUnhandled);
        save.mockRestore();
      }
    }
  );

  it.each(["refresh", "add directory", "remove directory", "cancelled cleanup"])(
    "preserves outstanding source-search strength when superseded by %s",
    async (replacement) => {
      const oldScan = deferred<AppRecord[]>();
      const record = {
        ...app("1"),
        bundleIdentifier: "com.example.utility",
        sparkleFeedURL: "https://example.test/appcast.xml"
      };
      const now = new Date().toISOString();
      const scanApplications = vi
        .fn<() => Promise<AppRecord[]>>()
        .mockImplementationOnce(() => oldScan.promise)
        .mockResolvedValue([record]);
      const lookupOutcome = vi.fn(async () => ({ type: "completed" as const }));
      const sparkleLookup = vi.fn(async () => ({ type: "completed" as const }));
      const store = await makeStore(
        {
          scanner: { scanApplications },
          appStore: { lookupOutcome },
          sparkle: { lookupOutcome: sparkleLookup }
        },
        {},
        {
          persisted: {
            ...defaultPersistedSnapshot(),
            additionalDirectories: ["/fixture/Extra"],
            appProviderChecks: {
              [record.id]: {
                fingerprint: appProviderFingerprint(record),
                storefront: "us",
                status: "checked",
                source: "sparkle",
                sparkleFeedURL: record.sparkleFeedURL,
                checkedAt: now,
                discoveryCheckedAt: now
              }
            }
          }
        }
      );
      if (replacement === "cancelled cleanup") await store.refreshToolStatus();
      const first = store.refresh(false, { forceAppDiscovery: true });
      const next = (async () => {
        if (replacement === "cancelled cleanup")
          await new Promise((resolve) => setImmediate(resolve));
        return replacement === "refresh"
          ? store.refresh(false)
          : replacement === "add directory"
            ? store.addDirectory("/fixture/Other")
            : replacement === "remove directory"
              ? store.removeDirectory("/fixture/Extra")
              : store.cleanUpHomebrew(async () => false);
      })();
      try {
        await next;
        expect(scanApplications).toHaveBeenCalledTimes(2);
        expect(lookupOutcome).toHaveBeenCalledExactlyOnceWith(
          record.bundleIdentifier,
          record.localVersion,
          expect.objectContaining({ force: true })
        );
        expect(sparkleLookup).toHaveBeenCalledWith(
          record.sparkleFeedURL,
          record.localVersion,
          undefined,
          expect.objectContaining({ force: true })
        );
        oldScan.resolve([record]);
        await first;

        // Completed requests must not make future folder scans force freshness
        // or rediscover a recently checked alternative forever.
        await store.refresh(false, { forceMetadata: false });
        expect(lookupOutcome).toHaveBeenCalledTimes(1);
        expect(sparkleLookup).toHaveBeenLastCalledWith(
          record.sparkleFeedURL,
          record.localVersion,
          undefined,
          expect.objectContaining({ force: false })
        );
      } finally {
        oldScan.resolve([]);
        await Promise.allSettled([first, next]);
        await store.prepareToQuit();
      }
    }
  );

  it.each(["explicit", "background"])(
    "keeps a newer %s self-update result when an older check completes last",
    async (newest) => {
      const results = [deferred<SelfUpdateRecord>(), deferred<SelfUpdateRecord>()];
      const lookup = vi.fn(() => results[lookup.mock.calls.length - 1]!.promise);
      const store = await makeStore({ selfUpdate: { lookup } }, {}, { currentAppVersion: "1" });
      const older = newest === "explicit" ? store.refresh(true) : store.checkForSelfUpdate();
      const newer = newest === "explicit" ? store.checkForSelfUpdate() : store.refresh(true);
      const available = {
        available: true,
        currentVersion: version("1"),
        latestVersion: version("2"),
        checkedAt: "2026-10-01T01:01:00.000Z"
      };
      try {
        expect(lookup).toHaveBeenCalledTimes(2);
        results[1]!.resolve(available);
        await newer;
        expect(store.getSnapshot().selfUpdate).toEqual(available);
        results[0]!.resolve({
          available: false,
          currentVersion: version("1"),
          checkedAt: "2026-10-01T01:00:00.000Z"
        });
        await older;
        expect(store.getSnapshot().selfUpdate).toEqual(available);
        // A genuinely later failure is still a new result, not stale success.
        lookup.mockResolvedValueOnce({ ...available, available: false });
        await store.checkForSelfUpdate();
        expect(store.getSnapshot().selfUpdate?.available).toBe(false);
      } finally {
        for (const result of results) result.resolve(available);
        await Promise.allSettled([older, newer]);
        await store.prepareToQuit();
      }
    }
  );

  it("publishes updates after sleep without waiting for a paused interval or reusing old metadata", async () => {
    vi.useFakeTimers();
    const record = { ...app("1"), sparkleFeedURL: "https://example.test/appcast.xml" };
    const scanApplications = vi.fn(async () => [record]);
    const lookupOutcome = vi.fn(async () => ({
      type: "completed" as const,
      value: scanApplications.mock.calls.length > 1 ? { remoteVersion: version("2") } : undefined
    }));
    const fetchInventory = vi.fn(async () => ({
      items: [],
      outdatedDetectionSucceeded: true,
      outdatedDetectionSucceededByKind: { formula: true, cask: true }
    }));
    const store = await makeStore({
      scanner: { scanApplications },
      sparkle: { lookupOutcome },
      homebrewInventory: { fetchInventory }
    });
    try {
      await store.updatePreferences({ refreshIntervalMinutes: 5 });
      await store.refresh();
      expect(store.getSnapshot().updates).toEqual([]);
      await vi.advanceTimersByTimeAsync(299_000);
      store.catchUpAutoRefresh();
      const refresh = vi.spyOn(store, "refresh");
      // Only the wall clock advances during sleep. Resume and unlock may both fire.
      vi.setSystemTime(Date.now() + 8 * 60 * 60 * 1000);
      store.catchUpAutoRefresh();
      store.catchUpAutoRefresh();
      await vi.advanceTimersByTimeAsync(5000);
      expect(scanApplications).toHaveBeenCalledTimes(2);
      expect(refresh).toHaveBeenCalledOnce();
      await refresh.mock.results[0]!.value;
      expect(fetchInventory).toHaveBeenLastCalledWith({ updateMetadata: false });
      expect(lookupOutcome).toHaveBeenLastCalledWith(
        record.sparkleFeedURL,
        record.localVersion,
        undefined,
        expect.objectContaining({ force: true })
      );
      expect(store.getSnapshot().updates).toMatchObject([
        { appID: record.id, remoteVersion: version("2") }
      ]);
      store.catchUpAutoRefresh();
      await vi.advanceTimersByTimeAsync(299_999);
      expect(scanApplications).toHaveBeenCalledTimes(2);
      await vi.advanceTimersByTimeAsync(1);
      expect(scanApplications).toHaveBeenCalledTimes(3);
    } finally {
      await store.prepareToQuit();
    }
  });

  it("supersedes an overdue in-flight scan but does not interrupt a recent one", async () => {
    vi.useFakeTimers();
    const oldScan = deferred<AppRecord[]>();
    const scanApplications = vi
      .fn<() => Promise<AppRecord[]>>()
      .mockImplementationOnce(() => oldScan.promise)
      .mockResolvedValue([app("2")]);
    const store = await makeStore({ scanner: { scanApplications } });
    await store.updatePreferences({ refreshIntervalMinutes: 5 });
    const pending = store.refresh();
    try {
      store.catchUpAutoRefresh();
      await vi.advanceTimersByTimeAsync(5000);
      expect(scanApplications).toHaveBeenCalledOnce();
      vi.setSystemTime(Date.now() + 3_600_000);
      store.catchUpAutoRefresh();
      await vi.advanceTimersByTimeAsync(5000);
      expect(scanApplications).toHaveBeenCalledTimes(2);
      oldScan.resolve([app("1")]);
      await pending;
      expect(store.getSnapshot().apps).toEqual([app("2")]);
    } finally {
      oldScan.resolve([]);
      await pending;
      await store.prepareToQuit();
    }
  });

  it("carries wake freshness into a folder rescan during network recovery", async () => {
    vi.useFakeTimers();
    const fetchIndex = vi.fn(async () => emptyHomebrewFormulaIndex);
    const store = await makeStore({ homebrewFormula: { fetchIndex, searchFormulae: () => [] } });
    try {
      await store.updatePreferences({ refreshIntervalMinutes: 5 });
      vi.setSystemTime(Date.now() + 3_600_000);
      store.catchUpAutoRefresh();
      await store.addDirectory("/fixture/Other");
      await vi.advanceTimersByTimeAsync(5000);
      expect(fetchIndex).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ force: true }));
    } finally {
      await store.prepareToQuit();
    }
  });

  it("lets a fresh manual check, disabled auto refresh or quit cancel a pending wake check", async () => {
    vi.useFakeTimers();
    const scanApplications = vi.fn(async () => []);
    const store = await makeStore({ scanner: { scanApplications } });
    try {
      await store.updatePreferences({ refreshIntervalMinutes: 5 });
      vi.setSystemTime(Date.now() + 3_600_000);
      store.catchUpAutoRefresh();
      await store.refresh();
      await vi.advanceTimersByTimeAsync(5000);
      expect(scanApplications).toHaveBeenCalledOnce();
      vi.setSystemTime(Date.now() + 3_600_000);
      store.catchUpAutoRefresh();
      await store.updatePreferences({ autoRefreshEnabled: false });
      store.catchUpAutoRefresh();
      await vi.advanceTimersByTimeAsync(5000);
      await store.updatePreferences({ autoRefreshEnabled: true });
      vi.setSystemTime(Date.now() + 3_600_000);
      store.catchUpAutoRefresh();
    } finally {
      await store.prepareToQuit();
    }
    await vi.advanceTimersByTimeAsync(5000);
    expect(scanApplications).toHaveBeenCalledOnce();
  });

  it("keeps automatic-refresh deadlines through unrelated and unchanged preference saves", async () => {
    vi.useFakeTimers();
    let scan = deferred<AppRecord[]>();
    const scanApplications = vi.fn(() => scan.promise);
    const store = await makeStore({ scanner: { scanApplications } });
    let joining: Promise<void> | undefined;
    try {
      await store.updatePreferences({ refreshIntervalMinutes: 5 });
      const patches = [
        { collapsedAppSectionIDs: ["installed"] },
        { appearancePreference: "dark" as const },
        { updateIntroductionDismissed: true },
        { autoRefreshEnabled: true, refreshIntervalMinutes: 5 },
        {}
      ];
      for (const [index, patch] of patches.entries()) {
        await vi.advanceTimersByTimeAsync(4 * 60 * 1000);
        await store.updatePreferences(patch);
        await vi.advanceTimersByTimeAsync(60 * 1000);
        expect(scanApplications).toHaveBeenCalledTimes(index + 1);
        joining = store.refresh(true);
        scan.resolve([]);
        await joining;
        scan = deferred<AppRecord[]>();
      }
      await store.updatePreferences({ autoRefreshEnabled: false });
      const scans = scanApplications.mock.calls.length;
      await vi.advanceTimersByTimeAsync(10 * 60 * 1000);
      expect(scanApplications).toHaveBeenCalledTimes(scans);
      await store.updatePreferences({ autoRefreshEnabled: true, refreshIntervalMinutes: 10 });
      await vi.advanceTimersByTimeAsync(5 * 60 * 1000);
      expect(scanApplications).toHaveBeenCalledTimes(scans);
      await vi.advanceTimersByTimeAsync(5 * 60 * 1000);
      expect(scanApplications).toHaveBeenCalledTimes(scans + 1);
    } finally {
      scan.resolve([]);
      await Promise.allSettled([joining]);
      await store.prepareToQuit();
    }
  });

  it("reports a winning save failure even when an obsolete scan drains later", async () => {
    const oldScan = deferred<AppRecord[]>();
    const failure = new Error("Synthetic save failure");
    const directory = await mkdtemp(path.join(os.tmpdir(), "baseline-winning-save-"));
    directories.push(directory);
    const persistence = new SnapshotPersistence(directory);
    const save = vi.spyOn(persistence, "save").mockRejectedValue(failure);
    const scanApplications = vi.fn(async () => [app("2")]).mockReturnValueOnce(oldScan.promise);
    const store = await makeStore({ scanner: { scanApplications } }, {}, { persistence });
    const older = store.refresh(false);
    const olderResult = Promise.allSettled([older]);
    const newer = store.refresh(false);
    try {
      await expect(newer).rejects.toBe(failure);
      oldScan.resolve([app("1")]);
      expect(await olderResult).toEqual([{ status: "rejected", reason: failure }]);
      save.mockRestore();
      await expect(store.refresh(false)).resolves.toBeUndefined();
    } finally {
      oldScan.resolve([]);
      await Promise.allSettled([older, newer]);
      save.mockRestore();
      await store.prepareToQuit();
    }
  });

  it("keeps the superseded caller pending until the winning refresh commits", async () => {
    const scans = [deferred<AppRecord[]>(), deferred<AppRecord[]>()];
    const scanApplications = vi.fn(() => scans[scanApplications.mock.calls.length - 1]!.promise);
    const store = await makeStore({ scanner: { scanApplications } });
    const first = store.refresh(false);
    const second = store.refresh(false);
    let firstSettled = false;
    void first.then(
      () => {
        firstSettled = true;
      },
      () => {
        firstSettled = true;
      }
    );

    try {
      scans[0]!.resolve([app("1")]);
      await new Promise((resolve) => setImmediate(resolve));
      expect(firstSettled).toBe(false);
      expect(store.getSnapshot().apps).toEqual([]);

      scans[1]!.resolve([app("2")]);
      await Promise.all([first, second]);
      expect(firstSettled).toBe(true);
      expect(store.getSnapshot().apps).toEqual([app("2")]);
    } finally {
      scans[0]!.resolve([]);
      scans[1]!.resolve([]);
      await Promise.allSettled([first, second]);
    }
  });

  it("does not publish a late error from a superseded refresh", async () => {
    const oldScan = deferred<AppRecord[]>();
    const scanApplications = vi
      .fn<() => Promise<AppRecord[]>>()
      .mockImplementationOnce(() => oldScan.promise)
      .mockResolvedValueOnce([app("2")]);
    const store = await makeStore({ scanner: { scanApplications } });
    const first = store.refresh(false);
    const second = store.refresh(false);

    try {
      await second;
      const winningDate = store.getSnapshot().lastRefreshDate;
      oldScan.reject(new Error("obsolete scan failed"));
      await first;
      expect(store.getSnapshot()).toMatchObject({
        apps: [app("2")],
        lastRefreshDate: winningDate,
        isRefreshing: false
      });
      expect(store.getSnapshot().refreshErrorMessage).toBeUndefined();
    } finally {
      oldScan.resolve([]);
      await Promise.allSettled([first, second]);
    }
  });

  it("releases the Homebrew command lock when a tool-status probe rejects", async () => {
    const runBrewCommand = vi
      .fn<NonNullable<ConstructorParameters<typeof UpdateStore>[0]["runBrewCommand"]>>()
      .mockRejectedValueOnce(new Error("brew probe failed"))
      .mockResolvedValue({ success: true, status: 0, output: "" });
    const store = await makeStore({}, { runBrewCommand });

    await expect(store.refreshToolStatus()).rejects.toThrow("brew probe failed");
    expect(store.getSnapshot().isHomebrewCommandLocked).toBe(false);
    await store.refreshToolStatus();
    expect(store.getSnapshot()).toMatchObject({
      isHomebrewCommandLocked: false,
      isHomebrewInstalled: true,
      isChecking: false
    });
    expect(runBrewCommand).toHaveBeenCalledTimes(2);
  });

  it("runs interval refreshes in lightweight mode and stops scheduling after quit", async () => {
    vi.useFakeTimers();
    const scan = deferred<AppRecord[]>();
    const scanApplications = vi.fn(() => scan.promise);
    const fetchIndex = vi.fn(async () => emptyHomebrewCaskIndex);
    const store = await makeStore({
      scanner: { scanApplications },
      homebrew: { fetchIndex, lookupUpdate: () => undefined, searchCasks: () => [] }
    });

    let joining: Promise<void> | undefined;
    try {
      await store.updatePreferences({ autoRefreshEnabled: true, refreshIntervalMinutes: 5 });
      await vi.advanceTimersByTimeAsync(5 * 60 * 1000);
      expect(scanApplications).toHaveBeenCalledTimes(1);
      expect(fetchIndex).toHaveBeenCalledWith({ force: false, signal: expect.any(AbortSignal) });
      joining = store.refresh(true);
      expect(scanApplications).toHaveBeenCalledTimes(1);
      scan.resolve([]);
      await joining;

      expect(await store.prepareToQuit()).toBe(true);
      await vi.advanceTimersByTimeAsync(10 * 60 * 1000);
      expect(scanApplications).toHaveBeenCalledTimes(1);
    } finally {
      scan.resolve([]);
      await Promise.allSettled([joining]);
      await store.prepareToQuit();
    }
  });

  it.each(["preference", "ignore"])(
    "fences new intents and drains an accepted %s change before the final durable save",
    async (change) => {
      const directory = await mkdtemp(path.join(os.tmpdir(), "baseline-quit-save-"));
      directories.push(directory);
      const persistence = new SnapshotPersistence(directory);
      const save = persistence.save.bind(persistence);
      const firstSave = deferred<void>();
      const finalSave = deferred<void>();
      const firstStarted = deferred<void>();
      const finalStarted = deferred<void>();
      const saveSpy = vi
        .spyOn(persistence, "save")
        .mockImplementationOnce(async (snapshot) => {
          firstStarted.resolve();
          await firstSave.promise;
          await save(snapshot);
        })
        .mockImplementationOnce(async (snapshot) => {
          finalStarted.resolve();
          await finalSave.promise;
          await save(snapshot);
        });
      const runMasCommand = vi.fn(async () => ({ success: true, status: 0, output: "" }));
      const store = await makeStore({}, { runMasCommand }, { persistence });
      const mutation =
        change === "preference"
          ? store.updatePreferences({ appearancePreference: "dark" })
          : store.toggleIgnoredApp("accepted-before-quit");
      let quit: Promise<boolean> | undefined;
      try {
        await firstStarted.promise;
        quit = store.prepareToQuit();
        expect(store.prepareToQuit()).toBe(quit);
        await expect(store.toggleIgnoredApp("late-intent")).rejects.toThrow("before quitting");
        await expect(store.updatePreferences({ appearancePreference: "light" })).rejects.toThrow(
          "before quitting"
        );
        await expect(store.performAppUpdate("late-update")).rejects.toThrow("before quitting");
        await expect(store.cleanUpHomebrew(async () => true)).rejects.toThrow("before quitting");
        expect(await store.collectHomebrewDiagnostics()).toEqual({ status: "busy" });
        expect(runMasCommand).not.toHaveBeenCalled();
        expect(saveSpy).toHaveBeenCalledTimes(1);
        firstSave.resolve();
        await finalStarted.promise;
        let ready = false;
        void quit.then(() => {
          ready = true;
        });
        await new Promise((resolve) => setImmediate(resolve));
        expect(ready).toBe(false);
        finalSave.resolve();
        expect(await quit).toBe(true);
        expect(await persistence.load()).toMatchObject({
          appearancePreference: change === "preference" ? "dark" : "system",
          ignoredIDs: change === "ignore" ? ["accepted-before-quit"] : []
        });
      } finally {
        firstSave.resolve();
        finalSave.resolve();
        await Promise.allSettled([mutation, quit]);
      }
    }
  );

  it("drains a completing refresh save before taking the final snapshot", async () => {
    const directory = await mkdtemp(path.join(os.tmpdir(), "baseline-quit-refresh-"));
    directories.push(directory);
    const persistence = new SnapshotPersistence(directory);
    const save = persistence.save.bind(persistence);
    const saving = deferred<void>();
    const release = deferred<void>();
    const saveSpy = vi.spyOn(persistence, "save").mockImplementationOnce(async (snapshot) => {
      saving.resolve();
      await release.promise;
      await save(snapshot);
    });
    const store = await makeStore(
      { scanner: { scanApplications: async () => [app("2")] } },
      {},
      { persistence }
    );
    const refresh = store.refresh();
    let quit: Promise<boolean> | undefined;
    try {
      await saving.promise;
      quit = store.prepareToQuit();
      await store.refresh();
      await new Promise((resolve) => setImmediate(resolve));
      expect(saveSpy).toHaveBeenCalledTimes(1);
      release.resolve();
      expect(await quit).toBe(true);
      expect(saveSpy).toHaveBeenCalledTimes(2);
      expect((await persistence.load()).apps).toEqual([app("2")]);
    } finally {
      release.resolve();
      await Promise.allSettled([refresh, quit]);
    }
  });

  it("drains superseded refresh producers and prevents obsolete commits", async () => {
    const scans = [deferred<AppRecord[]>(), deferred<AppRecord[]>()];
    const scanApplications = vi.fn(() => scans[scanApplications.mock.calls.length - 1]!.promise);
    const store = await makeStore({ scanner: { scanApplications } });
    const first = store.refresh();
    const second = store.refresh();
    // Let the synthetic inventory read release its operation reservation.
    await new Promise((resolve) => setImmediate(resolve));
    const quit = store.prepareToQuit();
    let ready = false;
    void quit.then(() => {
      ready = true;
    });
    try {
      scans[1]!.resolve([app("2")]);
      await second;
      await new Promise((resolve) => setImmediate(resolve));
      expect(ready).toBe(false);
      scans[0]!.resolve([app("1")]);
      expect(await quit).toBe(true);
      expect(store.getSnapshot()).toMatchObject({ apps: [], isRefreshing: false });
    } finally {
      scans[0]!.resolve([]);
      scans[1]!.resolve([]);
      await Promise.allSettled([first, second, quit]);
    }
  });

  it("drains admitted profile verification before the final durable snapshot", async () => {
    const directory = await mkdtemp(path.join(os.tmpdir(), "baseline-quit-stats-"));
    directories.push(directory);
    const persistence = new SnapshotPersistence(directory);
    const verified = deferred<void>();
    const store = await makeStore(
      {},
      {},
      {
        persistence,
        profileStatsIntegrity: {
          verifyOrInitialize: async (stats) => {
            await verified.promise;
            return { ...stats, signature: "synthetic-seal", integrityStatus: "verified" };
          },
          seal: async (stats) => stats
        }
      }
    );
    const verification = store.verifyProfileStatsIntegrity();
    const quit = store.prepareToQuit();
    try {
      await expect(store.verifyProfileStatsIntegrity()).rejects.toThrow("before quitting");
      let ready = false;
      void quit.then(() => {
        ready = true;
      });
      await new Promise((resolve) => setImmediate(resolve));
      expect(ready).toBe(false);
      verified.resolve();
      expect(await quit).toBe(true);
      expect((await persistence.load()).profileStats.signature).toBe("synthetic-seal");
    } finally {
      verified.resolve();
      await Promise.allSettled([verification, quit]);
    }
  });

  it("reopens admission and interval scheduling when the final save fails", async () => {
    vi.useFakeTimers();
    const directory = await mkdtemp(path.join(os.tmpdir(), "baseline-quit-retry-"));
    directories.push(directory);
    const persistence = new SnapshotPersistence(directory);
    const scanApplications = vi.fn(async () => []);
    const store = await makeStore({ scanner: { scanApplications } }, {}, { persistence });
    await store.updatePreferences({ autoRefreshEnabled: true, refreshIntervalMinutes: 5 });
    vi.spyOn(persistence, "save").mockRejectedValueOnce(new Error("save unavailable"));
    await expect(store.prepareToQuit()).rejects.toThrow("save unavailable");
    await store.toggleIgnoredApp("accepted-after-failure");
    await vi.advanceTimersByTimeAsync(5 * 60 * 1000);
    await store.refresh(true);
    expect(scanApplications).toHaveBeenCalledTimes(1);
    expect(await store.prepareToQuit()).toBe(true);
    expect((await persistence.load()).ignoredIDs).toEqual(["accepted-after-failure"]);
  });

  it("resumes an interrupted refresh when quitting is abandoned after a save failure", async () => {
    const directory = await mkdtemp(path.join(os.tmpdir(), "baseline-quit-resume-"));
    directories.push(directory);
    const persistence = new SnapshotPersistence(directory);
    vi.spyOn(persistence, "save").mockRejectedValueOnce(new Error("save unavailable"));
    const oldScan = deferred<AppRecord[]>();
    const scanApplications = vi
      .fn<() => Promise<AppRecord[]>>()
      .mockImplementationOnce(() => oldScan.promise)
      .mockResolvedValue([app("2")]);
    const store = await makeStore({ scanner: { scanApplications } }, {}, { persistence });
    const refresh = store.refresh();
    try {
      await new Promise((resolve) => setImmediate(resolve));
      const quitting = store.prepareToQuit();
      oldScan.resolve([]);
      await expect(quitting).rejects.toThrow("save unavailable");
      await store.refresh(true);
      expect(scanApplications).toHaveBeenCalledTimes(2);
      expect((await persistence.load()).apps).toEqual([app("2")]);
    } finally {
      oldScan.resolve([]);
      await Promise.allSettled([refresh]);
      await store.prepareToQuit();
    }
  });

  it.each(["add", "remove"])(
    "replays an admitted directory %s refresh after quit saving fails",
    async (change) => {
      const directory = await mkdtemp(path.join(os.tmpdir(), "baseline-quit-directory-"));
      directories.push(directory);
      const persistence = new SnapshotPersistence(directory);
      const save = persistence.save.bind(persistence);
      const saving = deferred<void>();
      const release = deferred<void>();
      vi.spyOn(persistence, "save")
        .mockImplementationOnce(async (snapshot) => {
          saving.resolve();
          await release.promise;
          await save(snapshot);
        })
        .mockRejectedValueOnce(new Error("final save unavailable"));
      const scanApplications = vi.fn<(directories: string[]) => Promise<AppRecord[]>>(async () => [
        app("2")
      ]);
      const fetchIndex = vi.fn(async () => emptyHomebrewCaskIndex);
      const additional = "/fixture/additional";
      const store = await makeStore(
        {
          scanner: { scanApplications },
          homebrew: { fetchIndex, lookupUpdate: () => undefined, searchCasks: () => [] }
        },
        {},
        {
          persistence,
          persisted: {
            ...defaultPersistedSnapshot(),
            additionalDirectories: change === "remove" ? [additional] : []
          }
        }
      );
      const mutation =
        change === "add" ? store.addDirectory(additional) : store.removeDirectory(additional);
      let quit: Promise<boolean> | undefined;
      try {
        await saving.promise;
        quit = store.prepareToQuit();
        const rejected = expect(quit).rejects.toThrow("final save unavailable");
        release.resolve();
        await mutation;
        await rejected;
        await vi.waitFor(() => expect(scanApplications).toHaveBeenCalledTimes(1));
        const scannedDirectories = scanApplications.mock.calls[0]?.[0];
        if (change === "add") expect(scannedDirectories).toContain(additional);
        else expect(scannedDirectories).not.toContain(additional);
        expect(fetchIndex).toHaveBeenCalledWith({ force: false, signal: expect.any(AbortSignal) });
        await vi.waitFor(async () => expect((await persistence.load()).apps).toEqual([app("2")]));
        expect(await store.prepareToQuit()).toBe(true);
      } finally {
        release.resolve();
        await Promise.allSettled([mutation, quit]);
        await store.refresh(true);
        await store.prepareToQuit();
      }
    }
  );

  it("preserves forced metadata checks when coalescing refresh requests during a failed quit", async () => {
    const directory = await mkdtemp(path.join(os.tmpdir(), "baseline-quit-deferred-refresh-"));
    directories.push(directory);
    const persistence = new SnapshotPersistence(directory);
    const saving = deferred<void>();
    const release = deferred<void>();
    vi.spyOn(persistence, "save").mockImplementationOnce(async () => {
      saving.resolve();
      await release.promise;
      throw new Error("final save unavailable");
    });
    const fetchIndex = vi.fn(async () => emptyHomebrewCaskIndex);
    const store = await makeStore(
      {
        homebrew: { fetchIndex, lookupUpdate: () => undefined, searchCasks: () => [] }
      },
      {},
      { persistence }
    );
    const quit = store.prepareToQuit();
    const rejected = expect(quit).rejects.toThrow("final save unavailable");
    try {
      await saving.promise;
      await store.refresh(true);
      await store.refresh(false, { forceMetadata: true, forceAppDiscovery: true });
      await store.refresh(true);
      expect(fetchIndex).not.toHaveBeenCalled();
      release.resolve();
      await rejected;
      await vi.waitFor(() =>
        expect(fetchIndex).toHaveBeenCalledExactlyOnceWith({
          force: true,
          signal: expect.any(AbortSignal)
        })
      );
      await vi.waitFor(() => expect(store.getSnapshot().isRefreshing).toBe(false));
      expect(await store.prepareToQuit()).toBe(true);
    } finally {
      release.resolve();
      await Promise.allSettled([quit, rejected]);
      await store.refresh(true);
      await store.prepareToQuit();
    }
  });

  it.each([
    [false, false],
    [true, false],
    [false, true],
    [true, true]
  ])(
    "retains interrupted refresh strength (metadata=%s, replacement=%s)",
    async (forceMetadata, replacesRecovery) => {
      const directory = await mkdtemp(path.join(os.tmpdir(), "baseline-quit-interrupted-options-"));
      directories.push(directory);
      const persistence = new SnapshotPersistence(directory);
      vi.spyOn(persistence, "save").mockRejectedValueOnce(new Error("final save unavailable"));
      const oldScan = deferred<AppRecord[]>();
      const recoveryScan = deferred<AppRecord[]>();
      const record = {
        ...app("2"),
        bundleIdentifier: "com.example.utility",
        sparkleFeedURL: "https://example.test/appcast.xml"
      };
      const now = new Date().toISOString();
      const scanApplications = vi
        .fn<() => Promise<AppRecord[]>>()
        .mockImplementationOnce(() => oldScan.promise)
        .mockImplementationOnce(() =>
          replacesRecovery ? recoveryScan.promise : Promise.resolve([record])
        )
        .mockResolvedValue([record]);
      const lookupOutcome = vi.fn(async () => ({ type: "completed" as const }));
      const fetchIndex = vi.fn(async () => emptyHomebrewCaskIndex);
      const store = await makeStore(
        {
          scanner: { scanApplications },
          appStore: { lookupOutcome },
          homebrew: { fetchIndex, lookupUpdate: () => undefined, searchCasks: () => [] }
        },
        {},
        {
          persistence,
          persisted: {
            ...defaultPersistedSnapshot(),
            appProviderChecks: {
              [record.id]: {
                fingerprint: appProviderFingerprint(record),
                storefront: "us",
                status: "checked",
                source: "sparkle",
                sparkleFeedURL: record.sparkleFeedURL,
                checkedAt: now,
                discoveryCheckedAt: now
              }
            }
          }
        }
      );
      const refresh = store.refresh(false, { forceMetadata, forceAppDiscovery: true });
      const joining = store.refresh(true);
      let quit: Promise<boolean> | undefined;
      let replacement: Promise<void> | undefined;
      try {
        await new Promise((resolve) => setImmediate(resolve));
        quit = store.prepareToQuit();
        const rejected = expect(quit).rejects.toThrow("final save unavailable");
        oldScan.resolve([record]);
        await rejected;
        await vi.waitFor(() => expect(scanApplications).toHaveBeenCalledTimes(2));
        if (replacesRecovery) {
          replacement = store.refresh(false, { forceMetadata: false });
          recoveryScan.resolve([record]);
          await replacement;
          expect(scanApplications).toHaveBeenCalledTimes(3);
        }
        await vi.waitFor(() => expect(store.getSnapshot().isRefreshing).toBe(false));
        expect(lookupOutcome).toHaveBeenCalledTimes(1);
        expect(lookupOutcome).toHaveBeenCalledWith(
          record.bundleIdentifier,
          record.localVersion,
          expect.objectContaining({ force: true })
        );
        expect(fetchIndex).toHaveBeenLastCalledWith({
          force: forceMetadata,
          signal: expect.any(AbortSignal)
        });
        await store.refresh(false, { forceMetadata: false });
        expect(lookupOutcome).toHaveBeenCalledTimes(1);
        expect(fetchIndex).toHaveBeenLastCalledWith({
          force: false,
          signal: expect.any(AbortSignal)
        });
        expect(await store.prepareToQuit()).toBe(true);
      } finally {
        oldScan.resolve([]);
        recoveryScan.resolve([]);
        await Promise.allSettled([refresh, joining, quit, replacement]);
        await store.refresh(true);
        await store.prepareToQuit();
      }
    }
  );
});
