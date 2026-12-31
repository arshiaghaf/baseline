// SPDX-FileCopyrightText: 2026 Arshia Ghaf
// SPDX-License-Identifier: GPL-3.0-only

import type { PermissionGuideAction, PermissionGuideInfo } from "./permissionGuide";
import type {
  BaselineSnapshot,
  PersistedSnapshot,
  HomebrewCaskDiscoveryItem,
  HomebrewManagedItem,
  MenuTab,
  ToolStatus
} from "./domain";
import type { SnapshotProgressEvent } from "./domain";
import type { AppMetadata } from "./appMetadata";
import type { HomebrewDiagnosticsRequest, HomebrewDiagnosticsReport } from "./homebrewDiagnostics";
import type { HomebrewInstalledContext } from "./homebrewInstalledContext";
import type { ReleaseNotesRequest, ReleaseNotesResult } from "./releaseNotes";

export type WindowRoute = "main" | "menubar" | "settings" | "permission-guide";
export type MainWindowRoute = Extract<WindowRoute, "main" | "settings">;
export type CollapsibleSectionKind = "app" | "homebrew";
export const menuPanelMaximumHeight = 560;

export const ipcChannels = {
  permissionGuide: "baseline:permissionGuide",
  getSnapshot: "baseline:getSnapshot",
  getReleaseNotes: "baseline:getReleaseNotes",
  cancelReleaseNotes: "baseline:cancelReleaseNotes",
  getAppMetadata: "baseline:getAppMetadata",
  checkForBaselineUpdates: "baseline:checkForBaselineUpdates",
  getDiagnostics: "baseline:getDiagnostics",
  collectHomebrewDiagnostics: "baseline:collectHomebrewDiagnostics",
  getHomebrewInstalledContext: "baseline:getHomebrewInstalledContext",
  getToolStatus: "baseline:getToolStatus",
  refreshToolStatus: "baseline:refreshToolStatus",
  cleanUpHomebrew: "baseline:cleanUpHomebrew",
  refresh: "baseline:refresh",
  setSearchText: "baseline:setSearchText",
  setSelectedTab: "baseline:setSelectedTab",
  toggleCollapsedSection: "baseline:toggleCollapsedSection",
  updatePreferences: "baseline:updatePreferences",
  acknowledgeProfileStatsReset: "baseline:acknowledgeProfileStatsReset",
  dismissOperationFailure: "baseline:dismissOperationFailure",
  toggleIgnoredApp: "baseline:toggleIgnoredApp",
  toggleIgnoredHomebrew: "baseline:toggleIgnoredHomebrew",
  performAppUpdate: "baseline:performAppUpdate",
  performHomebrewUpdate: "baseline:performHomebrewUpdate",
  performHomebrewUpdateAll: "baseline:performHomebrewUpdateAll",
  installHomebrewItem: "baseline:installHomebrewItem",
  uninstallHomebrewItem: "baseline:uninstallHomebrewItem",
  respondToHomebrewStep: "baseline:respondToHomebrewStep",
  openApp: "baseline:openApp",
  openExternal: "baseline:openExternal",
  chooseDirectory: "baseline:chooseDirectory",
  removeDirectory: "baseline:removeDirectory",
  copyOperationFailure: "baseline:copyOperationFailure",
  copyDiagnostics: "baseline:copyDiagnostics",
  setMenuPanelHeight: "baseline:setMenuPanelHeight",
  showMainWindow: "baseline:showMainWindow",
  showSettings: "baseline:showSettings",
  snapshotChanged: "baseline:snapshotChanged",
  menuPanelMeasure: "baseline:menuPanelMeasure",
  snapshotProgress: "baseline:snapshotProgress"
} as const;

// Keep the writable IPC allowlist explicit; the persisted schema owns field types.
export type PreferencePatch = Partial<
  Pick<
    PersistedSnapshot,
    | "collapsedAppSectionIDs"
    | "collapsedHomebrewSectionIDs"
    | "welcomeDismissed"
    | "updateIntroductionDismissed"
    | "autoRefreshEnabled"
    | "refreshIntervalMinutes"
    | "appearancePreference"
    | "appStoreRegion"
    | "useMasForAppStoreUpdates"
    | "showMenuBarIcon"
    | "showDockIcon"
  >
>;

export type SnapshotAcknowledgement = Required<Pick<BaselineSnapshot, "snapshotRevision">>;

export type SearchEditAcknowledgement = SnapshotAcknowledgement & { requestID: string };

export type BaselineAPI = {
  permissionGuide(action: PermissionGuideAction): Promise<PermissionGuideInfo>;
  getSnapshot(): Promise<BaselineSnapshot>;
  getReleaseNotes(request: ReleaseNotesRequest): Promise<ReleaseNotesResult>;
  cancelReleaseNotes(requestID: string): Promise<void>;
  getAppMetadata(): Promise<AppMetadata>;
  checkForBaselineUpdates(): Promise<void>;
  getDiagnostics(): Promise<string>;
  collectHomebrewDiagnostics(
    request?: HomebrewDiagnosticsRequest
  ): Promise<HomebrewDiagnosticsReport>;
  getHomebrewInstalledContext(itemID: string): Promise<HomebrewInstalledContext | undefined>;
  getToolStatus(): Promise<ToolStatus>;
  refreshToolStatus(): Promise<void>;
  cleanUpHomebrew(): Promise<string>;
  refresh(lightweight?: boolean, forceAppDiscovery?: boolean): Promise<void>;
  setSearchText(searchText: string, requestID?: string): Promise<SearchEditAcknowledgement | void>;
  toggleCollapsedSection(kind: CollapsibleSectionKind, sectionID: string): Promise<void>;
  setSelectedTab(tab: MenuTab): Promise<void>;
  updatePreferences(
    patch: PreferencePatch,
    acknowledge?: boolean
  ): Promise<SnapshotAcknowledgement | void>;
  acknowledgeProfileStatsReset(): Promise<void>;
  dismissOperationFailure(id: string): Promise<void>;
  toggleIgnoredApp(appID: string): Promise<void>;
  toggleIgnoredHomebrew(itemID: string): Promise<void>;
  performAppUpdate(appID: string): Promise<void>;
  performHomebrewUpdate(itemID: string): Promise<void>;
  performHomebrewUpdateAll(itemIDs?: string[]): Promise<void>;
  installHomebrewItem(item: HomebrewCaskDiscoveryItem): Promise<void>;
  uninstallHomebrewItem(itemID: string): Promise<void>;
  respondToHomebrewStep(
    id: string,
    action: NonNullable<import("./domain").HomebrewStep["action"]> | "dismiss"
  ): Promise<boolean>;
  openApp(appID: string): Promise<void>;
  openExternal(url: string): Promise<boolean>;
  chooseDirectory(): Promise<string | undefined>;
  removeDirectory(path: string): Promise<void>;
  copyOperationFailure(id: string, attemptID: string): Promise<boolean>;
  copyDiagnostics(): Promise<void>;
  onMenuPanelMeasure(callback: (opening: number) => void): () => void;
  setMenuPanelHeight(height: number, width: number, opening?: number): Promise<void>;
  showMainWindow(): Promise<void>;
  showSettings(): Promise<void>;
  onSnapshotChanged(callback: (snapshot: BaselineSnapshot) => void): () => void;
  onSnapshotProgress(callback: (event: SnapshotProgressEvent) => void): () => void;
};

export type {
  AppMetadata,
  BaselineSnapshot,
  HomebrewCaskDiscoveryItem,
  HomebrewManagedItem,
  ToolStatus
};
