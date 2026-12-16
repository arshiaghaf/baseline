// SPDX-FileCopyrightText: 2026 Arshia Ghaf
// SPDX-License-Identifier: GPL-3.0-only

import type { ForgeHookFn, ResolvedForgeConfig } from "@electron-forge/shared-types";
import { execFileSync } from "node:child_process";
import path from "node:path";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import {
  localAdHocSigningOptions,
  macSigningOptions,
  verifyPackagedMacSignatures
} from "../macSigning.config";

vi.mock("node:child_process", async (importOriginal) => {
  const actual = await importOriginal<typeof import("node:child_process")>();
  const mocked = { ...actual, execFileSync: vi.fn(() => "26") };
  return { ...mocked, default: mocked };
});

describe("macOS package signing policy", () => {
  let config: typeof import("../forge.config").default;
  beforeAll(async () => {
    vi.stubEnv("BASELINE_SIGNING_IDENTITY", undefined);
    config = (await import("../forge.config")).default;
  });
  afterAll(() => vi.unstubAllEnvs());
  beforeEach(() => vi.mocked(execFileSync).mockReset());

  it("wires certificate-free signing and a final production verification gate", () => {
    expect(config.packagerConfig?.osxSign).toMatchObject({
      identity: "-",
      identityValidation: false,
      continueOnError: false,
      strictVerify: true,
      preAutoEntitlements: false,
      preEmbedProvisioningProfile: false
    });
    expect(config.hooks?.postPackage).toBe(verifyPackagedMacSignatures);
    const options = localAdHocSigningOptions().optionsForFile?.("Fixture Helper (Renderer).app", {
      platform: "darwin"
    });
    expect(options).toEqual({
      hardenedRuntime: false,
      timestamp: "none",
      entitlements: ["com.apple.security.cs.allow-jit"]
    });
  });

  it("uses hardened, timestamped Developer ID signing only when explicitly selected", () => {
    const identity = "Developer ID Application: Fixture (ABCDEFGHIJ)";
    const options = macSigningOptions(identity);
    expect(options).toMatchObject({ identity, identityValidation: true, continueOnError: false });
    expect(options.optionsForFile?.("Fixture.app", { platform: "darwin" })).toEqual({
      hardenedRuntime: true,
      entitlements: ["com.apple.security.cs.allow-jit"]
    });
  });

  it.each([
    "",
    "-",
    "Apple Development: Fixture (ABCDEFGHIJ)",
    "Developer ID Application: Fixture"
  ])("rejects invalid distribution identity %s rather than falling back to ad-hoc", (identity) =>
    expect(() => macSigningOptions(identity)).toThrow("Developer ID Application")
  );

  it.each(["arm64"] as const)(
    "verifies every %s package without replacing its signature",
    async (arch) => {
      const distributionConfig = {
        packagerConfig: {
          name: "Fixture",
          osxSign: { identity: "Developer ID Application: Fixture" }
        }
      } as ResolvedForgeConfig;
      await verifyPackagedMacSignatures(distributionConfig, {
        platform: "darwin",
        arch,
        outputPaths: ["out/one", "out/two"]
      });
      expect(vi.mocked(execFileSync).mock.calls).toEqual(
        ["out/one", "out/two"].map((output) => [
          "/usr/bin/codesign",
          ["--verify", "--deep", "--strict", "--verbose=2", path.join(output, "Fixture.app")],
          { stdio: "pipe" }
        ])
      );
    }
  );

  it("fails packaging when verification fails", async () => {
    vi.mocked(execFileSync).mockImplementationOnce(() => {
      throw new Error("invalid resource seal");
    });
    await expect(async () => {
      await verifyPackagedMacSignatures(config as ResolvedForgeConfig, {
        platform: "darwin",
        arch: "arm64",
        outputPaths: ["out/fixture"]
      });
    }).rejects.toThrow("invalid resource seal");
  });

  it("rejects a missing macOS package rather than silently skipping verification", async () => {
    await expect(
      verifyPackagedMacSignatures(config as ResolvedForgeConfig, {
        platform: "darwin",
        arch: "arm64",
        outputPaths: []
      })
    ).rejects.toThrow("No packaged macOS app");
  });

  it.each([
    ["darwin", "x64"],
    ["darwin", "universal"],
    ["linux", "arm64"]
  ] as const)(
    "rejects unsupported package target %s/%s before packaging",
    async (platform, arch) => {
      const hook = config.hooks!.prePackage!;
      expect(typeof hook).toBe("function");
      await expect(
        (hook as ForgeHookFn<"prePackage">)(config as ResolvedForgeConfig, platform, arch)
      ).rejects.toThrow("Apple Silicon");
      expect(execFileSync).not.toHaveBeenCalled();
    }
  );

  it("accepts the Apple Silicon package target", async () => {
    await expect(
      (config.hooks!.prePackage as ForgeHookFn<"prePackage">)(
        config as ResolvedForgeConfig,
        "darwin",
        "arm64"
      )
    ).resolves.toBeUndefined();
  });

  it("leaves non-macOS packages alone", async () => {
    await verifyPackagedMacSignatures(config as ResolvedForgeConfig, {
      platform: "linux",
      arch: "x64",
      outputPaths: ["out/linux"]
    });
    expect(execFileSync).not.toHaveBeenCalled();
  });
});
