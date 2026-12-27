// SPDX-FileCopyrightText: 2026 Arshia Ghaf
// SPDX-License-Identifier: GPL-3.0-only

import { performPermissionGuideAction } from "./permissionGuide";
import { configureAdminAskpass, focusAdminAskpass } from "./adminAskpassRuntime";
import { confirmHomebrewCleanup } from "./homebrewCleanupConfirmation";
import {
  app,
  BrowserWindow,
  clipboard,
  dialog,
  ipcMain,
  Menu,
  nativeTheme,
  nativeImage,
  powerMonitor,
  screen,
  shell,
  Tray
} from "electron";
import path from "node:path";
import { realpath } from "node:fs/promises";
import { pathToFileURL } from "node:url";
import electronEntrypoints from "../../build-support/electron-entrypoints.json";
import { appMetadata } from "./appMetadata";
import { openAppBundle } from "./appOpener";
import { renderDiagnostics } from "../shared/diagnostics";
import type {
  AppearancePreference,
  BaselineSnapshot,
  HomebrewCaskDiscoveryItem,
  MenuTab
} from "../shared/domain";
import { trayUpdateTitle } from "./trayStatus";
import { ipcChannels, type PreferencePatch } from "../shared/ipc";
import { isAllowedExternalURL } from "../shared/security";
import { SnapshotPersistence } from "./persistence";
import { calculateTrayWindowBounds } from "./trayWindowPosition";
import { UpdateStore } from "./updateStore";
import { catalogueCacheDirectory } from "./catalogueCacheDirectory";
import { isTrustedBackendSender } from "./backendIpcAuthorization";
import { backendIpcRegistrar } from "./backendIpc";
import type { HomebrewDiagnosticsRequest } from "../shared/homebrewDiagnostics";
import { trayMenuTemplate } from "./trayMenu";
import { SelfUpdateScheduler } from "./selfUpdateScheduler";
import { SelfUpdateClient } from "./selfUpdateClient";
import { SignedSelfUpdater } from "./signedSelfUpdater";
import { CLIService } from "./cliService";
import { startCLIServer } from "./cliServer";
import { ReleaseNotesService } from "./releaseNotesService";
import { ReleaseNotesRequests } from "./releaseNotesRequests";

declare const MAIN_WINDOW_VITE_DEV_SERVER_URL: string | undefined;
declare const MAIN_WINDOW_VITE_NAME: string;

let mainWindow: BrowserWindow | undefined;
let mainWindowNavigation: { window: BrowserWindow; route: "main" | "settings" } | undefined;
let menuWindow: BrowserWindow | undefined;
let permissionGuideWindow: BrowserWindow | undefined;
let tray: Tray | undefined;
let trayBaseIcon: Electron.NativeImage | undefined;
let trayRefreshIcon: Electron.NativeImage | undefined;
let store: UpdateStore;
const releaseNotesRequests = new ReleaseNotesRequests(
  new ReleaseNotesService({ getSnapshot: () => store.getSnapshot() })
);
let isQuitting = false;
let quitTask: Promise<void> | undefined;
let quitNoticeOpen = false;
let dockShowTask: Promise<void> | undefined;
let lastDockShowTime = -Infinity;
let dockHideTimer: ReturnType<typeof setTimeout> | undefined;
let selfUpdateCheckOpen = false;
let selfUpdateScheduler: SelfUpdateScheduler | undefined;
let signedSelfUpdater: SignedSelfUpdater | undefined;
let metadata: ReturnType<typeof appMetadata>;
let cliService: CLIService | undefined;
let closeCLI: (() => Promise<void>) | undefined;
let cliBackground = process.argv.includes("--baseline-cli-background");
let backgroundChecksStarted = false;
let profileStatsVerificationStarted = false;
// Enough for the initial status / Retry button, but smaller than the populated
// shell even with both lists collapsed. A cold opening therefore only grows.
const menuWindowLoadingSize = { width: 440, height: 72 };
let latestMenuMeasurement: { width: number; height: number } | undefined;
let menuOpening = 0;
let pendingMenuOpen: ReturnType<typeof setTimeout> | undefined;
let openMenuHeight = menuWindowLoadingSize.height;

const trayRefreshIconDataURL =
  "data:image/png;base64," +
  "iVBORw0KGgoAAAANSUhEUgAAABAAAAAQCAYAAAAf8/9hAAAAAXNSR0IArs4c6QAAAERlWElmTU0AKgAAAAgAAYdpAAQAAAABAAAAGgAAAAAAA6ABAAMAAAABAAEAAKACAAQAAAABAAAAEKADAAQAAAABAAAAEAAAAAA0VXHyAAABIklEQVQ4EaWSP2pCQRCHTUidAySkCgErb5DSVBZapfIeOY6FjVYWgeANklIFCYiNSPAMFonf99wF9+3zD+QH3467+2acnZla7Z+6Cv6vwQ6CbWBb8Bj2C+wIvsM+M0NO5B7e4Q/W8BH4wf5CH24hk85j2MAcmnAoM+2AgSaQBdF5C1PowjNU6YFDg5hJoi92ph1ZJbfpxkx8Tj09vnznc8ziTZdrF2QXYieKgxOLWVqHJ7+5cUEvcAexjZ6dUq98aTqmFeeifH92b0EsjAU6Jgsbi6z9LH9oa8zCVlXJ1nZhBrbc1idyOCyOQdpQfo7D5ZA5bDo7fJkMYiY+x0BxlNf8Nm3H3HGPo5/9C3eFrIlZFK3CLkFnJ1XFll/atb1X1boDYBs/6p2bHjwAAAAASUVORK5CYII=";

const isDevelopment = !app.isPackaged;
const preloadPath = path.join(__dirname, path.basename(electronEntrypoints.preload));

if (process.env.BASELINE_USER_DATA_DIR) {
  app.setPath("userData", process.env.BASELINE_USER_DATA_DIR);
}

const hasSingleInstanceLock = app.requestSingleInstanceLock({ cliBackground });

if (!hasSingleInstanceLock) {
  app.quit();
} else {
  app.on("second-instance", (_event, _argv, _cwd, data) => {
    if ((data as { cliBackground?: boolean } | undefined)?.cliBackground === true) return;
    cliBackground = false;
    if (store) {
      syncAppVisibility(store.getSnapshot());
      showMainWindow("main");
      startChecksAfterCLILaunch();
    }
  });
}

if (hasSingleInstanceLock) {
  void app.whenReady().then(async () => {
    metadata = appMetadata(app);
    app.setAboutPanelOptions({
      applicationVersion: metadata.version,
      version: metadata.buildNumber,
      copyright: "© 2026 Arshia Ghaf"
    });

    if (app.isPackaged) {
      await configureAdminAskpass(path.join(process.resourcesPath, "admin-askpass"));
    }

    const persistence = new SnapshotPersistence(app.getPath("userData"));
    const persisted = await persistence.load().catch(() => {
      const message = "Baseline couldn’t read your saved data.";
      const detail = "Check your storage and file permissions, then reopen Baseline.";
      if (cliBackground) console.error(message, detail);
      else dialog.showErrorBox(message, detail);
      app.quit();
    });
    if (!persisted) return;
    applyAppearancePreference(persisted.appearancePreference);
    const updater = new SignedSelfUpdater({
      bundlePath: app.isPackaged
        ? await realpath(path.resolve(process.resourcesPath, "../.."))
        : "",
      resourcesPath: process.resourcesPath,
      home: app.getPath("home"),
      packaged: app.isPackaged,
      isolatedProfile: Boolean(process.env.BASELINE_USER_DATA_DIR)
    });
    signedSelfUpdater = updater;
    store = new UpdateStore({
      clients: { selfUpdate: new SelfUpdateClient(() => updater.probe()) },
      persistence,
      persisted,
      catalogueCacheRoot: catalogueCacheDirectory(
        app.getPath("home"),
        app.getPath("userData"),
        Boolean(process.env.BASELINE_USER_DATA_DIR)
      ),
      openExternalURL: async (url) => {
        if (!isAllowedExternalURL(url)) {
          return false;
        }
        await shell.openExternal(url);
        return true;
      },
      openAppBundle,
      currentAppVersion: metadata.version,
      currentAppIdentity: {
        bundleIdentifier: "com.arshiaghaf.baseline",
        bundlePath: app.isPackaged
          ? await realpath(path.resolve(path.dirname(app.getPath("exe")), "../..")).catch(() =>
              path.resolve(path.dirname(app.getPath("exe")), "../..")
            )
          : undefined
      }
    });

    selfUpdateScheduler = new SelfUpdateScheduler(() => store.checkForSelfUpdate());
    if (!cliBackground) createMainWindow("main");
    else app.dock?.hide();
    wireStoreEvents();
    wireIpc();
    if (!cliBackground) void verifyProfileStatsIntegrityAfterLaunch();
    syncAppVisibility(store.getSnapshot());
    cliService = new CLIService(store, metadata.version);
    app.on("activate", () => {
      cliBackground = false;
      syncAppVisibility(store.getSnapshot());
      startChecksAfterCLILaunch();
      if (process.env.BASELINE_SKIP_INITIAL_REFRESH !== "1") selfUpdateScheduler?.request();
      if (!mainWindow) {
        createMainWindow("main");
      } else {
        showWindow(mainWindow);
      }
    });
    powerMonitor.on("resume", () => {
      if (!backgroundChecksStarted) return;
      selfUpdateScheduler?.request(true);
      store.catchUpAutoRefresh();
    });
    powerMonitor.on("unlock-screen", () => {
      if (backgroundChecksStarted) store.catchUpAutoRefresh();
    });

    closeCLI = await startCLIServer(app.getPath("userData"), cliService).catch((error: unknown) => {
      console.error("Could not start the local CLI backend:", error);
      return undefined;
    });
    // A user may activate the GUI while the CLI socket is being initialized.
    // Its activation handler already started the checks in that case.
    if (backgroundChecksStarted) return;
    if (cliBackground || process.env.BASELINE_SKIP_INITIAL_REFRESH === "1") {
      store.emit("snapshot", store.getSnapshot());
    } else {
      backgroundChecksStarted = true;
      selfUpdateScheduler.start();
      await store.start().catch((error: unknown) => {
        console.error("Could not check update tools:", error);
      });
    }
  });
}

function startChecksAfterCLILaunch(): void {
  if (backgroundChecksStarted || process.env.BASELINE_SKIP_INITIAL_REFRESH === "1") return;
  backgroundChecksStarted = true;
  void verifyProfileStatsIntegrityAfterLaunch();
  selfUpdateScheduler?.start();
  void store.start().catch((error: unknown) => {
    console.error("Could not check update tools:", error);
  });
}

app.on("window-all-closed", () => undefined);
app.on("will-quit", () => {
  cliService?.close();
  void closeCLI?.();
  selfUpdateScheduler?.dispose();
  signedSelfUpdater?.dispose();
});
app.on("before-quit", (event) => {
  if (isQuitting || !store) return;
  event.preventDefault();
  if (store.hasActiveUpdateOperation()) {
    // Keep the existing wait-before-quit policy. A waiting dialog must stay
    // reachable so the user can answer or cancel, then quit after reconciliation.
    if (focusCurrentAdminPrompt()) return;
    if (!quitNoticeOpen) {
      quitNoticeOpen = true;
      void dialog
        .showMessageBox({
          type: "info",
          message: "An app or Homebrew operation is still running",
          detail:
            "Wait for the current check, update, installation, removal, or Homebrew cleanup to finish, then quit Baseline.",
          buttons: ["OK"]
        })
        .finally(() => {
          quitNoticeOpen = false;
        });
    }
    return;
  }
  quitTask ??= store
    .prepareToQuit()
    .then((readyToQuit) => {
      if (!readyToQuit) {
        quitTask = undefined;
        app.quit();
        return;
      }
      if (dockHideTimer) clearTimeout(dockHideTimer);
      isQuitting = true;
      app.quit();
    })
    .catch(() => {
      quitTask = undefined;
      void dialog.showMessageBox({
        type: "error",
        message: "Baseline could not finish saving",
        detail: "Try quitting again after the current save finishes.",
        buttons: ["OK"]
      });
    });
});
app.on("did-resign-active", hideMenuWindowForNativeDismissal);

async function verifyProfileStatsIntegrityAfterLaunch(): Promise<void> {
  if (profileStatsVerificationStarted) return;
  profileStatsVerificationStarted = true;
  try {
    await store.verifyProfileStatsIntegrity();
  } catch {
    // Profile stats should never block app launch or normal update checks.
  }
}

function createMainWindow(route: "main" | "settings"): BrowserWindow {
  if (mainWindow) {
    return mainWindow;
  }

  mainWindow = new BrowserWindow({
    width: 1042,
    height: 759,
    minWidth: 660,
    minHeight: 620,
    title: "Baseline",
    titleBarStyle: "hiddenInset",
    trafficLightPosition: { x: 14, y: 14 },
    vibrancy: "sidebar",
    visualEffectState: "active",
    transparent: true,
    backgroundColor: "#00000000",
    show: false,
    webPreferences: {
      preload: preloadPath,
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false
    }
  });

  mainWindow.on("close", handleMainWindowClose);
  const notesSenderID = mainWindow.webContents.id;
  mainWindow.webContents.once("destroyed", () => releaseNotesRequests.close(notesSenderID));
  mainWindow.on("closed", () => {
    mainWindow = undefined;
    mainWindowNavigation = undefined;
  });
  navigateMainWindow(mainWindow, route);
  mainWindow.once("ready-to-show", () => showWindow(mainWindow));
  return mainWindow;
}

function showPermissionGuide(): void {
  if (permissionGuideWindow && !permissionGuideWindow.isDestroyed()) {
    permissionGuideWindow.showInactive();
    return;
  }
  const area = screen.getDisplayNearestPoint(screen.getCursorScreenPoint()).workArea;
  const width = Math.min(480, area.width);
  const height = Math.min(252, area.height);
  const window = new BrowserWindow({
    width,
    height,
    x: Math.round(area.x + (area.width - width) / 2),
    y: Math.max(area.y, area.y + area.height - height - 24),
    minWidth: Math.min(320, width),
    minHeight: Math.min(144, height),
    title: "App Management help",
    frame: false,
    type: process.platform === "darwin" ? "panel" : undefined,
    vibrancy: "popover",
    visualEffectState: "active",
    transparent: true,
    backgroundColor: "#00000000",
    resizable: false,
    skipTaskbar: true,
    show: false,
    alwaysOnTop: true,
    minimizable: false,
    maximizable: false,
    fullscreenable: false,
    webPreferences: {
      preload: preloadPath,
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false
    }
  });
  permissionGuideWindow = window;
  let displayed = false;
  window.on("closed", () => {
    if (displayed)
      void store.updatePreferences({ updateIntroductionDismissed: true }).catch(() => {});
    if (permissionGuideWindow === window) permissionGuideWindow = undefined;
  });
  const clamp = () => {
    if (window.isDestroyed()) return;
    const bounds = window.getBounds();
    const area = screen.getDisplayMatching(bounds).workArea;
    window.setMinimumSize(Math.min(320, area.width), Math.min(144, area.height));
    window.setBounds({
      x: Math.max(area.x, Math.min(bounds.x, area.x + area.width - bounds.width)),
      y: Math.max(area.y, Math.min(bounds.y, area.y + area.height - bounds.height)),
      width: Math.min(bounds.width, area.width),
      height: Math.min(bounds.height, area.height)
    });
  };
  screen.on("display-metrics-changed", clamp);
  screen.on("display-removed", clamp);
  window.on("closed", () => {
    screen.removeListener("display-metrics-changed", clamp);
    screen.removeListener("display-removed", clamp);
  });
  void loadRenderer(window, "permission-guide")
    .then(() => {
      if (!window.isDestroyed()) {
        window.showInactive();
        displayed = true;
      }
    })
    .catch(() => {
      if (!window.isDestroyed()) window.close();
    });
}

let permissionGuideFitRevision = 0;
async function fitPermissionGuide(): Promise<void> {
  const window = permissionGuideWindow;
  if (!window || window.isDestroyed()) return;
  const revision = ++permissionGuideFitRevision;
  const measured: unknown = await window.webContents
    .executeJavaScript('document.querySelector(".permission-guide")?.scrollHeight')
    .catch(() => undefined);
  if (
    window.isDestroyed() ||
    permissionGuideWindow !== window ||
    revision !== permissionGuideFitRevision ||
    typeof measured !== "number" ||
    !Number.isFinite(measured) ||
    measured <= 0
  )
    return;
  const bounds = window.getBounds();
  const area = screen.getDisplayMatching(bounds).workArea;
  const height = Math.min(area.height, Math.max(144, Math.ceil(measured) + 2));
  // Keep the existing bottom edge, including after the user moves the guide.
  window.setBounds({
    ...bounds,
    height,
    y: Math.max(area.y, Math.min(bounds.y + bounds.height - height, area.y + area.height - height))
  });
}

function createMenuWindow(): BrowserWindow {
  if (menuWindow) {
    return menuWindow;
  }

  menuWindow = new BrowserWindow({
    ...menuWindowLoadingSize,
    resizable: false,
    movable: true,
    title: "Baseline",
    vibrancy: "popover",
    visualEffectState: "active",
    transparent: true,
    backgroundColor: "#00000000",
    show: false,
    frame: false,
    // A native panel takes keyboard focus without activating Baseline or
    // leaving the user's current full-screen Space.
    type: process.platform === "darwin" ? "panel" : undefined,
    fullscreenable: false,
    skipTaskbar: true,
    webPreferences: {
      preload: preloadPath,
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false
    }
  });

  menuWindow.on("blur", hideMenuWindowForNativeDismissal);
  const notesSenderID = menuWindow.webContents.id;
  menuWindow.webContents.once("destroyed", () => releaseNotesRequests.close(notesSenderID));
  screen.on("display-metrics-changed", handleMenuDisplayMetrics);
  screen.on("display-removed", fitMenuWindow);
  menuWindow.on("closed", () => {
    screen.removeListener("display-metrics-changed", handleMenuDisplayMetrics);
    screen.removeListener("display-removed", fitMenuWindow);
    cancelMenuOpening();
    menuWindow = undefined;
    latestMenuMeasurement = undefined;
    openMenuHeight = menuWindowLoadingSize.height;
  });

  const window = menuWindow;
  // A crashed renderer can leave its native panel alive. Discard it just as
  // we do for a failed initial load; only reopen when the user clicks again.
  window.webContents.once("render-process-gone", () => {
    if (menuWindow === window && !window.isDestroyed()) window.destroy();
  });
  void loadRenderer(window, "menubar").catch((error: unknown) => {
    if (menuWindow !== window) return;
    console.error("Could not open the Baseline menu bar:", error);
    // Do not retain a broken renderer. The next tray click can retry.
    window.destroy();
  });
  return window;
}

async function loadRenderer(
  window: BrowserWindow,
  route: "main" | "menubar" | "settings" | "permission-guide"
): Promise<void> {
  if (MAIN_WINDOW_VITE_DEV_SERVER_URL) {
    await window.loadURL(`${MAIN_WINDOW_VITE_DEV_SERVER_URL}#/${route}`);
  } else {
    await window.loadFile(path.join(__dirname, `../renderer/${MAIN_WINDOW_VITE_NAME}/index.html`), {
      hash: `/${route}`
    });
  }
}

function createTray(): void {
  if (tray) {
    return;
  }
  trayBaseIcon = nativeImage.createFromDataURL(
    "data:image/svg+xml;charset=utf-8," +
      encodeURIComponent(
        `<svg xmlns="http://www.w3.org/2000/svg" width="18" height="18" viewBox="0 0 18 18"><path fill="black" d="M9 1.5a7.5 7.5 0 1 0 0 15 7.5 7.5 0 0 0 0-15Zm0 2.2 4.7 8.1H4.3L9 3.7Z"/></svg>`
      )
  );
  trayBaseIcon.setTemplateImage(true);
  trayRefreshIcon = nativeImage.createFromDataURL(trayRefreshIconDataURL);
  trayRefreshIcon.setTemplateImage(true);

  tray = new Tray(trayBaseIcon);

  tray.setToolTip("Baseline");
  tray.on("click", toggleMenuWindow);
  tray.on("right-click", () => {
    hideMenuWindow();
    tray?.popUpContextMenu(createTrayContextMenu());
  });
}

function createTrayContextMenu(): Menu {
  return Menu.buildFromTemplate(
    trayMenuTemplate({
      store,
      showMainWindow: () => showMainWindow("main"),
      showSettings: () => showMainWindow("settings"),
      checkForUpdates: checkForBaselineUpdates,
      isCheckingForUpdates: selfUpdateCheckOpen,
      quit: () => app.quit()
    })
  );
}

async function checkForBaselineUpdates(): Promise<void> {
  if (selfUpdateCheckOpen || isQuitting || quitTask) return;
  selfUpdateCheckOpen = true;
  try {
    const updater = signedSelfUpdater;
    if (updater && (await updater.available())) {
      await updater.check(
        () => store.prepareToQuit(),
        () => {
          if (dockHideTimer) clearTimeout(dockHideTimer);
          isQuitting = true;
          app.quit();
        }
      );
      return;
    }
    if (isQuitting || quitTask) return;
    // Unavailable installations get an explicit manual recovery choice,
    // never a second updater. Availability also comes from Sparkle.
    const result = await dialog.showMessageBox({
      type: "info",
      message: "In-app updating is unavailable for this installation",
      detail:
        "Use a supported installation in Applications, or download the latest release manually.",
      buttons: ["Open releases", "Later"],
      defaultId: 1,
      cancelId: 1
    });
    if (result.response === 0 && !isQuitting && !quitTask)
      await store.openExternal("https://github.com/arshiaghaf/baseline/releases/latest");
  } catch {
    if (!isQuitting && !quitTask) {
      const response = await dialog.showMessageBox({
        type: "error",
        message: "Baseline could not complete the update check",
        detail:
          "Finish any active operations and try again. You can also download the latest release manually.",
        buttons: ["Open releases", "Later"],
        defaultId: 1,
        cancelId: 1
      });
      if (response.response === 0 && !isQuitting && !quitTask)
        await store.openExternal("https://github.com/arshiaghaf/baseline/releases/latest");
    }
  } finally {
    selfUpdateCheckOpen = false;
  }
}

function destroyTray(): void {
  menuWindow?.destroy();
  menuWindow = undefined;
  tray?.destroy();
  tray = undefined;
}

function toggleMenuWindow(): void {
  // A recovery tray remains usable even when the preference is off because
  // macOS could not restore the Dock icon.
  if (!tray) {
    return;
  }
  const window = createMenuWindow();
  if (window.isVisible() || pendingMenuOpen !== undefined) {
    hideMenuWindow();
    return;
  }
  ++menuOpening;
  if (latestMenuMeasurement) {
    positionMenuWindow(true);
    // Get a fresh layout at the target display width *before* showing. The
    // last observer delivery may predate a DOM update immediately before hide.
    pendingMenuOpen = setTimeout(() => {
      cancelMenuOpening();
      // A stalled renderer must not hold a tray click hostage. Start small;
      // a late reply for this opening can grow normally, never shrink.
      latestMenuMeasurement = undefined;
      showMeasuredMenuWindow();
    }, 80);
    window.webContents.send(ipcChannels.menuPanelMeasure, menuOpening);
    return;
  }
  showMeasuredMenuWindow();
}

function cancelMenuOpening(): void {
  clearTimeout(pendingMenuOpen);
  pendingMenuOpen = undefined;
}

function hideMenuWindow(): void {
  cancelMenuOpening();
  menuWindow?.hide();
}

function showMeasuredMenuWindow(): void {
  const window = menuWindow;
  if (!tray || !window || window.isDestroyed() || isQuitting || quitTask) return;
  positionMenuWindow(true);
  window.setAlwaysOnTop(true, "pop-up-menu");
  window.show();
  focusCurrentAdminPrompt();
}

function handleMenuDisplayMetrics(_event: Electron.Event, changed: Electron.Display): void {
  if (!tray || !menuWindow || menuWindow.isDestroyed() || !menuWindow.isVisible()) return;
  // A change on an unrelated screen is not a reason to move a dragged panel.
  if (
    screen.getDisplayMatching(menuWindow.getBounds()).id !== changed.id &&
    screen.getDisplayMatching(tray.getBounds()).id !== changed.id
  )
    return;
  fitMenuWindow();
}

function fitMenuWindow(): void {
  positionMenuWindow(false);
}

function positionMenuWindow(opening: boolean): void {
  if (!tray || !menuWindow || menuWindow.isDestroyed()) return;
  const bounds = tray.getBounds();
  const display = screen.getDisplayMatching(bounds);
  if (opening) {
    const width = Math.min(menuWindowLoadingSize.width, display.workArea.width);
    openMenuHeight =
      latestMenuMeasurement?.width === width
        ? latestMenuMeasurement.height
        : menuWindowLoadingSize.height;
  }
  // Start from the preferred size so a previously constrained popover can grow again.
  menuWindow.setBounds(
    calculateTrayWindowBounds(
      bounds,
      { width: menuWindowLoadingSize.width, height: openMenuHeight },
      display
    ),
    false
  );
}

function updateMenuPanelHeight(height: number, width: number, opening?: number): void {
  if (opening !== undefined && opening !== menuOpening) return;
  if (!menuWindow || menuWindow.isDestroyed()) return;
  const bounds = menuWindow.getBounds();
  // A previous monitor's wrapped content can arrive after a display switch.
  if (bounds.width !== width) return;
  latestMenuMeasurement = { height, width };
  if (opening !== undefined && pendingMenuOpen !== undefined) {
    cancelMenuOpening();
    showMeasuredMenuWindow();
    return;
  }
  if (!menuWindow.isVisible() || height <= openMenuHeight) return;
  openMenuHeight = height;
  const area = screen.getDisplayMatching(bounds).workArea;
  const fitted = Math.min(area.height, height);
  if (fitted <= bounds.height) return;
  // Preserve the current position, including after dragging the panel to a different display.
  const y = Math.max(area.y, Math.min(bounds.y, area.y + area.height - fitted));
  menuWindow.setBounds({ ...bounds, y, height: fitted }, false);
}

function hideMenuWindowForNativeDismissal(): void {
  if (!isDevelopment) {
    hideMenuWindow();
  }
}

function handleMainWindowClose(event: Electron.Event): void {
  if (!isQuitting) {
    event.preventDefault();
    mainWindow?.hide();
  }
}

function navigateMainWindow(window: BrowserWindow, route: "main" | "settings"): void {
  // While a load is pending, getURL() can still describe the previous page.
  // Remember the latest intent and ignore superseded navigation failures.
  const navigation = { window, route };
  mainWindowNavigation = navigation;
  void loadRenderer(window, route)
    .catch((error: unknown) => {
      if (mainWindowNavigation === navigation && mainWindow === window)
        console.error("Could not open the Baseline window:", error);
    })
    .finally(() => {
      if (mainWindowNavigation === navigation) mainWindowNavigation = undefined;
    });
}

function mainWindowRouteFromURL(url?: string): "main" | "settings" | undefined {
  if (!url) {
    return undefined;
  }
  try {
    const route = new URL(url).hash.replace(/^#\/?/u, "");
    if (route === "main" || route === "settings") {
      return route;
    }
  } catch {
    return undefined;
  }
  return undefined;
}

function showMainWindow(route: "main" | "settings"): void {
  hideMenuWindow();
  const window = createMainWindow(route);
  const currentRoute =
    mainWindowNavigation?.window === window
      ? mainWindowNavigation.route
      : mainWindowRouteFromURL(window.webContents.getURL());
  if (currentRoute !== route) navigateMainWindow(window, route);
  showWindow(window);
}

function showWindow(window?: BrowserWindow): void {
  if (!window) {
    return;
  }
  window.show();
  window.focus();
  focusCurrentAdminPrompt();
}

function focusCurrentAdminPrompt(): boolean {
  const prompt = store?.waitingAdminPrompt();
  return prompt ? focusAdminAskpass(prompt.operationID, prompt.promptID) : false;
}

function wireStoreEvents(): void {
  store.on("progress", (event) => {
    for (const window of BrowserWindow.getAllWindows()) {
      if (window === permissionGuideWindow) continue;
      window.webContents.send(ipcChannels.snapshotProgress, event);
    }
  });
  store.on("snapshot", (snapshot) => {
    applyAppearancePreference(snapshot.appearancePreference);
    syncAppVisibility(snapshot);
    for (const window of BrowserWindow.getAllWindows()) {
      if (window === permissionGuideWindow) continue;
      window.webContents.send(ipcChannels.snapshotChanged, snapshot);
    }
  });
}

function applyAppearancePreference(preference: AppearancePreference): void {
  if (nativeTheme.themeSource !== preference) nativeTheme.themeSource = preference;
}

function syncAppVisibility(snapshot: BaselineSnapshot): void {
  if (cliBackground) return;
  if (snapshot.showMenuBarIcon) updateTrayStatus(snapshot);
  if (!app.dock) {
    if (!snapshot.showMenuBarIcon) destroyTray();
    return;
  }
  if (snapshot.showDockIcon && dockHideTimer) {
    clearTimeout(dockHideTimer);
    dockHideTimer = undefined;
  }
  if (!snapshot.showDockIcon && tray && !dockShowTask) {
    // Electron ignores Dock hides for one second after show to avoid duplicate
    // macOS Dock icons. Replay the latest preference after that cooldown.
    const remainingCooldown = 1100 - (performance.now() - lastDockShowTime);
    if (remainingCooldown > 0) {
      dockHideTimer ??= setTimeout(() => {
        dockHideTimer = undefined;
        if (!isQuitting) syncAppVisibility(store.getSnapshot());
      }, remainingCooldown);
      return;
    }
    if (app.dock.isVisible()) app.dock.hide();
    return;
  }
  if (snapshot.showDockIcon && !app.dock.isVisible()) {
    if (dockShowTask) return;
    lastDockShowTime = performance.now();
    dockShowTask ??= app.dock
      .show()
      .then(() => {
        dockShowTask = undefined;
        if (!isQuitting) syncAppVisibility(store.getSnapshot());
      })
      .catch(() => {
        dockShowTask = undefined;
        // Retain an entry point if macOS cannot restore the Dock icon.
        createTray();
      });
    return;
  }
  if (snapshot.showDockIcon && !snapshot.showMenuBarIcon) destroyTray();
}

function updateTrayStatus(snapshot: BaselineSnapshot): void {
  if (!snapshot.showMenuBarIcon) {
    destroyTray();
    return;
  }
  createTray();
  if (!tray) {
    return;
  }
  if (snapshot.isRefreshing) {
    if (trayRefreshIcon && !trayRefreshIcon.isEmpty()) {
      tray.setImage(trayRefreshIcon);
    }
    tray.setTitle("");
    return;
  }
  if (trayBaseIcon) {
    tray.setImage(trayBaseIcon);
  }
  tray.setTitle(trayUpdateTitle(snapshot));
}

function wireIpc(): void {
  const handle = backendIpcRegistrar(ipcMain, requireBackendSender);
  handle("permissionGuide", (event, action) =>
    performPermissionGuideAction(action, event.sender, {
      show: showPermissionGuide,
      fit: fitPermissionGuide,
      close: () => {
        permissionGuideWindow?.close();
      }
    })
  );
  handle("getSnapshot", () => store.getSnapshot());
  handle("getReleaseNotes", (event, request) => releaseNotesRequests.get(event.sender.id, request));
  handle("cancelReleaseNotes", (event, requestID) =>
    releaseNotesRequests.cancel(event.sender.id, requestID)
  );
  handle("getAppMetadata", () => metadata);
  handle("checkForBaselineUpdates", () => checkForBaselineUpdates());
  handle(
    "getDiagnostics",
    () =>
      renderDiagnostics(store.getSnapshot(), metadata, process.platform) +
      store.getCatalogueDiagnostics()
  );
  handle("collectHomebrewDiagnostics", (_event, request?: HomebrewDiagnosticsRequest) => {
    return store.collectHomebrewDiagnostics(request);
  });
  handle("getHomebrewInstalledContext", (_event, itemID: string) => {
    return store.getHomebrewInstalledContext(itemID);
  });
  handle("getToolStatus", () => {
    const snapshot = store.getSnapshot();
    return {
      isMasInstalled: snapshot.isMasInstalled,
      isHomebrewInstalled: snapshot.isHomebrewInstalled,
      isChecking: snapshot.isChecking
    };
  });
  handle("cleanUpHomebrew", (event) =>
    store.cleanUpHomebrew(() => confirmHomebrewCleanup(BrowserWindow.fromWebContents(event.sender)))
  );
  handle("refreshToolStatus", () => store.refreshToolStatus());
  handle("refresh", (_event, lightweight?: boolean, forceAppDiscovery?: boolean) =>
    store.refresh(lightweight, { forceAppDiscovery })
  );
  handle("setSearchText", (_event, value: string, requestID?: string) =>
    store.setSearchText(value, requestID)
  );
  handle("toggleCollapsedSection", (_event, kind, sectionID) =>
    store.toggleCollapsedSection(kind, sectionID)
  );
  handle("setSelectedTab", (_event, tab: MenuTab) => store.setSelectedTab(tab));
  handle("updatePreferences", (_event, patch: PreferencePatch, acknowledge?: boolean) =>
    store.updatePreferences(patch, acknowledge)
  );
  handle("acknowledgeProfileStatsReset", () => store.acknowledgeProfileStatsReset());
  handle("dismissOperationFailure", (_event, id: string) => store.dismissOperationFailure(id));
  handle("toggleIgnoredApp", (_event, appID: string) => store.toggleIgnoredApp(appID));
  handle("toggleIgnoredHomebrew", (_event, itemID: string) => store.toggleIgnoredHomebrew(itemID));
  handle("performAppUpdate", (_event, appID: string) => store.performAppUpdate(appID));
  handle("performHomebrewUpdate", (_event, itemID: string) => store.performHomebrewUpdate(itemID));
  handle("performHomebrewUpdateAll", (_event, itemIDs?: string[]) =>
    store.performHomebrewUpdateAll(itemIDs)
  );
  handle("installHomebrewItem", (_event, item: HomebrewCaskDiscoveryItem) =>
    store.installHomebrewItem(item)
  );
  handle("uninstallHomebrewItem", (_event, itemID: string) => store.uninstallHomebrewItem(itemID));
  handle("openApp", (_event, appID: string) => store.openApp(appID));
  handle("openExternal", (_event, url: string) => store.openExternal(url));
  handle("chooseDirectory", async () => {
    const result = await dialog.showOpenDialog({
      properties: ["openDirectory"],
      buttonLabel: "Add"
    });
    const directory = result.filePaths[0];
    if (result.canceled || !directory) {
      return undefined;
    }
    await store.addDirectory(directory);
    return directory;
  });
  handle("removeDirectory", (_event, directory: string) => store.removeDirectory(directory));
  handle("copyOperationFailure", async (_event, id: string, attemptID: string) => {
    const text = store.operationFailureText(id, attemptID);
    if (!text) return false;
    await clipboard.writeText(text);
    return true;
  });
  handle("copyDiagnostics", async () => {
    await clipboard.writeText(
      renderDiagnostics(store.getSnapshot(), metadata, process.platform) +
        store.getCatalogueDiagnostics()
    );
  });
  handle("setMenuPanelHeight", (event, height, width, opening) => {
    if (event.sender === menuWindow?.webContents) updateMenuPanelHeight(height, width, opening);
  });
  handle("showMainWindow", () => showMainWindow("main"));
  handle("showSettings", () => showMainWindow("settings"));
}

function requireBackendSender(event: Electron.IpcMainInvokeEvent): void {
  const windows = [mainWindow, menuWindow, permissionGuideWindow].filter(
    (window): window is BrowserWindow => Boolean(window && !window.isDestroyed())
  );
  const documentURL =
    MAIN_WINDOW_VITE_DEV_SERVER_URL ||
    pathToFileURL(path.join(__dirname, `../renderer/${MAIN_WINDOW_VITE_NAME}/index.html`)).href;
  if (
    !isTrustedBackendSender(
      event,
      windows.map((window) => window.webContents),
      documentURL
    )
  ) {
    throw new Error("Untrusted diagnostics caller");
  }
}
