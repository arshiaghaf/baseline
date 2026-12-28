// SPDX-FileCopyrightText: 2026 Arshia Ghaf
// SPDX-License-Identifier: GPL-3.0-only

import type {
  AppRecord,
  BaselineSnapshot,
  HomebrewCaskDiscoveryItem,
  HomebrewManagedItem,
  UpdateHistoryFields,
  UpdateRecord
} from "../../shared/domain";
import { compareNames, sortByName } from "../../shared/nameOrder";
import {
  homebrewItemForAppUpdate,
  indexHomebrewCasksByToken,
  isCask
} from "../../shared/homebrewAppLinking";

export function compareRecentRows(
  lhs: Pick<UpdateHistoryFields, "updatedAt" | "id">,
  rhs: Pick<UpdateHistoryFields, "updatedAt" | "id">
): number {
  const lhsTime = new Date(lhs.updatedAt).getTime();
  const rhsTime = new Date(rhs.updatedAt).getTime();
  const lhsSafeTime = Number.isFinite(lhsTime) ? lhsTime : 0;
  const rhsSafeTime = Number.isFinite(rhsTime) ? rhsTime : 0;
  if (lhsSafeTime !== rhsSafeTime) {
    return rhsSafeTime - lhsSafeTime;
  }
  return lhs.id.localeCompare(rhs.id);
}

export function combinedAvailableCount(derived: DerivedSections): number {
  return derived.availableApps.length + derived.allHomebrewOutdated.length;
}

export type DerivedSections = ReturnType<typeof deriveSections>;

export function deriveSections(
  snapshot: Pick<
    BaselineSnapshot,
    | "apps"
    | "updates"
    | "ignoredIDs"
    | "recentlyUpdated"
    | "homebrewItems"
    | "ignoredHomebrewItemIDs"
    | "homebrewRecentlyUpdated"
    | "searchText"
  >,
  surface: "desktop" | "menuPanel" = "desktop"
) {
  const term = snapshot.searchText.trim().toLowerCase();
  // The resting panel shows only updates. Search still uses the complete
  // inventory, even when the same query is entered through the panel.
  const fullInventory = surface === "desktop" || Boolean(term);
  const inventoryApps = fullInventory ? snapshot.apps : [];
  const inventoryItems = fullInventory ? snapshot.homebrewItems : [];
  const ignoredAppIDs = new Set(snapshot.ignoredIDs);
  const ignoredHomebrewIDs = new Set(snapshot.ignoredHomebrewItemIDs);
  let casksByToken: ReadonlyMap<string, HomebrewManagedItem> | undefined;
  const updatesByAppID = new Map<string, UpdateRecord>();
  for (const update of snapshot.updates) {
    if (update.source === "homebrew" && update.homebrewToken) {
      casksByToken ??= indexHomebrewCasksByToken(snapshot.homebrewItems);
      if (homebrewItemForAppUpdate(update, casksByToken)?.pinned) continue;
    }
    updatesByAppID.set(update.appID, update);
  }
  const appByID = new Map(inventoryApps.map((app) => [app.id, app]));
  const uninstallableAppIDs = new Set(
    inventoryItems.filter((item) => item.kind === "cask" && item.appID).map((item) => item.appID)
  );
  const appFilter = (app: AppRecord) =>
    !term ||
    app.displayName.toLowerCase().includes(term) ||
    app.bundleIdentifier?.toLowerCase().includes(term);
  // Installed cask apps are represented by their package row. Keep that row
  // discoverable by the app's own name or bundle ID without duplicating an app
  // that is already represented under updates or ignored.
  const matchesRepresentedApp = (item: HomebrewManagedItem) => {
    if (!isCask(item.kind) || !item.appID || updatesByAppID.has(item.appID)) return false;
    const app = appByID.get(item.appID);
    return app && !ignoredAppIDs.has(app.id) && appFilter(app);
  };
  const homebrewFilter = (item: HomebrewManagedItem) =>
    !term ||
    item.name.toLowerCase().includes(term) ||
    item.token.toLowerCase().includes(term) ||
    item.installedVersion.raw.toLowerCase().includes(term) ||
    item.latestVersion?.raw.toLowerCase().includes(term) ||
    matchesRepresentedApp(item);
  const matchingCaskAppIDs = new Set(
    inventoryItems
      .filter((item) => isCask(item.kind) && item.appID && homebrewFilter(item))
      .map((item) => item.appID)
  );

  const availableApps = snapshot.apps
    .filter((app) => updatesByAppID.has(app.id) && !ignoredAppIDs.has(app.id))
    .filter(appFilter)
    .sort((lhs, rhs) => sortByUpdateDate(lhs, rhs, updatesByAppID));
  const installedApps = inventoryApps
    .filter((app) => !updatesByAppID.has(app.id) && !ignoredAppIDs.has(app.id))
    .filter((app) => !uninstallableAppIDs.has(app.id))
    .filter(appFilter)
    .sort(sortByName);
  const ignoredApps = inventoryApps
    .filter((app) => ignoredAppIDs.has(app.id))
    .filter((app) => appFilter(app) || matchingCaskAppIDs.has(app.id))
    .sort(sortByName);
  const recentlyUpdatedApps = (fullInventory ? snapshot.recentlyUpdated : [])
    .map((record) => appByID.get(record.appID))
    .filter((app): app is AppRecord => {
      if (!app) {
        return false;
      }
      return !ignoredAppIDs.has(app.id) && !updatesByAppID.has(app.id);
    })
    .filter(appFilter);

  const homebrewOutdated = snapshot.homebrewItems
    .filter((item) => item.isOutdated && !item.pinned && !ignoredHomebrewIDs.has(item.id))
    .filter(homebrewFilter)
    .sort(sortHomebrewOutdated);
  const appsRepresentedOutsideHomebrew = term
    ? [...availableApps, ...ignoredApps]
    : snapshot.apps.filter((app) => updatesByAppID.has(app.id) || ignoredAppIDs.has(app.id));
  const representedAppIDs = new Set(appsRepresentedOutsideHomebrew.map((app) => app.id));
  const allHomebrewOutdated = homebrewOutdated.filter(
    (item) => !(isCask(item.kind) && item.appID && representedAppIDs.has(item.appID))
  );
  const homebrewInstalled = inventoryItems
    .filter((item) => (!item.isOutdated || item.pinned) && !ignoredHomebrewIDs.has(item.id))
    .filter(homebrewFilter)
    .sort(sortHomebrewInstalled);
  const homebrewIgnored = inventoryItems
    .filter((item) => ignoredHomebrewIDs.has(item.id))
    .filter(homebrewFilter)
    .sort(sortHomebrewInstalled);
  const recentlyIDs = new Set(
    (fullInventory ? snapshot.homebrewRecentlyUpdated : []).map((record) => record.itemID)
  );
  const homebrewRecentlyUpdated = homebrewInstalled.filter((item) => recentlyIDs.has(item.id));

  return {
    availableApps,
    installedApps,
    ignoredApps,
    recentlyUpdatedApps,
    homebrewOutdated,
    allHomebrewOutdated,
    homebrewInstalled,
    homebrewIgnored,
    homebrewRecentlyUpdated
  };
}

export function matchingAppForHomebrewItem(
  item: Pick<HomebrewManagedItem, "kind" | "token"> &
    Partial<
      Pick<HomebrewManagedItem, "appID" | "name" | "presentation"> &
        Pick<HomebrewCaskDiscoveryItem, "displayName">
    >,
  snapshot: BaselineSnapshot
): AppRecord | undefined {
  if (!isCask(item.kind)) {
    return undefined;
  }
  return item.appID ? snapshot.apps.find((app) => app.id === item.appID) : undefined;
}

export function uninstallableHomebrewItemForApp(
  app: AppRecord,
  snapshot: Pick<BaselineSnapshot, "homebrewItems">
): HomebrewManagedItem | undefined {
  return snapshot.homebrewItems.find(
    (item) => item.kind === "cask" && item.appID === app.id && item.caskMembershipVerified !== false
  );
}

export function sortByUpdateDate(
  lhs: AppRecord,
  rhs: AppRecord,
  updatesByAppID: Map<string, UpdateRecord>
): number {
  const left = new Date(
    updatesByAppID.get(lhs.id)?.releaseDate ?? updatesByAppID.get(lhs.id)?.checkedAt ?? 0
  ).getTime();
  const right = new Date(
    updatesByAppID.get(rhs.id)?.releaseDate ?? updatesByAppID.get(rhs.id)?.checkedAt ?? 0
  ).getTime();
  return right - left || sortByName(lhs, rhs);
}

export function sortHomebrewOutdated(lhs: HomebrewManagedItem, rhs: HomebrewManagedItem): number {
  const left = new Date(lhs.releaseDate ?? 0).getTime();
  const right = new Date(rhs.releaseDate ?? 0).getTime();
  return right - left || compareNames(lhs.name, rhs.name);
}

export function sortHomebrewInstalled(lhs: HomebrewManagedItem, rhs: HomebrewManagedItem): number {
  return lhs.kind.localeCompare(rhs.kind) || compareNames(lhs.name, rhs.name);
}
