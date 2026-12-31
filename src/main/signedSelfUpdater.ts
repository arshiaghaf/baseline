// SPDX-FileCopyrightText: 2026 Arshia Ghaf
// SPDX-License-Identifier: GPL-3.0-only

import { withoutAskpass } from "./commandEnvironment";
import { spawn, type ChildProcessWithoutNullStreams } from "node:child_process";
import { readFile, realpath } from "node:fs/promises";
import path from "node:path";
import { signedSelfUpdateConfiguration } from "../shared/signedSelfUpdate";

type UpdaterOptions = {
  bundlePath: string;
  resourcesPath: string;
  home: string;
  packaged: boolean;
  isolatedProfile: boolean;
  platform?: string;
  architecture?: string;
};

export type SparkleProbeResult = { available: false } | { available: true; version: string };

/** Missing, damaged or unapproved configuration always leaves the manual route available. */
export async function signedUpdaterIsAvailable(options: UpdaterOptions): Promise<boolean> {
  if (
    !options.packaged ||
    options.isolatedProfile ||
    (options.platform ?? process.platform) !== "darwin" ||
    (options.architecture ?? process.arch) !== "arm64"
  )
    return false;
  try {
    const configuration = signedSelfUpdateConfiguration(
      JSON.parse(await readFile(path.join(options.resourcesPath, "self-update.json"), "utf8"))
    );
    if (!configuration) return false;
    const canonical = await realpath(options.bundlePath);
    if (
      canonical !== options.bundlePath ||
      ![
        "/Applications/Baseline.app",
        path.join(options.home, "Applications/Baseline.app")
      ].includes(canonical)
    )
      return false;
    // The on-disk app, not an external package manager receipt, determines
    // eligibility. Sparkle authenticates the update and handles replacement.
    return true;
  } catch {
    return false;
  }
}

/** Sparkle owns all download verification, staging, replacement and relaunch. */
export class SignedSelfUpdater {
  private task?: Promise<void>;
  private child?: ChildProcessWithoutNullStreams;
  private authorized = false;
  private cleanupUnconfirmed = false;
  private disposed = false;
  private probeTask?: Promise<SparkleProbeResult | undefined>;
  private cancelProbe?: () => void;

  constructor(
    private readonly options: UpdaterOptions,
    private readonly dependencies = {
      available: signedUpdaterIsAvailable,
      spawn: (file: string, args: string[]) =>
        spawn(file, args, { stdio: "pipe", env: withoutAskpass({ ...process.env }) })
    }
  ) {}

  available(): Promise<boolean> {
    return this.cleanupUnconfirmed || this.disposed
      ? Promise.resolve(false)
      : this.dependencies.available(this.options);
  }

  check(prepareToQuit: () => Promise<boolean>, quit: () => void): Promise<void> {
    if (this.task) return this.task;
    this.cancelProbe?.();
    const task = this.run(prepareToQuit, quit);
    this.task = task;
    void task
      .finally(() => {
        if (this.task === task) this.task = undefined;
      })
      .catch(() => undefined);
    return task;
  }

  dispose(): void {
    this.disposed = true;
    this.cancelProbe?.();
    if (!this.authorized) this.child?.stdin.end();
  }

  /** Silent, signed information checks share the same host and cannot offer/install an update. */
  probe(): Promise<SparkleProbeResult | undefined> {
    if (this.task || this.cleanupUnconfirmed || this.disposed) return Promise.resolve(undefined);
    if (this.probeTask) return this.probeTask;
    const task = this.runProbe();
    this.probeTask = task;
    void task
      .finally(() => {
        if (this.probeTask === task) this.probeTask = undefined;
      })
      .catch(() => undefined);
    return task;
  }

  private executable(): string {
    return path.join(
      this.options.bundlePath,
      "Contents/Helpers/Baseline Updater.app/Contents/MacOS/Baseline Updater"
    );
  }

  private async runProbe(): Promise<SparkleProbeResult | undefined> {
    if (!(await this.available()) || this.task || this.disposed) return undefined;
    let child: ChildProcessWithoutNullStreams;
    try {
      child = this.dependencies.spawn(this.executable(), ["--probe"]);
    } catch {
      return undefined;
    }
    return new Promise((resolve) => {
      let total = 0;
      let stderrBytes = 0;
      let buffer = "";
      let result: SparkleProbeResult | undefined;
      let checking = false;
      let stopped = false;
      let settled = false;
      let cleanupTimer: ReturnType<typeof setTimeout> | undefined;
      const timeout = setTimeout(() => stop(), 10000);
      const finish = (value: SparkleProbeResult | undefined) => {
        if (settled) return;
        settled = true;
        clearTimeout(timeout);
        if (cleanupTimer) clearTimeout(cleanupTimer);
        if (this.cancelProbe === stop) this.cancelProbe = undefined;
        resolve(value);
      };
      const stop = () => {
        if (settled || stopped) return;
        stopped = true;
        clearTimeout(timeout);
        cleanupTimer = setTimeout(() => {
          this.cleanupUnconfirmed = true;
          finish(undefined);
        }, 5000);
        child.stdin.end();
        child.kill();
      };
      this.cancelProbe = stop;
      child.stdin.on("error", () => undefined);
      child.on("error", stop);
      child.stderr.on("data", (chunk: Buffer) => {
        stderrBytes += chunk.length;
        if (stderrBytes > 8192) stop();
      });
      child.stdout.on("data", (chunk: Buffer) => {
        if (stopped || settled) return;
        total += chunk.length;
        buffer += chunk.toString("utf8");
        if (total > 8192 || buffer.length > 1024) {
          stop();
          return;
        }
        let end: number;
        while ((end = buffer.indexOf("\n")) >= 0) {
          const line = buffer.slice(0, end);
          buffer = buffer.slice(end + 1);
          try {
            const message: unknown = JSON.parse(line);
            if (!message || typeof message !== "object") throw new Error("Invalid result");
            const { event, version } = message as { event?: unknown; version?: unknown };
            if (event === "checking" && !checking && !result) {
              checking = true;
            } else if (event === "probe-result" && checking && !result) {
              if (version === undefined) result = { available: false };
              else if (
                typeof version === "string" &&
                version.length <= 128 &&
                /^(?:v)?[0-9][0-9A-Za-z.+_-]*$/u.test(version)
              ) {
                result = { available: true, version };
              } else throw new Error("Invalid version");
            } else throw new Error("Invalid event");
          } catch {
            stop();
            return;
          }
        }
      });
      child.on("close", (code) => {
        this.cleanupUnconfirmed = false;
        finish(!stopped && code === 0 && buffer.length === 0 ? result : undefined);
      });
    });
  }

  private async run(prepareToQuit: () => Promise<boolean>, quit: () => void): Promise<void> {
    // Prioritize an explicit user action and wait until the informational
    // helper is confirmed stopped before starting Sparkle's standard UI.
    if (this.probeTask) await this.probeTask.catch(() => undefined);
    if (!(await this.available()) || this.disposed)
      throw new Error("In-app updating is unavailable for this installation.");
    const child = this.dependencies.spawn(this.executable(), ["--check"]);
    this.child = child;
    this.authorized = false;
    let restartTask: Promise<void> | undefined;
    let acknowledgeInstallation: (() => void) | undefined;
    let exited = false;
    try {
      await new Promise<void>((resolve, reject) => {
        let buffer = "";
        let total = 0;
        let stderrBytes = 0;
        let finished = false;
        let failed = false;
        let closed = false;
        let settled = false;
        let failureMessage: string | undefined;
        let cleanupTimer: ReturnType<typeof setTimeout> | undefined;
        const startup = setTimeout(
          () => fail("The updater did not start. Try again or download the release manually."),
          10000
        );
        const fail = (message: string, cancelInstallation = false) => {
          if (settled || failed) return;
          clearTimeout(startup);
          failed = true;
          failureMessage = message;
          cleanupTimer = setTimeout(() => {
            if (settled) return;
            settled = true;
            this.cleanupUnconfirmed = true;
            child.kill();
            reject(
              new Error(
                "The updater could not be confirmed stopped. Reopen Baseline before trying in-app updating again."
              )
            );
          }, 5000);
          if (cancelInstallation) child.stdin.write("cancel\n");
          child.stdin.end();
          if (!cancelInstallation) child.kill();
        };
        child.on("error", () => fail("The updater could not be started."));
        child.stdin.on("error", () => {
          /* Exit/error below determines the outcome. */
        });
        child.stderr.on("data", (chunk: Buffer) => {
          stderrBytes += chunk.length;
          if (stderrBytes > 8192) fail("The updater stopped unexpectedly.");
        });
        child.stdout.on("data", (chunk: Buffer) => {
          if (failed || settled) return;
          total += chunk.length;
          buffer += chunk.toString("utf8");
          if (total > 8192 || buffer.length > 1024) {
            fail("The updater returned an invalid response.");
            return;
          }
          let end: number;
          while ((end = buffer.indexOf("\n")) >= 0) {
            const line = buffer.slice(0, end);
            buffer = buffer.slice(end + 1);
            let event: unknown;
            try {
              event = JSON.parse(line)?.event;
            } catch {
              fail("The updater returned an invalid response.");
              return;
            }
            if (event === "checking") clearTimeout(startup);
            else if (event === "finished") finished = true;
            else if (event === "installing" && this.authorized) acknowledgeInstallation?.();
            else if (event === "host-changed") {
              fail(
                "Baseline changed on disk during the update. Reopen it before trying again.",
                true
              );
              return;
            } else if (event === "restart-request" && !restartTask) {
              restartTask = (async () => {
                let ready = false;
                try {
                  ready = await prepareToQuit();
                } catch {
                  /* Persistence restored admission. */
                }
                if (!ready) {
                  fail(
                    "Finish active operations and save Baseline before trying the update again.",
                    true
                  );
                  return;
                }
                // prepareToQuit has fenced producers and durably saved. Once prepared,
                // finish quitting even if the helper died; never leave a disposed store running.
                try {
                  if (!closed && !failed) {
                    this.authorized = true;
                    await new Promise<void>((done) => {
                      const deadline = setTimeout(done, 5000);
                      acknowledgeInstallation = () => {
                        clearTimeout(deadline);
                        acknowledgeInstallation = undefined;
                        done();
                      };
                      child.stdin.write("install\n");
                    });
                  }
                } finally {
                  quit();
                }
              })();
            } else {
              fail(
                "The update could not be completed. Download the release manually or try again."
              );
              return;
            }
          }
        });
        child.on("close", (code) => {
          exited = true;
          closed = true;
          acknowledgeInstallation?.();
          this.cleanupUnconfirmed = false;
          clearTimeout(startup);
          if (cleanupTimer) clearTimeout(cleanupTimer);
          if (this.child === child) this.child = undefined;
          if (settled) return;
          settled = true;
          if (!failed && code === 0 && (finished || this.authorized)) resolve();
          else
            reject(
              new Error(
                failureMessage ??
                  "The update did not complete. Try again or download the release manually."
              )
            );
        });
      });
    } finally {
      if (restartTask) await restartTask;
      if (exited && this.child === child) this.child = undefined;
    }
  }
}
