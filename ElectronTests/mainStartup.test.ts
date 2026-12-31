// SPDX-FileCopyrightText: 2026 Arshia Ghaf
// SPDX-License-Identifier: GPL-3.0-only

// @vitest-environment node

import { EventEmitter } from "node:events";
import { readFileSync } from "node:fs";
import path from "node:path";
import { createContext, runInContext } from "node:vm";
import { pathToFileURL } from "node:url";
import { ModuleKind, transpileModule } from "typescript";
import { describe, expect, it, vi } from "vitest";
import electronEntrypoints from "../build-support/electron-entrypoints.json";
import { calculateTrayWindowBounds } from "../src/main/trayWindowPosition";
import { RefreshLifecycle } from "../src/main/refreshLifecycle";
import { defaultPersistedSnapshot } from "../src/shared/domain";

describe("main startup activation", () => {
  it.each([
    { outcome: "resolve", cli: false },
    { outcome: "resolve", cli: false, packaged: true },
    { outcome: "reject", cli: false },
    { outcome: "resolve", cli: true, afterCLI: false },
    { outcome: "resolve", cli: true, afterCLI: true },
    { outcome: "unreadable", cli: false },
    { outcome: "unreadable", cli: true }
  ])(
    "handles $outcome with CLI background $cli and packaged $packaged",
    async ({ outcome, cli, afterCLI, packaged = false }) => {
      let release!: () => void;
      let reject!: (error: Error) => void;
      const probe = new Promise<void>((yes, no) => {
        release = yes;
        reject = no;
      });
      let started!: () => void;
      const starting = new Promise<void>((resolve) => {
        started = resolve;
      });
      let startup: Promise<void> | undefined;
      const electronApp = Object.assign(new EventEmitter(), {
        isPackaged: packaged,
        quit: vi.fn(),
        requestSingleInstanceLock: () => true,
        getPath: () => "/fixture/profile",
        setAboutPanelOptions: () => undefined,
        whenReady: () => ({
          then: (callback: () => Promise<void>) => {
            startup = callback();
            // Observe rejection even when assertions fail before releasing probes.
            void startup.catch(() => undefined);
          }
        })
      });
      const windows: FakeWindow[] = [];
      let deferredNavigation = false;
      const loads: { url: string; finish: () => void; fail: () => void }[] = [];
      class FakeWindow extends EventEmitter {
        visible = false;
        destroyed = false;
        currentURL = "";
        webContents = Object.assign(new EventEmitter(), {
          getURL: () => this.currentURL,
          send: vi.fn()
        });
        constructor(readonly options: { webPreferences?: { preload?: string } }) {
          super();
          windows.push(this);
        }
        static getAllWindows() {
          return windows;
        }
        loadURL(url: string) {
          if (!deferredNavigation) {
            this.currentURL = url;
            return Promise.resolve();
          }
          return new Promise<void>((resolve, reject) =>
            loads.push({
              url,
              finish: () => {
                this.currentURL = url;
                this.webContents.emit("did-finish-load");
                resolve();
              },
              fail: () => reject(new Error("Navigation aborted"))
            })
          );
        }
        show() {
          this.visible = true;
        }
        bounds = { x: 0, y: 0, width: 440, height: 72 };
        getBounds() {
          return { ...this.bounds };
        }
        setBounds(bounds: typeof this.bounds) {
          this.bounds = bounds;
        }
        isVisible() {
          return this.visible;
        }
        setAlwaysOnTop() {}
        focus() {}
        hide() {
          this.visible = false;
        }
        isDestroyed() {
          return this.destroyed;
        }
        destroy() {
          this.destroyed = true;
          this.webContents.emit("destroyed");
          this.emit("closed");
        }
        close() {
          const preventDefault = vi.fn();
          this.emit("close", { preventDefault });
          if (!preventDefault.mock.calls.length) this.emit("closed");
        }
      }
      let finishCLI!: () => void;
      let cliStarting!: () => void;
      const cliStarted = new Promise<void>((resolve) => {
        cliStarting = resolve;
      });
      const cliStartup = new Promise<void>((resolve) => {
        finishCLI = resolve;
      });
      const powerMonitor = new EventEmitter();
      const automaticCheck = vi.fn();
      const lifecycle = new RefreshLifecycle(async () => undefined, automaticCheck);
      const catchUpAutoRefresh = vi.fn(() => lifecycle.catchUpAutoRefresh());
      const schedulerStart = vi.fn();
      const profileVerify = vi.fn(async () => undefined);
      const startCalled = vi.fn();
      const schedulerRequest = vi.fn();
      const snapshot = { ...defaultPersistedSnapshot(), showMenuBarIcon: false };
      class FakeStore extends EventEmitter {
        catchUpAutoRefresh = catchUpAutoRefresh;
        getSnapshot() {
          return snapshot;
        }
        verifyProfileStatsIntegrity = profileVerify;
        start() {
          startCalled();
          started();
          return probe;
        }
      }
      const showErrorBox = vi.fn();
      let workWidth = 800;
      const modules: Record<string, unknown> = {
        electron: {
          app: electronApp,
          dialog: { showErrorBox },
          BrowserWindow: FakeWindow,
          nativeTheme: {},
          powerMonitor,
          screen: Object.assign(new EventEmitter(), {
            getDisplayMatching: () => ({
              id: 1,
              workArea: { x: 0, y: 0, width: workWidth, height: 500 }
            })
          })
        },
        "node:path": path,
        "node:fs/promises": { realpath: async (value: string) => value },
        "node:url": { pathToFileURL },
        "../../build-support/electron-entrypoints.json": electronEntrypoints,
        "./appOpener": {},
        "./cliService": { CLIService: class {} },
        "./releaseNotesService": { ReleaseNotesService: class {} },
        "./releaseNotesRequests": {
          ReleaseNotesRequests: class {
            close() {}
          }
        },
        "./cliServer": {
          startCLIServer: async () => {
            cliStarting();
            await cliStartup;
            return async () => undefined;
          }
        },
        "./signedSelfUpdater": { SignedSelfUpdater: class {} },
        "./selfUpdateClient": { SelfUpdateClient: class {} },
        "./selfUpdateScheduler": {
          SelfUpdateScheduler: class {
            start = schedulerStart;
            request = schedulerRequest;
          }
        },
        "./permissionGuide": {},
        "./homebrewCleanupConfirmation": {},
        "./appMetadata": { appMetadata: () => ({ version: "1", buildNumber: "1" }) },
        "../shared/diagnostics": {},
        "./trayStatus": {},
        "../shared/ipc": { ipcChannels: { menuPanelMeasure: "baseline:menuPanelMeasure" } },
        "../shared/security": {},
        "./persistence": {
          SnapshotPersistence: class {
            async load() {
              if (outcome === "unreadable") throw new Error("EIO /fixture/profile");
              return snapshot;
            }
          }
        },
        "./trayWindowPosition": { calculateTrayWindowBounds },
        "./updateStore": { UpdateStore: FakeStore },
        "./catalogueCacheDirectory": { catalogueCacheDirectory: () => "/fixture/cache" },
        "./backendIpcAuthorization": {},
        "./backendIpc": { backendIpcRegistrar: () => () => undefined },
        "./trayMenu": {}
      };
      const errors = vi.fn();
      const context = createContext({
        setTimeout: (...args: Parameters<typeof setTimeout>) => setTimeout(...args),
        clearTimeout: (id: ReturnType<typeof setTimeout>) => clearTimeout(id),
        exports: {},
        require: (name: string) => {
          if (!(name in modules)) throw new Error(`Unexpected startup import: ${name}`);
          return modules[name];
        },
        __dirname: "/fixture/main",
        process: {
          env: {},
          argv: cli ? ["--baseline-cli-background"] : [],
          resourcesPath: "/fixture/Baseline.app/Contents/Resources"
        },
        console: { error: errors },
        URL,
        MAIN_WINDOW_VITE_DEV_SERVER_URL: "https://example.test",
        MAIN_WINDOW_VITE_NAME: "main_window"
      });
      const source = readFileSync(path.resolve("src/main/main.ts"), "utf8");
      try {
        runInContext(
          transpileModule(source, { compilerOptions: { module: ModuleKind.CommonJS } }).outputText,
          context
        );
        if (outcome === "unreadable") {
          await startup;
          expect(electronApp.quit).toHaveBeenCalledOnce();
          expect(windows).toHaveLength(0);
          expect(schedulerStart).not.toHaveBeenCalled();
          expect(showErrorBox).toHaveBeenCalledTimes(cli ? 0 : 1);
          expect(errors).toHaveBeenCalledTimes(cli ? 1 : 0);
          expect((cli ? errors : showErrorBox).mock.calls.flat().join(" ")).not.toContain(
            "/fixture/profile"
          );
          return;
        }
        await cliStarted;
        if (cli) {
          if (afterCLI) {
            finishCLI();
            await startup;
          }
          expect(windows).toHaveLength(0);
          expect(schedulerStart).not.toHaveBeenCalled();
          powerMonitor.emit("resume");
          powerMonitor.emit("unlock-screen");
          expect(catchUpAutoRefresh).not.toHaveBeenCalled();
          expect(schedulerRequest).not.toHaveBeenCalled();
          electronApp.emit("second-instance", {}, [], "/fixture", { cliBackground: true });
          expect(windows).toHaveLength(0);
          electronApp.emit("activate");
          expect(windows).toHaveLength(1);
        }
        finishCLI();
        await starting;
        expect(schedulerStart).toHaveBeenCalledOnce();
        vi.useFakeTimers();
        lifecycle.restartAutoRefreshLoop(true, snapshot.refreshIntervalMinutes);
        vi.setSystemTime(Date.now() + 3 * 60 * 60 * 1000);
        // An unlock need not be preceded by a system resume.
        powerMonitor.emit("unlock-screen");
        await vi.advanceTimersByTimeAsync(5000);
        expect(automaticCheck).toHaveBeenCalledExactlyOnceWith("wake");
        vi.setSystemTime(Date.now() + 8 * 60 * 60 * 1000);
        powerMonitor.emit("resume");
        expect(catchUpAutoRefresh).toHaveBeenCalledTimes(2);
        powerMonitor.emit("unlock-screen");
        await vi.advanceTimersByTimeAsync(5000);
        expect(automaticCheck).toHaveBeenCalledTimes(2);
        expect(schedulerRequest).toHaveBeenLastCalledWith(true);
        const window = windows[0]!;
        expect(window.options.webPreferences?.preload).toBe("/fixture/main/preload.cjs");
        // The old committed URL remains Main while Settings is loading. A new
        // native Main request must supersede it instead of reopening Settings.
        deferredNavigation = true;
        runInContext('showMainWindow("settings")', context);
        runInContext('showMainWindow("main")', context);
        expect(loads.map(({ url }) => url)).toEqual([
          "https://example.test#/settings",
          "https://example.test#/main"
        ]);
        loads[0]!.fail();
        loads[1]!.finish();
        await vi.advanceTimersByTimeAsync(0);
        expect(errors).not.toHaveBeenCalled();
        expect(window.currentURL).toBe("https://example.test#/main");
        runInContext('showMainWindow("settings")', context);
        runInContext('showMainWindow("settings")', context);
        expect(loads).toHaveLength(3);
        loads[2]!.fail();
        await vi.advanceTimersByTimeAsync(0);
        expect(errors).toHaveBeenCalledOnce();
        errors.mockClear();
        runInContext('showMainWindow("settings")', context);
        expect(loads).toHaveLength(4);
        loads[3]!.finish();
        deferredNavigation = false;
        await vi.advanceTimersByTimeAsync(0);
        expect(window.currentURL).toBe("https://example.test#/settings");

        window.emit("ready-to-show");
        window.close();
        expect(window.visible).toBe(false);
        electronApp.emit("activate");
        expect(schedulerRequest).toHaveBeenLastCalledWith();
        expect(window.visible).toBe(true);
        expect(windows).toHaveLength(1);
        if (outcome === "reject") reject(new Error("synthetic probe failure"));
        else release();
        await startup;
        expect(startCalled).toHaveBeenCalledOnce();
        expect(profileVerify).toHaveBeenCalledOnce();
        expect(errors).toHaveBeenCalledTimes(outcome === "reject" ? 1 : 0);
        window.close();
        electronApp.emit("activate");
        expect(schedulerRequest).toHaveBeenLastCalledWith();
        expect(window.visible).toBe(true);
        expect(electronApp.listenerCount("activate")).toBe(1);
        window.emit("closed");
        electronApp.emit("activate");
        expect(windows).toHaveLength(2);
        windows[1]!.emit("ready-to-show");
        expect(windows[1]!.visible).toBe(true);
        // Failed tray renderer loads must not leave a blank popover cached forever.
        deferredNavigation = true;
        const trayWindow = runInContext("createMenuWindow()", context);
        loads[4]!.fail();
        await vi.advanceTimersByTimeAsync(0);
        expect(runInContext("menuWindow", context)).toBeUndefined();
        const replacement = runInContext("createMenuWindow()", context);
        expect(replacement).not.toBe(trayWindow);
        loads[5]!.finish();
        await vi.advanceTimersByTimeAsync(0);
        // Opening uses the latest intrinsic height; interaction may grow (without moving
        // a dragged panel back to the tray) but not shrink it until the next opening.
        runInContext(
          "tray = {getBounds: () => ({x: 380,y: 0,width: 20,height: 24})}; toggleMenuWindow()",
          context
        );
        expect(replacement.getBounds()).toEqual({ x: 170, y: 24, width: 440, height: 72 });
        replacement.setBounds({ x: 98, y: 65, width: 440, height: 72 });
        // Adjusting an unrelated monitor must not pull a dragged panel back to its tray.
        const nativeScreen = (modules.electron as { screen: EventEmitter }).screen;
        nativeScreen.emit("display-metrics-changed", {}, { id: 1 }, ["workArea"]);
        expect(replacement.getBounds()).toEqual({ x: 170, y: 24, width: 440, height: 72 });
        replacement.setBounds({ x: 98, y: 65, width: 440, height: 72 });
        nativeScreen.emit("display-metrics-changed", {}, { id: 2 }, ["scaleFactor"]);
        expect(replacement.getBounds()).toEqual({ x: 98, y: 65, width: 440, height: 72 });
        runInContext("updateMenuPanelHeight(320,440); updateMenuPanelHeight(188,440)", context);
        expect(replacement.getBounds()).toEqual({ x: 98, y: 65, width: 440, height: 320 });
        runInContext("updateMenuPanelHeight(560,440)", context);
        expect(replacement.getBounds()).toEqual({ x: 98, y: 0, width: 440, height: 500 });
        runInContext("toggleMenuWindow(); toggleMenuWindow()", context);
        expect(replacement.isVisible()).toBe(false);
        const cancelled = replacement.webContents.send.mock.lastCall![1];
        // Double click cancels a pending open. Its late response must neither
        // present that panel nor satisfy the next opening.
        runInContext("toggleMenuWindow(); toggleMenuWindow()", context);
        runInContext(`updateMenuPanelHeight(400,440,${cancelled})`, context);
        expect(replacement.isVisible()).toBe(false);
        const opening = replacement.webContents.send.mock.lastCall![1];
        runInContext(`updateMenuPanelHeight(177,440,${opening})`, context);
        expect(replacement.isVisible()).toBe(true);
        expect(replacement.getBounds()).toEqual({ x: 170, y: 24, width: 440, height: 177 });
        if (packaged) {
          // Dismissal notifications can arrive after a new click starts its
          // warm measurement while the panel is still hidden.
          replacement.hide();
          runInContext("toggleMenuWindow()", context);
          replacement.emit("blur");
          runInContext("updateMenuPanelHeight(180,440,menuOpening)", context);
          expect(replacement.isVisible()).toBe(true);
          expect(replacement.getBounds().height).toBe(180);
          // Actual visible panel blur still dismisses it.
          replacement.emit("blur");
          expect(replacement.isVisible()).toBe(false);
          runInContext("toggleMenuWindow()", context);
          electronApp.emit("did-resign-active");
          await vi.advanceTimersByTimeAsync(80);
          expect(replacement.isVisible()).toBe(true);
          expect(replacement.getBounds().height).toBe(72);
          // The bounded fallback can grow normally, and application-level
          // dismissal of a visible panel must also continue to work.
          runInContext("updateMenuPanelHeight(181,440,menuOpening)", context);
          electronApp.emit("did-resign-active");
          expect(replacement.isVisible()).toBe(false);
          // An explicit second click still cancels a pending opening.
          runInContext("toggleMenuWindow(); toggleMenuWindow()", context);
          await vi.advanceTimersByTimeAsync(80);
          expect(replacement.isVisible()).toBe(false);
          runInContext("toggleMenuWindow(); updateMenuPanelHeight(177,440,menuOpening)", context);
          expect(replacement.isVisible()).toBe(true);
        }
        runInContext("toggleMenuWindow()", context);
        workWidth = 350;
        runInContext(
          "toggleMenuWindow(); updateMenuPanelHeight(460,350,menuOpening); toggleMenuWindow()",
          context
        );
        workWidth = 800;
        runInContext("toggleMenuWindow(); updateMenuPanelHeight(460,350)", context);
        await vi.advanceTimersByTimeAsync(80);
        expect(replacement.isVisible()).toBe(true);
        expect(replacement.getBounds().height).toBe(72);
        runInContext(
          "updateMenuPanelHeight(142,440,menuOpening); updateMenuPanelHeight(99,440); tray = undefined",
          context
        );
        expect(replacement.getBounds().height).toBe(142);
        // The initial load succeeded; losing the renderer later must also let
        // the next tray click create a usable window without restarting Baseline.
        replacement.webContents.emit("render-process-gone", {}, { reason: "crashed", exitCode: 1 });
        expect(runInContext("menuWindow", context)).toBeUndefined();
        const recovered = runInContext("createMenuWindow()", context);
        expect(recovered).not.toBe(replacement);
        // Rapid toggling while the renderer is still loading reuses one panel.
        runInContext(
          "tray = {getBounds: () => ({x: 380,y: 0,width: 20,height: 24}), destroy: () => {}}; toggleMenuWindow()",
          context
        );
        expect(recovered.getBounds().height).toBe(72);
        expect(recovered.isVisible()).toBe(true);
        runInContext("toggleMenuWindow()", context);
        expect(recovered.isVisible()).toBe(false);
        runInContext("toggleMenuWindow()", context);
        expect(recovered.isVisible()).toBe(true);
        expect(runInContext("menuWindow", context)).toBe(recovered);
        expect(loads).toHaveLength(7);
        // Dev builds intentionally keep the panel open to permit inspection.
        recovered.emit("blur");
        expect(recovered.isVisible()).toBe(!packaged);
        // A tray removed while loading must not let its late rejection close
        // the replacement created by the next tray or log a misleading error.
        runInContext("destroyTray()", context);
        expect(recovered.isDestroyed()).toBe(true);
        const next = runInContext("createMenuWindow()", context);
        expect(next).not.toBe(recovered);
        loads[6]!.fail();
        await vi.advanceTimersByTimeAsync(0);
        expect(runInContext("menuWindow", context)).toBe(next);
        expect(next.isDestroyed()).toBe(false);
        loads[7]!.finish();
        await vi.advanceTimersByTimeAsync(0);
        expect(errors).toHaveBeenCalledTimes(outcome === "reject" ? 2 : 1);
      } finally {
        lifecycle.stop();
        vi.useRealTimers();
        finishCLI();
        release();
        await startup?.catch(() => undefined);
      }
    }
  );
});
