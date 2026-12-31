// @vitest-environment node
// SPDX-FileCopyrightText: 2026 Arshia Ghaf
// SPDX-License-Identifier: GPL-3.0-only

import { EventEmitter } from "node:events";
import { PassThrough } from "node:stream";
import type { ChildProcessWithoutNullStreams } from "node:child_process";
import { afterEach, describe, expect, it, vi } from "vitest";
import { SignedSelfUpdater } from "../src/main/signedSelfUpdater";
import { releaseSelfUpdateConfiguration, selfUpdateInfo } from "../selfUpdatePackaging.config";
import { signedSelfUpdateConfiguration, signedUpdateFeedURL } from "../src/shared/signedSelfUpdate";
import { SelfUpdateScheduler } from "../src/main/selfUpdateScheduler";

// Existing public documentation key, used only as public parsing fixture data.
// No publisher or fixture private key is generated or used in these tests.
const publicKey = "pfIShU4dEXqPd5ObYNfDBiQWcXozk7estwzTnF9BamQ=";
const configuration = { enabled: true, publicKey, feedURL: signedUpdateFeedURL };

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
});

describe("signed update configuration", () => {
  it("pins the approved publisher and refuses missing keys in enabled builds", () => {
    expect(releaseSelfUpdateConfiguration({})?.publicKey).toBe(
      "rNuQOC7meq9/i04UNpK1sO+mJinvTPuMmMdp6pZg80E="
    );
    expect(releaseSelfUpdateConfiguration({ BASELINE_ENABLE_SIGNED_UPDATES: "0" })).toBeUndefined();
    expect(releaseSelfUpdateConfiguration({ BASELINE_BUILD_NUMBER: "1036103" })).toBeUndefined();
    expect(() =>
      releaseSelfUpdateConfiguration({
        BASELINE_BUILD_NUMBER: "1036103",
        BASELINE_RELEASE_BUILD: "1"
      })
    ).toThrow("Release builds refuse explicit build-number overrides");
    vi.stubEnv("BASELINE_ENABLE_SIGNED_UPDATES", "0");
    expect(selfUpdateInfo(undefined)).toEqual({});
    expect(() =>
      releaseSelfUpdateConfiguration({
        BASELINE_ENABLE_SIGNED_UPDATES: "1",
        BASELINE_SELF_UPDATE_PUBLIC_KEY: ""
      })
    ).toThrow(/approved/);
  });
  it.each([
    null,
    {},
    { ...configuration, publicKey: "" },
    { ...configuration, publicKey: "AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=" },
    { ...configuration, publicKey: "x".repeat(43) + "=" },
    { ...configuration, enabled: false },
    { ...configuration, feedURL: "http://example.com/appcast.xml" },
    { ...configuration, feedURL: "https://example.com/appcast.xml" }
  ])("rejects incomplete or unapproved configuration %j", (input) => {
    expect(signedSelfUpdateConfiguration(input)).toBeUndefined();
  });
  it("requires authentication and keeps the manual update alert compact", () => {
    const parsed = signedSelfUpdateConfiguration(configuration);
    expect(parsed).toEqual(configuration);
    expect(selfUpdateInfo(parsed)).toMatchObject({
      SUPublicEDKey: publicKey,
      SUVerifyUpdateBeforeExtraction: true,
      SURequireSignedFeed: true,
      SUSignedFeedFailureExpirationInterval: 0,
      SUAutomaticallyUpdate: false,
      SUAllowsAutomaticUpdates: false,
      SUShowReleaseNotes: false
    });
  });
});

function fixture(available = true) {
  const child = new EventEmitter() as ChildProcessWithoutNullStreams;
  child.stdin = new PassThrough();
  child.stdout = new PassThrough();
  child.stderr = new PassThrough();
  child.kill = vi.fn(() => {
    child.emit("close", 1);
    return true;
  });
  const spawn = vi.fn<(file: string, args: string[]) => ChildProcessWithoutNullStreams>(
    () => child
  );
  const updater = new SignedSelfUpdater(
    {
      bundlePath: "/Applications/Baseline.app",
      resourcesPath: "/fixture/resources",
      home: "/fixture/home",
      packaged: true,
      isolatedProfile: false
    },
    { available: vi.fn(async () => available), spawn }
  );
  const command: string[] = [];
  child.stdin.on("data", (data) => {
    command.push(String(data));
    if (String(data) === "cancel\n") queueMicrotask(() => child.emit("close", 0));
  });
  const event = (value: string) =>
    child.stdout.emit("data", Buffer.from(JSON.stringify({ event: value }) + "\n"));
  return { updater, spawn, child, event, command };
}

describe("silent authenticated information checks", () => {
  function result(f: ReturnType<typeof fixture>, version?: string) {
    f.child.stdout.emit(
      "data",
      Buffer.from(JSON.stringify({ event: "probe-result", version }) + "\n")
    );
  }

  it("coalesces requests and only publishes a successful completed version", async () => {
    const f = fixture();
    const first = f.updater.probe();
    expect(f.updater.probe()).toBe(first);
    await vi.waitFor(() => expect(f.spawn).toHaveBeenCalledOnce());
    expect(f.spawn.mock.calls[0]).toEqual([
      "/Applications/Baseline.app/Contents/Helpers/Baseline Updater.app/Contents/MacOS/Baseline Updater",
      ["--probe"]
    ]);
    f.event("checking");
    result(f, "0.13.0");
    f.child.emit("close", 0);
    await expect(first).resolves.toEqual({ available: true, version: "0.13.0" });
    expect(f.command).toEqual([]);
  });

  it("reports no update without offering an install", async () => {
    const f = fixture();
    const task = f.updater.probe();
    await vi.waitFor(() => expect(f.spawn).toHaveBeenCalledOnce());
    f.event("checking");
    result(f);
    f.child.emit("close", 0);
    await expect(task).resolves.toEqual({ available: false });
    expect(f.command).toEqual([]);
  });

  it.each(["failed", "restart-request", "installing", "finished"])(
    "ignores unexpected or unsuccessful probe event %s",
    async (event) => {
      const f = fixture();
      const task = f.updater.probe();
      await vi.waitFor(() => expect(f.spawn).toHaveBeenCalledOnce());
      f.event("checking");
      f.event(event);
      await expect(task).resolves.toBeUndefined();
      expect(f.command).toEqual([]);
    }
  );

  it("does not trust a result followed by a failed exit", async () => {
    const f = fixture();
    const task = f.updater.probe();
    await vi.waitFor(() => expect(f.spawn).toHaveBeenCalledOnce());
    f.event("checking");
    result(f, "0.13.0");
    f.child.emit("close", 1);
    await expect(task).resolves.toBeUndefined();
  });

  it("prioritizes the explicit standard UI and waits for the probe to stop", async () => {
    const f = fixture();
    const standard = fixture();
    f.spawn.mockReturnValueOnce(f.child).mockReturnValueOnce(standard.child);
    vi.mocked(f.child.kill).mockImplementation(() => true);
    const probing = f.updater.probe();
    await vi.waitFor(() => expect(f.spawn).toHaveBeenCalledOnce());
    const preparing = vi.fn();
    const interactive = f.updater.check(preparing, vi.fn());
    await vi.waitFor(() => expect(f.child.kill).toHaveBeenCalledOnce());
    expect(f.spawn).toHaveBeenCalledOnce();
    f.child.emit("close", 0);
    await expect(probing).resolves.toBeUndefined();
    await vi.waitFor(() => expect(f.spawn).toHaveBeenCalledTimes(2));
    expect(f.spawn.mock.calls[1]?.[1]).toEqual(["--check"]);
    await expect(f.updater.probe()).resolves.toBeUndefined();
    expect(f.spawn).toHaveBeenCalledTimes(2);
    standard.event("checking");
    standard.event("finished");
    standard.child.emit("close", 0);
    await interactive;
    expect(preparing).not.toHaveBeenCalled();
  });

  it("does not start a second helper after an unconfirmed probe cleanup", async () => {
    vi.useFakeTimers();
    const f = fixture();
    vi.mocked(f.child.kill).mockImplementation(() => true);
    const task = f.updater.probe();
    await vi.advanceTimersByTimeAsync(15001);
    await expect(task).resolves.toBeUndefined();
    await expect(f.updater.available()).resolves.toBe(false);
    await expect(f.updater.check(vi.fn(), vi.fn())).rejects.toThrow(/unavailable/);
    expect(f.spawn).toHaveBeenCalledOnce();
    f.child.emit("close", 1);
    await expect(f.updater.available()).resolves.toBe(true);
  });

  it("never runs a probe when unavailable or after disposal", async () => {
    const unavailable = fixture(false);
    await expect(unavailable.updater.probe()).resolves.toBeUndefined();
    expect(unavailable.spawn).not.toHaveBeenCalled();
    const f = fixture();
    const task = f.updater.probe();
    await vi.waitFor(() => expect(f.spawn).toHaveBeenCalledOnce());
    f.updater.dispose();
    await expect(task).resolves.toBeUndefined();
    await expect(f.updater.probe()).resolves.toBeUndefined();
    expect(f.spawn).toHaveBeenCalledOnce();
  });
});

describe("upstream updater lifecycle", () => {
  it("never starts the helper without eligible configuration and install location", async () => {
    const f = fixture(false);
    await expect(f.updater.check(vi.fn(), vi.fn())).rejects.toThrow(/unavailable/);
    expect(f.spawn).not.toHaveBeenCalled();
  });
  it("coalesces checks and grants installation only after the durable quit barrier", async () => {
    const f = fixture();
    let save!: (ready: boolean) => void;
    const prepare = vi.fn(
      () =>
        new Promise<boolean>((done) => {
          save = done;
        })
    );
    const quit = vi.fn();
    const first = f.updater.check(prepare, quit);
    const second = f.updater.check(prepare, quit);
    expect(second).toBe(first);
    await vi.waitFor(() => expect(f.spawn).toHaveBeenCalledOnce());
    f.event("checking");
    f.event("restart-request");
    expect(prepare).toHaveBeenCalledOnce();
    expect(f.command).toEqual([]);
    expect(quit).not.toHaveBeenCalled();
    save(true);
    await vi.waitFor(() => expect(f.command).toEqual(["install\n"]));
    expect(quit).not.toHaveBeenCalled();
    f.event("installing");
    await vi.waitFor(() => expect(quit).toHaveBeenCalledOnce());
    expect(f.command).toEqual(["install\n"]);
    expect(f.spawn).toHaveBeenCalledWith(
      "/Applications/Baseline.app/Contents/Helpers/Baseline Updater.app/Contents/MacOS/Baseline Updater",
      ["--check"]
    );
    f.child.emit("close", 0);
    await first;
  });
  it.each([false, "save failed"])(
    "refuses installation when preparation returns %s",
    async (result) => {
      const f = fixture();
      const prepare = vi.fn(async () => {
        if (typeof result === "string") throw new Error(result);
        return result;
      });
      const quit = vi.fn();
      const task = f.updater.check(prepare, quit);
      const observed = expect(task).rejects.toThrow(/active operations/);
      await vi.waitFor(() => expect(f.spawn).toHaveBeenCalledOnce());
      f.event("checking");
      f.event("restart-request");
      await observed;
      expect(f.command).toEqual(["cancel\n"]);
      expect(quit).not.toHaveBeenCalled();
    }
  );
  it("cancels the staged install when the helper reports an externally changed host", async () => {
    const f = fixture();
    const quit = vi.fn();
    const task = f.updater.check(
      vi.fn(async () => true),
      quit
    );
    const refused = expect(task).rejects.toThrow(/changed on disk/);
    await vi.waitFor(() => expect(f.spawn).toHaveBeenCalledOnce());
    f.event("checking");
    f.event("restart-request");
    await vi.waitFor(() => expect(f.command).toEqual(["install\n"]));
    f.event("host-changed");
    await refused;
    expect(f.command).toEqual(["install\n", "cancel\n"]);
    // The store was already durably prepared; do not keep it running after refusal.
    expect(quit).toHaveBeenCalledOnce();
  });

  it("handles update cancellation or no new version without requesting a quit", async () => {
    const f = fixture();
    const prepare = vi.fn();
    const task = f.updater.check(prepare, vi.fn());
    await vi.waitFor(() => expect(f.spawn).toHaveBeenCalledOnce());
    f.event("checking");
    f.event("finished");
    f.child.emit("close", 0);
    await task;
    expect(prepare).not.toHaveBeenCalled();
    expect(f.command).toEqual([]);
  });
  it("rejects malformed helper output and permits retry", async () => {
    const f = fixture();
    const task = f.updater.check(vi.fn(), vi.fn());
    const observed = expect(task).rejects.toThrow(/invalid response/);
    await vi.waitFor(() => expect(f.spawn).toHaveBeenCalledOnce());
    f.child.stdout.emit("data", Buffer.from("not json\n"));
    await observed;
    expect(f.child.kill).toHaveBeenCalledOnce();
    expect(f.command).toEqual([]);
  });
  it("finishes a prepared quit safely if the helper exits during the save", async () => {
    const f = fixture();
    let finish!: (ready: boolean) => void;
    const prepare = vi.fn(
      () =>
        new Promise<boolean>((done) => {
          finish = done;
        })
    );
    const quit = vi.fn();
    const task = f.updater.check(prepare, quit);
    const observed = expect(task).rejects.toThrow(/did not complete/);
    await vi.waitFor(() => expect(f.spawn).toHaveBeenCalledOnce());
    f.event("checking");
    f.event("restart-request");
    f.child.emit("close", 1);
    finish(true);
    await observed;
    expect(quit).toHaveBeenCalledOnce();
    expect(f.command).toEqual([]);
  });

  it("refuses excessive helper output before any install handshake", async () => {
    const f = fixture();
    const prepare = vi.fn();
    const task = f.updater.check(prepare, vi.fn());
    const observed = expect(task).rejects.toThrow(/invalid response/);
    await vi.waitFor(() => expect(f.spawn).toHaveBeenCalledOnce());
    f.child.stdout.emit("data", Buffer.from("x".repeat(8193)));
    await observed;
    expect(prepare).not.toHaveBeenCalled();
    expect(f.command).toEqual([]);
  });

  it("bounds startup waits without admitting an installation", async () => {
    vi.useFakeTimers();
    const f = fixture();
    const task = f.updater.check(vi.fn(), vi.fn());
    const observed = expect(task).rejects.toThrow(/did not start/);
    await vi.advanceTimersByTimeAsync(10001);
    await observed;
    expect(f.command).toEqual([]);
  });

  it("retains the manual route until a failed helper's exit is confirmed", async () => {
    vi.useFakeTimers();
    const f = fixture();
    vi.mocked(f.child.kill).mockImplementation(() => true);
    const task = f.updater.check(vi.fn(), vi.fn());
    const observed = expect(task).rejects.toThrow(/could not be confirmed stopped/);
    await vi.advanceTimersByTimeAsync(0);
    expect(f.spawn).toHaveBeenCalledOnce();
    f.event("failed");
    await vi.advanceTimersByTimeAsync(5001);
    await observed;
    await expect(f.updater.available()).resolves.toBe(false);
    await expect(f.updater.check(vi.fn(), vi.fn())).rejects.toThrow(/unavailable/);
    expect(f.spawn).toHaveBeenCalledOnce();
    expect(f.command).toEqual([]);
    f.child.emit("close", 1);
    await expect(f.updater.available()).resolves.toBe(true);
  });
});

it("checks on startup, wake/focus and its own schedule, then stops on quit", async () => {
  vi.useFakeTimers();
  let now = 0;
  const check = vi.fn(async () => undefined);
  const scheduler = new SelfUpdateScheduler(check, () => now);
  scheduler.start();
  scheduler.start();
  scheduler.request();
  expect(check).toHaveBeenCalledTimes(1);
  now = 5 * 60 * 1000;
  scheduler.request();
  expect(check).toHaveBeenCalledTimes(2);
  scheduler.request(true);
  expect(check).toHaveBeenCalledTimes(3);
  await vi.advanceTimersByTimeAsync(60 * 60 * 1000);
  expect(check).toHaveBeenCalledTimes(4);
  scheduler.dispose();
  scheduler.request(true);
  await vi.advanceTimersByTimeAsync(60 * 60 * 1000);
  expect(check).toHaveBeenCalledTimes(4);
});
