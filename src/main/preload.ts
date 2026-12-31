// SPDX-FileCopyrightText: 2026 Arshia Ghaf
// SPDX-License-Identifier: GPL-3.0-only

import { contextBridge, ipcRenderer } from "electron";
import { ipcChannels, type BaselineAPI, type PreferencePatch } from "../shared/ipc";
import type { HomebrewCaskDiscoveryItem } from "../shared/domain";

const api: BaselineAPI = {
  permissionGuide: (action) => ipcRenderer.invoke(ipcChannels.permissionGuide, action),
  dismissOperationFailure: (id) => ipcRenderer.invoke(ipcChannels.dismissOperationFailure, id),
  onSnapshotProgress: (callback) => {
    const listener = (
      _event: Electron.IpcRendererEvent,
      progress: Parameters<typeof callback>[0]
    ) => callback(progress);
    ipcRenderer.on(ipcChannels.snapshotProgress, listener);
    return () => ipcRenderer.off(ipcChannels.snapshotProgress, listener);
  },
  getSnapshot: () => ipcRenderer.invoke(ipcChannels.getSnapshot),
  getReleaseNotes: (request) => ipcRenderer.invoke(ipcChannels.getReleaseNotes, request),
  cancelReleaseNotes: (requestID) => ipcRenderer.invoke(ipcChannels.cancelReleaseNotes, requestID),
  getAppMetadata: () => ipcRenderer.invoke(ipcChannels.getAppMetadata),
  checkForBaselineUpdates: () => ipcRenderer.invoke(ipcChannels.checkForBaselineUpdates),
  getDiagnostics: () => ipcRenderer.invoke(ipcChannels.getDiagnostics),
  collectHomebrewDiagnostics: (request) =>
    ipcRenderer.invoke(ipcChannels.collectHomebrewDiagnostics, request),
  getHomebrewInstalledContext: (itemID) =>
    ipcRenderer.invoke(ipcChannels.getHomebrewInstalledContext, itemID),
  getToolStatus: () => ipcRenderer.invoke(ipcChannels.getToolStatus),
  cleanUpHomebrew: () => ipcRenderer.invoke(ipcChannels.cleanUpHomebrew),
  refreshToolStatus: () => ipcRenderer.invoke(ipcChannels.refreshToolStatus),
  refresh: (lightweight?: boolean, forceAppDiscovery?: boolean) =>
    ipcRenderer.invoke(ipcChannels.refresh, lightweight, forceAppDiscovery),
  setSearchText: (searchText: string, requestID?: string) =>
    ipcRenderer.invoke(ipcChannels.setSearchText, searchText, requestID),
  toggleCollapsedSection: (kind, sectionID) =>
    ipcRenderer.invoke(ipcChannels.toggleCollapsedSection, kind, sectionID),
  setSelectedTab: (tab) => ipcRenderer.invoke(ipcChannels.setSelectedTab, tab),
  updatePreferences: (patch: PreferencePatch, acknowledge?: boolean) =>
    ipcRenderer.invoke(ipcChannels.updatePreferences, patch, acknowledge),
  acknowledgeProfileStatsReset: () => ipcRenderer.invoke(ipcChannels.acknowledgeProfileStatsReset),
  toggleIgnoredApp: (appID: string) => ipcRenderer.invoke(ipcChannels.toggleIgnoredApp, appID),
  toggleIgnoredHomebrew: (itemID: string) =>
    ipcRenderer.invoke(ipcChannels.toggleIgnoredHomebrew, itemID),
  performAppUpdate: (appID: string) => ipcRenderer.invoke(ipcChannels.performAppUpdate, appID),
  performHomebrewUpdate: (itemID: string) =>
    ipcRenderer.invoke(ipcChannels.performHomebrewUpdate, itemID),
  performHomebrewUpdateAll: (itemIDs?: string[]) =>
    ipcRenderer.invoke(ipcChannels.performHomebrewUpdateAll, itemIDs),
  installHomebrewItem: (item: HomebrewCaskDiscoveryItem) =>
    ipcRenderer.invoke(ipcChannels.installHomebrewItem, item),
  uninstallHomebrewItem: (itemID: string) =>
    ipcRenderer.invoke(ipcChannels.uninstallHomebrewItem, itemID),
  respondToHomebrewStep: (id, action) =>
    ipcRenderer.invoke(ipcChannels.respondToHomebrewStep, id, action),
  openApp: (appID: string) => ipcRenderer.invoke(ipcChannels.openApp, appID),
  openExternal: (url: string) => ipcRenderer.invoke(ipcChannels.openExternal, url),
  chooseDirectory: () => ipcRenderer.invoke(ipcChannels.chooseDirectory),
  removeDirectory: (path: string) => ipcRenderer.invoke(ipcChannels.removeDirectory, path),
  copyOperationFailure: (id, attemptID) =>
    ipcRenderer.invoke(ipcChannels.copyOperationFailure, id, attemptID),
  copyDiagnostics: () => ipcRenderer.invoke(ipcChannels.copyDiagnostics),
  onMenuPanelMeasure: (callback) => {
    const listener = (_event: Electron.IpcRendererEvent, opening: number) => callback(opening);
    ipcRenderer.on(ipcChannels.menuPanelMeasure, listener);
    return () => ipcRenderer.off(ipcChannels.menuPanelMeasure, listener);
  },
  setMenuPanelHeight: (height, width, opening) =>
    ipcRenderer.invoke(ipcChannels.setMenuPanelHeight, height, width, opening),
  showMainWindow: () => ipcRenderer.invoke(ipcChannels.showMainWindow),
  showSettings: () => ipcRenderer.invoke(ipcChannels.showSettings),
  onSnapshotChanged: (callback) => {
    const listener = (
      _event: Electron.IpcRendererEvent,
      snapshot: Awaited<ReturnType<BaselineAPI["getSnapshot"]>>
    ) => {
      callback(snapshot);
    };
    ipcRenderer.on(ipcChannels.snapshotChanged, listener);
    return () => ipcRenderer.off(ipcChannels.snapshotChanged, listener);
  }
};

contextBridge.exposeInMainWorld("baseline", api);
