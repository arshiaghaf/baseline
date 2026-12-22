// @vitest-environment node
// SPDX-FileCopyrightText: 2026 Arshia Ghaf
// SPDX-License-Identifier: GPL-3.0-only
import { beforeEach, expect, it, vi } from "vitest";
import { readFile, realpath } from "node:fs/promises";
import { signedUpdaterIsAvailable } from "../src/main/signedSelfUpdater";
import { signedUpdateFeedURL } from "../src/shared/signedSelfUpdate";
vi.mock("node:fs/promises", () => ({ readFile: vi.fn(), realpath: vi.fn() }));
const options = {
  bundlePath: "/Applications/Baseline.app",
  resourcesPath: "/fixture/resources",
  home: "/fixture/home",
  packaged: true,
  isolatedProfile: false,
  platform: "darwin",
  architecture: "arm64"
};
beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(readFile).mockResolvedValue(
    JSON.stringify({
      enabled: true,
      publicKey: "pfIShU4dEXqPd5ObYNfDBiQWcXozk7estwzTnF9BamQ=",
      feedURL: signedUpdateFeedURL
    })
  );
  vi.mocked(realpath).mockResolvedValue(options.bundlePath);
});
it("admits a canonical packaged app without requiring any Homebrew inventory", async () => {
  await expect(signedUpdaterIsAvailable(options)).resolves.toBe(true);
});

it("admits an app in the user's Applications directory", async () => {
  const bundlePath = "/fixture/home/Applications/Baseline.app";
  vi.mocked(realpath).mockResolvedValue(bundlePath);
  await expect(signedUpdaterIsAvailable({ ...options, bundlePath })).resolves.toBe(true);
});

it.each([
  { packaged: false },
  { isolatedProfile: true },
  { architecture: "x64" },
  { platform: "linux" }
])("keeps unsupported installations manual %j", async (change) => {
  await expect(signedUpdaterIsAvailable({ ...options, ...change })).resolves.toBe(false);
});

it("rechecks configuration and canonical path on each check", async () => {
  await expect(signedUpdaterIsAvailable(options)).resolves.toBe(true);
  vi.mocked(readFile).mockRejectedValueOnce(new Error("replaced"));
  await expect(signedUpdaterIsAvailable(options)).resolves.toBe(false);
  vi.mocked(realpath).mockRejectedValueOnce(new Error("removed"));
  await expect(signedUpdaterIsAvailable(options)).resolves.toBe(false);
  await expect(signedUpdaterIsAvailable(options)).resolves.toBe(true);
});

it("refuses symlinked or unexpected install paths", async () => {
  vi.mocked(realpath).mockResolvedValue("/opt/homebrew/Caskroom/example/Baseline.app");
  await expect(signedUpdaterIsAvailable(options)).resolves.toBe(false);
  vi.mocked(realpath).mockResolvedValue("/Downloads/Baseline.app");
  await expect(
    signedUpdaterIsAvailable({ ...options, bundlePath: "/Downloads/Baseline.app" })
  ).resolves.toBe(false);
});

it.each(["{}", "{broken", JSON.stringify({ enabled: true })])(
  "fails closed for damaged config %s",
  async (contents) => {
    vi.mocked(readFile).mockResolvedValue(contents);
    await expect(signedUpdaterIsAvailable(options)).resolves.toBe(false);
  }
);
