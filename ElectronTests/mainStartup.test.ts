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
import { RefreshLifecycle } from "../src/main/refreshLifecycle";
import { defaultPersistedSnapshot } from "../src/shared/domain";

describe("main startup activation", () => {
  it.each([
    { outcome: "resolve", cli: false },
    { outcome: "reject", cli: false },
    { outcome: "resolve", cli: true },
    { outcome: "unreadable", cli: false },
    { outcome: "unreadable", cli: true }
  ])(
    "handles $outcome during startup with CLI background mode set to $cli",
    async ({ outcome, cli }) => {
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
        isPackaged: false,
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
      class FakeWindow extends EventEmitter {
        visible = false;
        webContents = new EventEmitter();
        constructor(readonly options: { webPreferences?: { preload?: string } }) {
          super();
          windows.push(this);
        }
        static getAllWindows() {
          return windows;
        }
        loadURL() {
          return Promise.resolve();
        }
        show() {
          this.visible = true;
        }
        focus() {}
        hide() {
          this.visible = false;
        }
        close() {
          const preventDefault = vi.fn();
          this.emit("close", { preventDefault });
          if (!preventDefault.mock.calls.length) this.emit("closed");
        }
      }
      const powerMonitor = new EventEmitter();
      const automaticCheck = vi.fn();
      const lifecycle = new RefreshLifecycle(async () => undefined, automaticCheck);
      const catchUpAutoRefresh = vi.fn(() => lifecycle.catchUpAutoRefresh());
      const schedulerStart = vi.fn();
      const schedulerRequest = vi.fn();
      const snapshot = { ...defaultPersistedSnapshot(), showMenuBarIcon: false };
      class FakeStore extends EventEmitter {
        catchUpAutoRefresh = catchUpAutoRefresh;
        getSnapshot() {
          return snapshot;
        }
        async verifyProfileStatsIntegrity() {}
        start() {
          started();
          return probe;
        }
      }
      const showErrorBox = vi.fn();
      const modules: Record<string, unknown> = {
        electron: {
          app: electronApp,
          dialog: { showErrorBox },
          BrowserWindow: FakeWindow,
          nativeTheme: {},
          powerMonitor
        },
        "node:path": path,
        "node:fs/promises": {},
        "node:url": { pathToFileURL },
        "../../build-support/electron-entrypoints.json": electronEntrypoints,
        "./appOpener": {},
        "./cliService": { CLIService: class {} },
        "./releaseNotesService": { ReleaseNotesService: class {} },
        "./releaseNotesRequests": { ReleaseNotesRequests: class {} },
        "./cliServer": { startCLIServer: async () => async () => undefined },
        "./signedSelfUpdater": { SignedSelfUpdater: class {} },
        "./selfUpdateClient": { SelfUpdateClient: class {} },
        "./selfUpdateScheduler": {
          SelfUpdateScheduler: class {
            start = schedulerStart;
            request = schedulerRequest;
          }
        },
        "./permissionGuide": {},
        "./adminAskpassRuntime": {},
        "./homebrewCleanupConfirmation": {},
        "./appMetadata": { appMetadata: () => ({ version: "1", buildNumber: "1" }) },
        "../shared/diagnostics": {},
        "./trayStatus": {},
        "../shared/ipc": {},
        "../shared/security": {},
        "./persistence": {
          SnapshotPersistence: class {
            async load() {
              if (outcome === "unreadable") throw new Error("EIO /fixture/profile");
              return snapshot;
            }
          }
        },
        "./trayWindowPosition": {},
        "./updateStore": { UpdateStore: FakeStore },
        "./catalogueCacheDirectory": { catalogueCacheDirectory: () => "/fixture/cache" },
        "./backendIpcAuthorization": {},
        "./backendIpc": { backendIpcRegistrar: () => () => undefined },
        "./trayMenu": {}
      };
      const errors = vi.fn();
      const context = createContext({
        exports: {},
        require: (name: string) => {
          if (!(name in modules)) throw new Error(`Unexpected startup import: ${name}`);
          return modules[name];
        },
        __dirname: "/fixture/main",
        process: { env: {}, argv: cli ? ["--baseline-cli-background"] : [] },
        console: { error: errors },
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
        if (cli) {
          await startup;
          expect(windows).toHaveLength(0);
          expect(schedulerStart).not.toHaveBeenCalled();
          powerMonitor.emit("resume");
          powerMonitor.emit("unlock-screen");
          expect(catchUpAutoRefresh).not.toHaveBeenCalled();
          expect(schedulerRequest).not.toHaveBeenCalled();
          electronApp.emit("second-instance", {}, [], "/fixture", { cliBackground: true });
          expect(windows).toHaveLength(0);
          electronApp.emit("activate");
        }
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
      } finally {
        lifecycle.stop();
        vi.useRealTimers();
        release();
        await startup?.catch(() => undefined);
      }
    }
  );
});
