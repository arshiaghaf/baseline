// @vitest-environment node
// SPDX-FileCopyrightText: 2026 Arshia Ghaf
// SPDX-License-Identifier: GPL-3.0-only

import { EventEmitter } from "node:events";
import { PassThrough } from "node:stream";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

const control = vi.hoisted(() => ({
  failCleanup: false,
  cleanupCode: "EPERM",
  source: "process.stdout.write('fixture');",
  children: [] as import("node:child_process").ChildProcess[],
  accessGate: undefined as undefined | Promise<void>,
  onSpawn: undefined as undefined | (() => void)
}));

// These process-cleanup fixtures intentionally replace executable resolution and
// spawning; configuration/real-launcher behavior has its own isolated fixtures.
vi.mock("../src/main/homebrewConfiguration", async (original) => ({
  ...(await original<typeof import("../src/main/homebrewConfiguration")>()),
  checkHomebrewConfiguration: vi.fn(async () => ({ supported: true, revalidate: async () => true }))
}));

// All executable resolution and launch paths are redirected. These tests never
// invoke real Homebrew, even on a host where it is installed.
vi.mock("node:fs/promises", async (original) => ({
  ...(await original<typeof import("node:fs/promises")>()),
  realpath: async () => process.execPath,
  access: vi.fn(async () => {
    await control.accessGate;
  })
}));
vi.mock("node:child_process", async (original) => {
  const actual = await original<typeof import("node:child_process")>();
  return {
    ...actual,
    spawn: vi.fn((_path, _args, options) => {
      const child = actual.spawn(process.execPath, ["-e", control.source], options);
      control.children.push(child);
      control.onSpawn?.();
      return child;
    })
  };
});
vi.mock("../src/main/commandProcessGroup", () => ({
  terminateCommandGroup: vi.fn(async () => {
    if (control.failCleanup)
      throw Object.assign(new Error("fixture cleanup failure"), {
        code: control.cleanupCode
      });
  })
}));

beforeEach(() => {
  vi.resetModules();
  vi.clearAllMocks();
  control.failCleanup = false;
  control.cleanupCode = "EPERM";
  control.source = "process.stdout.write('fixture');";
  control.accessGate = undefined;
  control.onSpawn = undefined;
});

afterEach(async () => {
  await Promise.all(
    control.children.splice(0).map(async (child) => {
      if (child.exitCode !== null || child.signalCode !== null) return;
      await new Promise<void>((resolve) => {
        child.once("close", resolve);
        child.kill("SIGKILL");
      });
    })
  );
});

it("retains explicit cancellation when cleanup uncertainty overrides the failure classification", async () => {
  const controller = new AbortController();
  control.failCleanup = true;
  control.source = "setInterval(() => {}, 1000);";
  control.onSpawn = () => queueMicrotask(() => controller.abort());
  const { runBrewCommand, homebrewCleanupIsUnconfirmed } =
    await import("../src/main/commandRunner");
  const result = await runBrewCommand(["info"], undefined, { signal: controller.signal });
  expect(result.cancelled).toBe(true);
  expect(result.failure?.kind).toBe("cleanup");
  expect(homebrewCleanupIsUnconfirmed()).toBe(true);
});

it("quarantines uncertain mas cleanup separately from Homebrew", async () => {
  control.failCleanup = true;
  const { runMasCommand, runBrewCommand, homebrewCleanupIsUnconfirmed } =
    await import("../src/main/commandRunner");
  expect((await runMasCommand(["upgrade", "123"])).failure?.kind).toBe("cleanup");
  control.failCleanup = false;
  expect((await runMasCommand(["upgrade", "123"])).failure?.kind).toBe("cleanup");
  expect(control.children).toHaveLength(1);
  expect(homebrewCleanupIsUnconfirmed()).toBe(false);
  expect((await runBrewCommand(["--version"])).success).toBe(true);
  expect(control.children).toHaveLength(2);
});

it.each(["delayed", "stalled", "cancelled"])(
  "bounds %s stream closure after successful process-group teardown",
  async (mode) => {
    const { runBrewCommand, homebrewCleanupIsUnconfirmed } =
      await import("../src/main/commandRunner");
    const { spawn } = await import("node:child_process");
    const controller = new AbortController();
    const child = Object.assign(new EventEmitter(), {
      stdout: new PassThrough(),
      stderr: new PassThrough(),
      unref: vi.fn()
    });
    vi.mocked(spawn).mockReturnValueOnce(child as unknown as ReturnType<typeof spawn>);
    vi.useFakeTimers();
    const task = runBrewCommand(["info"], undefined, {
      signal: controller.signal,
      timeoutMs: 500,
      cleanupTimeoutMs: 100
    });
    const settled = vi.fn();
    void task.then(settled);
    try {
      await vi.advanceTimersByTimeAsync(0);
      expect(spawn).toHaveBeenCalledOnce();
      child.stdout.write("part");
      child.emit("exit", 0, null);
      await vi.advanceTimersByTimeAsync(50);
      expect(settled).not.toHaveBeenCalled();
      if (mode === "delayed") {
        child.stdout.end("ial");
        child.emit("close", 0, null);
        expect(await task).toMatchObject({ success: true, stdout: "partial" });
        expect(homebrewCleanupIsUnconfirmed()).toBe(false);
      } else {
        if (mode === "cancelled") controller.abort();
        await vi.advanceTimersByTimeAsync(50);
        expect(settled).toHaveBeenCalledOnce();
        const result = await task;
        expect(result).toMatchObject({ success: false, failure: { kind: "cleanup" }, stdout: "" });
        expect(Boolean(result.cancelled)).toBe(mode === "cancelled");
        expect(child.stdout.destroyed).toBe(true);
        expect(child.stderr.destroyed).toBe(true);
        expect(homebrewCleanupIsUnconfirmed()).toBe(true);
      }
    } finally {
      child.emit("close", 0, null);
      await vi.runAllTimersAsync();
      vi.useRealTimers();
      await task;
    }
  }
);

it.each(["EPERM", "ETIMEDOUT"])(
  "settles %s cleanup uncertainty with a live child and open pipes",
  async (code) => {
    control.failCleanup = true;
    control.cleanupCode = code;
    control.source = "setInterval(() => {}, 1000);";
    const { runBrewCommand, homebrewCleanupIsUnconfirmed } =
      await import("../src/main/commandRunner");
    const { spawn } = await import("node:child_process");
    expect(homebrewCleanupIsUnconfirmed()).toBe(false);
    const started = performance.now();
    const result = await runBrewCommand(["info"], undefined, {
      timeoutMs: 20,
      cleanupTimeoutMs: 50
    });
    expect(result.failure).toMatchObject({ kind: "cleanup", code });
    expect(homebrewCleanupIsUnconfirmed()).toBe(true);
    expect(result.success).toBe(false);
    expect(result.status).toBeNull();
    expect(result.stdout).toBe("");
    expect(performance.now() - started).toBeLessThan(500);
    const child = control.children[0]!;
    expect(child.exitCode).toBeNull();
    expect(child.signalCode).toBeNull();
    expect(child.stdout?.destroyed).toBe(true);
    expect(child.stderr?.destroyed).toBe(true);
    expect((await runBrewCommand(["info"])).failure?.kind).toBe("cleanup");
    expect(spawn).toHaveBeenCalledOnce();
  }
);

it("quarantines Homebrew after uncertain cleanup, including commands resolving paths", async () => {
  const { runBrewCommand } = await import("../src/main/commandRunner");
  const { spawn } = await import("node:child_process");
  let release!: () => void;
  let resolving!: ReturnType<typeof runBrewCommand>;
  control.onSpawn = () => {
    control.onSpawn = undefined;
    control.accessGate = new Promise<void>((resolve) => {
      release = resolve;
    });
    resolving = runBrewCommand(["outdated"]);
    control.failCleanup = true;
  };
  const initial = runBrewCommand(["info"]);
  const first = await initial;
  expect(first.failure?.kind).toBe("cleanup");
  release();
  expect((await resolving).failure?.kind).toBe("cleanup");
  const quarantined = await runBrewCommand(["upgrade", "fixture"]);
  expect(quarantined.failure?.kind).toBe("cleanup");
  expect(quarantined.failure?.message).toContain("stop any remaining Homebrew processes");
  expect(spawn).toHaveBeenCalledOnce();
});

it("applies Homebrew-only environment controls to the fake executable", async () => {
  const { runBrewCommand, runCommand } = await import("../src/main/commandRunner");
  const { spawn } = await import("node:child_process");
  expect(
    (
      await runBrewCommand(["info"], undefined, {
        env: {
          HTTPS_PROXY: "fixture-proxy",
          HOMEBREW_NO_AUTO_UPDATE: "0"
        }
      })
    ).success
  ).toBe(true);
  expect(vi.mocked(spawn).mock.calls[0]?.[2]).toMatchObject({
    env: {
      HTTPS_PROXY: "fixture-proxy",
      HOMEBREW_NO_AUTO_UPDATE: "1",
      NONINTERACTIVE: "1"
    }
  });
  await runCommand("fixture", [], undefined, { env: { HOMEBREW_NO_AUTO_UPDATE: "0" } });
  expect(vi.mocked(spawn).mock.calls[1]?.[2]).toMatchObject({
    env: { HOMEBREW_NO_AUTO_UPDATE: "0" }
  });
});

it.each(["4.0.0", "7.1.0", "unknown", "3.0.0-beta", "3.1.0"])(
  "only launches unprivileged legacy mas upgrades for version %s",
  async (version) => {
    const { runMasCommand } = await import("../src/main/commandRunner");
    const { spawn } = await import("node:child_process");
    control.source = `if(process.env.SUDO_ASKPASS || process.env.BASELINE_ASKPASS_SOCKET) process.exit(2); console.log(${JSON.stringify(version)})`;
    const result = await runMasCommand(["upgrade", "123"], {
      env: { SUDO_ASKPASS: "fixture", BASELINE_ASKPASS_SOCKET: "fixture" }
    });
    expect(result.success).toBe(version === "3.1.0");
    expect(vi.mocked(spawn).mock.calls.map((call) => call[1])).toEqual(
      version === "3.1.0" ? [["version"], ["upgrade", "123"]] : [["version"]]
    );
    if (!result.success) expect(result.appStoreHandoff).toBe(true);
  }
);
