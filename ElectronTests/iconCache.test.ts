// SPDX-FileCopyrightText: 2026 Arshia Ghaf
// SPDX-License-Identifier: GPL-3.0-only

import {
  mkdtemp,
  rm,
  symlink,
  writeFile,
  rename,
  utimes,
  readFile,
  unlink
} from "node:fs/promises";
import * as files from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { IconCache } from "../src/main/iconCache";

vi.mock("node:fs/promises", async (importOriginal) => {
  const originals = await importOriginal<typeof import("node:fs/promises")>();
  return { ...originals, stat: vi.fn(originals.stat) };
});
const directories: string[] = [];
afterEach(async () => {
  vi.useRealTimers();
  await Promise.all(
    directories.splice(0).map((directory) => rm(directory, { recursive: true, force: true }))
  );
});
async function fixture() {
  const directory = await mkdtemp(path.join(os.tmpdir(), "baseline-icon-cache-"));
  directories.push(directory);
  const icon = path.join(directory, "Audit.icns");
  await writeFile(icon, "first");
  const load = vi.fn(async () => ({ dataURL: "data:image/png;base64,fixture" }));
  return { directory, icon, load, cache: new IconCache(load) };
}

describe("fingerprinted icon caching", () => {
  it("shares unchanged loads, including canonical aliases", async () => {
    const { directory, icon, load, cache } = await fixture();
    const alias = path.join(directory, "Alias.icns");
    await symlink(icon, alias);
    const [one, two] = await Promise.all([cache.get(icon), cache.get(alias)]);
    expect(two).toEqual(one);
    expect(await cache.get(icon)).toEqual(one);
    expect(load).toHaveBeenCalledTimes(1);
  });

  it("reloads changed and replaced files, including replacements with matching size and mtime", async () => {
    const { directory, icon, load, cache } = await fixture();
    await cache.get(icon);
    await writeFile(icon, "longer version");
    await cache.get(icon);
    const timestamp = new Date("2026-10-01T00:00:00Z");
    await utimes(icon, timestamp, timestamp);
    await cache.get(icon);
    const replacement = path.join(directory, "replacement.icns");
    await writeFile(replacement, "longer version");
    await utimes(replacement, timestamp, timestamp);
    await rename(replacement, icon);
    await cache.get(icon);
    expect(load).toHaveBeenCalledTimes(4);
  });

  it("does not retain missing icons and keeps Electron padding policy separate", async () => {
    const { directory, icon, load, cache } = await fixture();
    const missing = path.join(directory, "New.icns");
    expect(await cache.get(missing)).toEqual({});
    await writeFile(missing, "new");
    await cache.get(missing);
    await cache.get(icon);
    const generic = path.join(directory, "electron.icns");
    await symlink(icon, generic);
    await cache.get(generic);
    expect(load).toHaveBeenCalledTimes(3);
    expect(load).toHaveBeenLastCalledWith(generic);
  });

  it("retries empty/failed conversions after a short delay", async () => {
    const { icon } = await fixture();
    vi.useFakeTimers();
    const load = vi.fn().mockResolvedValueOnce({}).mockResolvedValueOnce({ dataURL: "recovered" });
    const cache = new IconCache(load);
    await cache.get(icon);
    await cache.get(icon);
    expect(load).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(30_000);
    expect(await cache.get(icon)).toEqual({ dataURL: "recovered" });
  });

  it("evicts the least recently used icon by entry count and byte budget", async () => {
    const { directory, icon, load } = await fixture();
    const second = path.join(directory, "Second.icns");
    const third = path.join(directory, "Third.icns");
    await writeFile(second, "second");
    await writeFile(third, "third");
    const cache = new IconCache(load, 2, 1_000);
    await cache.get(icon);
    await cache.get(second);
    await cache.get(icon);
    await cache.get(third);
    await cache.get(icon);
    expect(load).toHaveBeenCalledTimes(3);
    await cache.get(second);
    expect(load).toHaveBeenCalledTimes(4);
    const byteCache = new IconCache(load, 10, 60);
    await byteCache.get(icon);
    await byteCache.get(second);
    await byteCache.get(icon);
    expect(load).toHaveBeenCalledTimes(7);
  });
});

it("does not cache an icon read through an alias that changes during conversion", async () => {
  const { directory, icon } = await fixture();
  const alias = path.join(directory, "Alias.icns");
  const other = path.join(directory, "Other.icns");
  await writeFile(other, "other");
  await symlink(icon, alias);
  let reached!: () => void;
  const started = new Promise<void>((resolve) => {
    reached = resolve;
  });
  let resume!: () => void;
  const waiting = new Promise<void>((resolve) => {
    resume = resolve;
  });
  const load = vi.fn(async (file: string) => {
    if (file === alias) {
      reached();
      await waiting;
    }
    return { dataURL: await readFile(file, "utf8") };
  });
  const cache = new IconCache(load);
  const pending = cache.get(alias);
  try {
    await started;
    await unlink(alias);
    await symlink(other, alias);
  } finally {
    resume();
  }
  await pending;
  expect(await cache.get(icon)).toEqual({ dataURL: "first" });
});

it("does not let an older conversion evict a newer cached icon", async () => {
  const { icon } = await fixture();
  let reached!: () => void;
  const started = new Promise<void>((resolve) => {
    reached = resolve;
  });
  let resume!: () => void;
  const waiting = new Promise<void>((resolve) => {
    resume = resolve;
  });
  const load = vi.fn(async (file: string) => {
    const value = await readFile(file, "utf8");
    if (value === "first") {
      reached();
      await waiting;
    }
    return { dataURL: value };
  });
  const cache = new IconCache(load);
  const pending = cache.get(icon);
  try {
    await started;
    await writeFile(icon, "newer value");
    expect(await cache.get(icon)).toEqual({ dataURL: "newer value" });
  } finally {
    resume();
  }
  await pending;
  expect(await cache.get(icon)).toEqual({ dataURL: "newer value" });
  expect(load).toHaveBeenCalledTimes(2);
});

it("treats a shared conversion rejection as a best-effort miss for every caller", async () => {
  const { icon } = await fixture();
  let reject!: (error: Error) => void;
  const load = vi.fn(
    () =>
      new Promise<never>((_, fail) => {
        reject = fail;
      })
  );
  const cache = new IconCache(load);
  const { stat } = await vi.importActual<typeof import("node:fs/promises")>("node:fs/promises");
  let checked!: () => void;
  const joined = new Promise<void>((resolve) => {
    checked = resolve;
  });
  let checks = 0;
  const spy = vi.mocked(files.stat).mockImplementation((async (file, options) => {
    const result = await stat(file, options);
    if (++checks === 2) setImmediate(checked);
    return result;
  }) as typeof stat);
  try {
    const first = cache.get(icon);
    await vi.waitFor(() => expect(load).toHaveBeenCalledOnce());
    const second = cache.get(icon);
    await joined;
    reject(new Error("conversion interrupted"));
    await expect(Promise.all([first, second])).resolves.toEqual([{}, {}]);
    expect(load).toHaveBeenCalledOnce();
  } finally {
    spy.mockReset().mockImplementation(stat);
  }
});
