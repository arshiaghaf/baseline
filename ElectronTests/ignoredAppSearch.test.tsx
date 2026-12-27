// SPDX-FileCopyrightText: 2026 Arshia Ghaf
// SPDX-License-Identifier: GPL-3.0-only

import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Dashboard } from "../src/renderer/components/Dashboard";
import { deriveSections } from "../src/renderer/helpers/sections";
import { defaultPersistedSnapshot, type BaselineSnapshot } from "../src/shared/domain";
import {
  homebrewItemForAppUpdate,
  homebrewItemHasAppRepresentation,
  indexHomebrewCasksByToken
} from "../src/shared/homebrewAppLinking";
import { version } from "../src/shared/version";

function fixture(): BaselineSnapshot {
  return {
    ...defaultPersistedSnapshot(),
    apps: [
      {
        id: "app:example",
        bundlePath: "/Applications/Example.app",
        displayName: "Example Desktop",
        bundleIdentifier: "org.example.desktop",
        localVersion: version("1.0"),
        sourceHint: "homebrew"
      }
    ],
    homebrewItems: [
      {
        id: "cask:alternate-token",
        kind: "cask",
        token: "alternate-token",
        name: "Alternate Package",
        appID: "app:example",
        installedVersion: version("1.0"),
        latestVersion: version("2.0"),
        isOutdated: true
      }
    ],
    updates: [
      {
        id: "app:example",
        appID: "app:example",
        source: "homebrew",
        supportLevel: "supported",
        homebrewToken: "alternate-token",
        localVersion: version("1.0"),
        remoteVersion: version("2.0"),
        checkedAt: "2026-10-23T12:00:00Z"
      }
    ],
    ignoredIDs: ["app:example"],
    searchText: "alternate-token",
    isMasInstalled: false,
    isHomebrewInstalled: true,
    isChecking: false,
    isRefreshing: false,
    isRunningHomebrewMaintenance: false,
    isHomebrewCommandLocked: false,
    isHomebrewCleanupLocked: false,
    isCleaningUpHomebrew: false,
    laggingHomebrewCaskTokens: [],
    defaultScanDirectories: [],
    homebrewDiscoverItems: [],
    homebrewDiscoverInstallingItemIDs: [],
    homebrewDiscoverInstalledPendingRefreshItemIDs: [],
    homebrewDiscoverFailedItemIDs: [],
    homebrewDiscoverProgressByItemID: {},
    appUpdatingIDs: [],
    appUpdatedPendingRefreshIDs: [],
    homebrewUpdatingItemIDs: [],
    homebrewQueuedItemIDs: [],
    homebrewUpdatedPendingRefreshItemIDs: [],
    homebrewUninstallingItemIDs: [],
    homebrewBatchFailedItemIDs: [],
    homebrewBatchProgressByItemID: {},
    homebrewFallbackFailedAppIDs: [],
    homebrewFallbackProgressByAppID: {},
    operationFailures: []
  };
}

afterEach(cleanup);

describe("ignored app search", () => {
  it.each([
    "Example Desktop",
    "org.example.desktop",
    "alternate-token",
    "Alternate Package",
    "1.0",
    "2.0"
  ])("finds the ignored app for %s without offering its update", (query) => {
    const state = fixture();
    state.searchText = query;
    const sections = deriveSections(state);
    expect(sections.ignoredApps.map((app) => app.id)).toEqual(["app:example"]);
    expect(sections.availableApps).toEqual([]);
    expect(sections.allHomebrewOutdated).toEqual([]);
  });

  it("resolves pinned updates from the same first case-insensitive cask as a single lookup", () => {
    const state = fixture();
    const first = { ...state.homebrewItems[0]!, token: "ALTERNATE-TOKEN", pinned: true };
    const duplicate = { ...first, id: "duplicate-cask", pinned: false };
    const formula = { ...duplicate, kind: "formula" as const, id: "not-a-cask" };
    const items = [formula, first, duplicate];
    const index = indexHomebrewCasksByToken(items);
    const update = state.updates[0]!;
    expect(homebrewItemForAppUpdate(update, items)).toBe(first);
    expect(homebrewItemForAppUpdate(update, index)).toBe(first);
    expect(homebrewItemForAppUpdate({ ...update, source: "sparkle" }, index)).toBeUndefined();
    expect(
      homebrewItemForAppUpdate({ ...update, homebrewToken: "unknown" }, index)
    ).toBeUndefined();
    expect(
      deriveSections({ ...state, homebrewItems: items, ignoredIDs: [], searchText: "" })
        .availableApps
    ).toEqual([]);
    const appIDs = new Set(state.apps.map((app) => app.id));
    for (const inventory of [state.apps, appIDs]) {
      expect(homebrewItemHasAppRepresentation(first, inventory)).toBe(true);
      expect(homebrewItemHasAppRepresentation(formula, inventory)).toBe(false);
      expect(homebrewItemHasAppRepresentation({ ...first, appID: undefined }, inventory)).toBe(
        false
      );
    }
  });

  it("preserves locale order and stable ties for installed app and package names", () => {
    const state = fixture();
    const names = ["Zulu", "Café", "cafe", "CAFE", "Alpha"];
    const apps = names.map((displayName, i) => ({ ...state.apps[0]!, id: String(i), displayName }));
    const homebrewItems = names.map((name, i) => ({
      ...state.homebrewItems[0]!,
      id: String(i),
      appID: undefined,
      name,
      isOutdated: false
    }));
    const expected = [...names].sort((a, b) =>
      a.localeCompare(b, undefined, { sensitivity: "base" })
    );
    const result = deriveSections({ ...state, apps, homebrewItems, searchText: "" });
    expect(result.installedApps.map((app) => app.displayName)).toEqual(expected);
    expect(result.homebrewInstalled.map((item) => item.name)).toEqual(expected);
  });

  it("keeps the same actionable rows in the resting menu panel and full inventory in search", () => {
    const state = fixture();
    const app = state.apps[0]!;
    const pkg = state.homebrewItems[0]!;
    state.apps.push(
      { ...app, id: "available", displayName: "Available" },
      { ...app, id: "installed", displayName: "Installed" }
    );
    state.updates.push({ ...state.updates[0]!, appID: "available", source: "sparkle" });
    state.homebrewItems.push(
      { ...pkg, id: "orphan", appID: "absent" },
      { ...pkg, id: "linked", appID: "available" },
      { ...pkg, id: "pinned", pinned: true, appID: undefined },
      { ...pkg, id: "installed-cask", isOutdated: false, appID: "installed" }
    );
    state.searchText = "";
    const menu = deriveSections(state, "menuPanel");
    const desktop = deriveSections(state);
    expect(menu.availableApps).toEqual(desktop.availableApps);
    expect(menu.availableApps.map((item) => item.id)).toEqual(["available"]);
    expect(menu.allHomebrewOutdated).toEqual(desktop.allHomebrewOutdated);
    expect(menu.allHomebrewOutdated.map((item) => item.id)).toEqual(["orphan"]);
    expect(desktop.homebrewInstalled.length).toBeGreaterThan(0);
    expect(menu.homebrewInstalled).toEqual([]);
    state.searchText = "installed";
    const matches = deriveSections(state, "menuPanel");
    expect(matches).toEqual(deriveSections(state));
    expect(matches.homebrewInstalled.map((item) => item.id)).toEqual(["installed-cask"]);
  });

  it("preserves ignored-update suppression without search and rejects unrelated token matches", () => {
    const state = fixture();
    expect(deriveSections({ ...state, searchText: "" }).allHomebrewOutdated).toEqual([]);
    expect(deriveSections({ ...state, searchText: "unrelated" }).ignoredApps).toEqual([]);
    state.homebrewItems[0]!.appID = undefined;
    expect(deriveSections(state).ignoredApps).toEqual([]);
    expect(deriveSections(state).allHomebrewOutdated.map((item) => item.id)).toEqual([
      "cask:alternate-token"
    ]);
  });

  it("keeps independently ignored casks ignored and does not require an active app update", () => {
    const state = fixture();
    state.updates = [];
    state.ignoredHomebrewItemIDs = [state.homebrewItems[0]!.id];
    const sections = deriveSections(state);
    expect(sections.ignoredApps.map((app) => app.id)).toEqual(["app:example"]);
    expect(sections.homebrewIgnored.map((item) => item.id)).toEqual(["cask:alternate-token"]);
    expect(sections.allHomebrewOutdated).toEqual([]);
  });

  it.each([false, true])(
    "renders the ignored result and its unignore action (compact=%s)",
    (compact) => {
      const toggleIgnoredApp = vi.fn();
      window.baseline = { toggleIgnoredApp } as unknown as typeof window.baseline;
      render(
        <Dashboard
          compact={compact}
          searchActive
          onOpenSettings={() => undefined}
          snapshot={fixture()}
        />
      );
      const results = compact ? screen : within(screen.getByRole("dialog", { name: "Search" }));
      expect(results.getByText("Example Desktop")).toBeInTheDocument();
      expect(results.getByText(compact ? "Ignored" : "Ignored Apps")).toBeInTheDocument();
      expect(results.queryByText("No matches found.")).not.toBeInTheDocument();
      expect(results.queryByText("Homebrew Updates")).not.toBeInTheDocument();
      fireEvent.click(results.getByRole("button", { name: "Actions" }));
      fireEvent.click(screen.getByRole("menuitem", { name: "Unignore" }));
      expect(toggleIgnoredApp).toHaveBeenCalledWith("app:example");
    }
  );
});

describe("linked installed app search", () => {
  it.each([false, true])("finds the installed cask by app identity (compact=%s)", (compact) => {
    const state = fixture();
    state.updates = [];
    state.ignoredIDs = [];
    state.homebrewItems[0]!.isOutdated = false;
    state.searchText = "ORG.EXAMPLE.DESKTOP";
    const openApp = vi.fn();
    window.baseline = { openApp } as unknown as typeof window.baseline;
    render(
      <Dashboard compact={compact} searchActive onOpenSettings={() => undefined} snapshot={state} />
    );
    const results = compact ? screen : within(screen.getByRole("dialog", { name: "Search" }));
    expect(results.queryByText("No matches found.")).not.toBeInTheDocument();
    fireEvent.click(results.getByRole("button", { name: "Open app" }));
    expect(openApp).toHaveBeenCalledWith("app:example");
  });

  it("preserves ownership, independent ignore state, and active app updates for app-name searches", () => {
    const state = fixture();
    state.searchText = "example desktop";
    state.ignoredIDs = [];
    state.homebrewItems[0]!.isOutdated = false;
    // An app with its own update already has a result; do not add a duplicate.
    expect(deriveSections(state).homebrewInstalled).toEqual([]);
    state.updates = [];
    state.ignoredHomebrewItemIDs = [state.homebrewItems[0]!.id];
    expect(deriveSections(state).homebrewIgnored).toEqual(state.homebrewItems);
    state.homebrewItems[0]!.appID = undefined;
    expect(deriveSections(state).homebrewIgnored).toEqual([]);
    expect(deriveSections(state).installedApps).toEqual(state.apps);
  });
});
