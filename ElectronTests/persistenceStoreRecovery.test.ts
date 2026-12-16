// SPDX-FileCopyrightText: 2026 Arshia Ghaf
// SPDX-License-Identifier: GPL-3.0-only

import { mkdtemp, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, expect, it, vi } from "vitest";
import { SnapshotPersistence } from "../src/main/persistence";
import { ProfileStatsIntegrityService } from "../src/main/profileStatsIntegrityService";
import { UpdateStore } from "../src/main/updateStore";
import {
  defaultPersistedSnapshot,
  emptyHomebrewCaskIndex,
  emptyHomebrewFormulaIndex,
  type HomebrewManagedItem
} from "../src/shared/domain";
import { homebrewCommandToken } from "../src/shared/homebrewIdentity";
import { version } from "../src/shared/version";

const directories: string[] = [];
const stores: UpdateStore[] = [];
type StoreOptions = ConstructorParameters<typeof UpdateStore>[0];
afterEach(async () => {
  const results = await Promise.allSettled(stores.splice(0).map((store) => store.prepareToQuit()));
  await Promise.all(
    directories.splice(0).map((directory) => rm(directory, { recursive: true, force: true }))
  );
  const failures = results.flatMap((result) =>
    result.status === "rejected" ? [result.reason] : []
  );
  if (failures.length) throw new AggregateError(failures, "Fixture stores did not stop cleanly.");
});

async function fixture(saved: unknown, inventory: () => HomebrewManagedItem[] = () => []) {
  const directory = await mkdtemp(path.join(os.tmpdir(), "baseline-persisted-store-"));
  directories.push(directory);
  await writeFile(path.join(directory, "baseline-snapshot.json"), JSON.stringify(saved));
  const persistence = new SnapshotPersistence(directory);
  const mas = vi.fn<NonNullable<StoreOptions["runMasCommand"]>>(async () => ({
    success: false,
    status: 1,
    output: "Fixture command failed."
  }));
  const external = vi.fn<StoreOptions["openExternalURL"]>(async () => true);
  const openApp = vi.fn<StoreOptions["openAppBundle"]>(async () => undefined);
  const options: StoreOptions = {
    persistence,
    persisted: await persistence.load(),
    openExternalURL: external,
    openAppBundle: openApp,
    runMasCommand: mas,
    runBrewCommand: async () => ({ success: false, status: 1, output: "Fixture command failed." }),
    profileStatsIntegrity: new ProfileStatsIntegrityService(async () => "fixture-secret"),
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
          items: inventory(),
          inventoryReadSucceededByKind: { formula: true, cask: true },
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
      }
    }
  };
  const store = new UpdateStore(options);
  stores.push(store);
  return { store, persistence, options, mas, external, openApp };
}

it.each([true, false])(
  "does not admit a damaged saved App Store update through mas or publisher routing (mas enabled: %s)",
  async (useMas) => {
    const app = {
      id: "damaged",
      bundlePath: "/Fixture.app",
      displayName: "Fixture",
      sourceHint: "appStore",
      localVersion: version("1")
    };
    const update = {
      id: app.id,
      appID: app.id,
      source: "appStore",
      supportLevel: "supported",
      localVersion: version("1"),
      remoteVersion: version("2"),
      appStoreItemID: 123,
      updateURL: "https://example.com/update",
      checkedAt: "2026-10-18T00:00:00.000Z"
    };
    const validUpdate = {
      ...update,
      id: "valid",
      appID: "valid",
      appStoreItemID: 456,
      updateURL: "https://example.com/valid-update"
    };
    const { store, mas, external, openApp } = await fixture({
      ...defaultPersistedSnapshot(),
      autoRefreshEnabled: false,
      useMasForAppStoreUpdates: useMas,
      apps: [app, { ...app, id: "valid", bundlePath: "/Valid.app" }],
      updates: [{ ...update, remoteVersion: { raw: 5 } }, validUpdate]
    });
    expect.soft(store.getSnapshot().updates.map((row) => row.appID)).toEqual(["valid"]);
    await store.performAppUpdate("damaged");
    expect.soft(mas).not.toHaveBeenCalled();
    expect.soft(external).not.toHaveBeenCalled();
    expect.soft(openApp).toHaveBeenCalledExactlyOnceWith(app.bundlePath);
    await store.performAppUpdate("valid");
    if (useMas) expect(mas).toHaveBeenCalledExactlyOnceWith(["upgrade", "456"]);
    else expect(mas).not.toHaveBeenCalled();
    expect(external).toHaveBeenCalledExactlyOnceWith(validUpdate.updateURL);
  }
);

it("keeps saved IDs, ignored state, pins and history through a cold-load incomplete rename episode", async () => {
  const formula = (token: string, oldNames: string[] = []): HomebrewManagedItem => ({
    id: `formula:${token}`,
    token,
    name: token,
    kind: "formula",
    installedVersion: version("1"),
    isOutdated: false,
    formulaIdentityVerified: true,
    formulaIdentity: {
      name: token,
      fullName: `example/tools/${token}`,
      tap: "example/tools",
      oldNames
    }
  });
  const a = { ...formula("old-alpha"), pinned: true };
  const b = formula("old-beta");
  const newA = formula("new-alpha", [a.token]);
  const newB = formula("new-beta", [b.token]);
  const missing = (item: HomebrewManagedItem) => ({
    ...item,
    formulaIdentity: undefined,
    formulaIdentityVerified: undefined
  });
  const history = {
    id: b.id,
    itemID: b.id,
    token: b.token,
    kind: b.kind,
    displayName: b.name,
    fromVersion: version("0"),
    toVersion: version("1"),
    updatedAt: new Date().toISOString()
  };
  let inventory = [missing(newA), b];
  const { store, persistence, options } = await fixture(
    {
      ...defaultPersistedSnapshot(),
      autoRefreshEnabled: false,
      homebrewItems: [a, b],
      ignoredHomebrewItemIDs: [a.id, b.id],
      homebrewRecentlyUpdated: [history]
    },
    () => inventory
  );
  await store.refresh(true);
  expect(store.getSnapshot().homebrewFormulaIdentityContinuity?.map((item) => item.id)).toEqual([
    a.id,
    b.id
  ]);
  expect(
    homebrewCommandToken(
      store.getSnapshot().homebrewItems.find((item) => item.token === newA.token)!
    )
  ).toBeUndefined();
  inventory = [missing(newA), missing(newB)];
  await store.refresh(true);
  const relaunched = new UpdateStore({ ...options, persisted: await persistence.load() });
  stores.push(relaunched);
  inventory = [newA, newB];
  await relaunched.refresh(true);
  const recovered = relaunched.getSnapshot();
  expect(recovered.homebrewItems.map((item) => item.id)).toEqual([a.id, b.id]);
  expect(recovered.homebrewItems.find((item) => item.id === a.id)?.pinned).toBe(true);
  expect(recovered.ignoredHomebrewItemIDs).toEqual([a.id, b.id]);
  expect(recovered.homebrewRecentlyUpdated).toEqual([history]);
});

it.each(["add", "remove"] as const)(
  "keeps a failed folder %s retryable without leaking it into other saves",
  async (operation) => {
    const folder = "/fixture/Extra Apps";
    const initial = operation === "add" ? [] : [folder];
    const result = operation === "add" ? [folder] : [];
    const { store, persistence, options } = await fixture({
      ...defaultPersistedSnapshot(),
      autoRefreshEnabled: false,
      additionalDirectories: initial
    });
    const scan = vi.spyOn(options.clients!.scanner!, "scanApplications");
    const change = () =>
      operation === "add" ? store.addDirectory(folder) : store.removeDirectory(folder);
    let start!: () => void;
    const started = new Promise<void>((resolve) => {
      start = resolve;
    });
    let fail!: (error: Error) => void;
    const pending = new Promise<void>((_, reject) => {
      fail = reject;
    });
    const save = vi.spyOn(persistence, "save").mockImplementationOnce(() => {
      start();
      return pending;
    });
    const failure = new Error("Fixture disk unavailable");
    const folderChange = change();
    const observed = Promise.allSettled([folderChange]);
    let preference: Promise<void> | undefined;
    try {
      await started;
      preference = store.toggleIgnoredApp("synthetic-app-id");
      fail(failure);
      expect(await observed).toEqual([{ status: "rejected", reason: failure }]);
      await preference;
      expect(store.getSnapshot().additionalDirectories).toEqual(initial);
      expect(await persistence.load()).toMatchObject({
        additionalDirectories: initial,
        ignoredIDs: ["synthetic-app-id"]
      });
      expect(scan).not.toHaveBeenCalled();

      await change();
      expect(store.getSnapshot().additionalDirectories).toEqual(result);
      expect((await persistence.load()).additionalDirectories).toEqual(result);
      expect(scan).toHaveBeenCalledOnce();
    } finally {
      fail(failure);
      await Promise.allSettled([folderChange, preference]);
      save.mockRestore();
    }
  }
);

it("preserves a committed folder change when a preference save was queued during the write", async () => {
  const folder = "/fixture/Extra Apps";
  const { store, persistence } = await fixture({
    ...defaultPersistedSnapshot(),
    autoRefreshEnabled: false
  });
  let start!: () => void;
  const started = new Promise<void>((resolve) => {
    start = resolve;
  });
  let release!: () => void;
  const pending = new Promise<void>((resolve) => {
    release = resolve;
  });
  const write = persistence.save.bind(persistence);
  const save = vi.spyOn(persistence, "save").mockImplementationOnce(async (snapshot) => {
    start();
    await pending;
    await write(snapshot);
  });
  const folderChange = store.addDirectory(folder);
  let preference: Promise<void> | undefined;
  try {
    await started;
    expect(store.getSnapshot().additionalDirectories).toEqual([]);
    preference = store.toggleIgnoredApp("synthetic-app-id");
    release();
    await Promise.all([folderChange, preference]);
    expect(await persistence.load()).toMatchObject({
      additionalDirectories: [folder],
      ignoredIDs: ["synthetic-app-id"]
    });
  } finally {
    release();
    await Promise.allSettled([folderChange, preference]);
    save.mockRestore();
  }
});

it("does not report a folder write as rejected when only its follow-up scan cannot save", async () => {
  const folder = "/fixture/Extra Apps";
  const { store, persistence } = await fixture(defaultPersistedSnapshot());
  const write = persistence.save.bind(persistence);
  const save = vi
    .spyOn(persistence, "save")
    .mockImplementationOnce(write)
    .mockRejectedValue(new Error("Fixture inventory cannot be saved"));
  try {
    await expect(store.addDirectory(folder)).resolves.toBeUndefined();
    expect(store.getSnapshot()).toMatchObject({
      additionalDirectories: [folder],
      refreshCheckFailed: true,
      refreshErrorMessage: "Fixture inventory cannot be saved"
    });
    expect((await persistence.load()).additionalDirectories).toEqual([folder]);
  } finally {
    save.mockRestore();
  }
});
