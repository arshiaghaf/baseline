// SPDX-FileCopyrightText: 2026 Arshia Ghaf
// SPDX-License-Identifier: GPL-3.0-only

import type { MenuItemConstructorOptions } from "electron";
import type { UpdateStore } from "./updateStore";

export function trayMenuTemplate(options: {
  store: Pick<UpdateStore, "isRefreshing" | "refresh">;
  showMainWindow: () => void;
  showSettings: () => void;
  checkForUpdates: () => Promise<void>;
  isCheckingForUpdates: boolean;
  quit: () => void;
}): MenuItemConstructorOptions[] {
  return [
    {
      label: "Refresh",
      toolTip: "Check for updates to your installed apps and Homebrew items.",
      enabled: !options.store.isRefreshing,
      click: () => {
        if (!options.store.isRefreshing) {
          void options.store.refresh(false).catch((error: unknown) => {
            console.error("Could not refresh Baseline from the tray:", error);
          });
        }
      }
    },
    { type: "separator" },
    { label: "Open Baseline", click: options.showMainWindow },
    { label: "Settings", click: options.showSettings },
    { type: "separator" },
    {
      label: "Check for Updates",
      toolTip: "Check for a new version of Baseline itself.",
      enabled: !options.isCheckingForUpdates,
      click: () => {
        void options.checkForUpdates().catch((error: unknown) => {
          console.error("Could not check for Baseline updates from the tray:", error);
        });
      }
    },
    { type: "separator" },
    { label: "Quit", click: options.quit }
  ];
}
