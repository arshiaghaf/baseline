// @vitest-environment node
// SPDX-FileCopyrightText: 2026 Arshia Ghaf
// SPDX-License-Identifier: GPL-3.0-only

import { spawnSync } from "node:child_process";
import { copyFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { expect, it, vi } from "vitest";
import {
  assertAvailableReleaseIdentity,
  checkNotaryProfile,
  officialTeamID
} from "../scripts/official-signing-identity.mjs";

it("uses the pinned Sparkle tools after an upstream version change", () => {
  const root = mkdtempSync(path.join(tmpdir(), "baseline-sparkle-tools-"));
  try {
    const pin = "9.8.7";
    const bin = path.join(root, "node_modules/.cache/baseline-sparkle", pin, "upstream/bin");
    const native = path.join(root, "native/self-updater");
    mkdirSync(bin, { recursive: true });
    mkdirSync(native, { recursive: true });
    mkdirSync(path.join(root, "scripts"));
    const script = "scripts/prepare-signed-updates.sh";
    copyFileSync(script, path.join(root, script));
    copyFileSync(
      "scripts/release-build-number.mjs",
      path.join(root, "scripts/release-build-number.mjs")
    );
    writeFileSync(path.join(root, "package.json"), JSON.stringify({ version: "1.0.0" }));
    writeFileSync(path.join(native, "upstream.json"), JSON.stringify({ version: pin }));
    writeFileSync(
      path.join(native, "publisher.json"),
      JSON.stringify({ keychainAccount: "fixture", publicKey: "expected" })
    );
    // No real tools, signing keys, packaging or network: stop at the publisher check.
    writeFileSync(path.join(root, "npm"), "#!/bin/sh\nexit 0\n", { mode: 0o755 });
    writeFileSync(path.join(bin, "generate_keys"), "#!/bin/sh\necho mismatch\n", { mode: 0o755 });
    const result = spawnSync("bash", [script, "1.0.0"], {
      cwd: root,
      encoding: "utf8",
      env: { PATH: `${root}:${process.env.PATH}` }
    });
    expect(result.stderr).toContain("does not match the approved publisher");
    expect(result.status).toBe(1);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

it("reports unavailable distribution identities and notary profile failures", () => {
  const identity = `Developer ID Application: Fixture (${officialTeamID})`;
  const identities = () => `  1) 0000000000000000000000000000000000000000 "${identity}"\n`;
  expect(() => assertAvailableReleaseIdentity(identity, () => "")).toThrow(
    "Developer ID identity is unavailable"
  );
  assertAvailableReleaseIdentity(identity, identities);
  const readHistory = vi.fn<(name: string) => void>();
  readHistory.mockImplementationOnce(() => {
    throw new Error("No Keychain password item");
  });
  expect(() => checkNotaryProfile("fixture-profile", readHistory)).toThrow(
    "Could not verify the notarytool profile"
  );
  checkNotaryProfile("fixture-profile", readHistory);
  expect(readHistory).toHaveBeenCalledWith("fixture-profile");
});

it.each([
  [{ BASELINE_SIGNING_IDENTITY: "fixture" }, "Set your notarytool Keychain profile name"],
  [
    { BASELINE_SIGNING_IDENTITY: "fixture", BASELINE_NOTARY_PROFILE: "fixture-profile" },
    "Official Baseline releases must retain their Developer ID team"
  ]
])("stops official staging before artifact or Sparkle work: %j", (env, expected) => {
  const root = mkdtempSync(path.join(tmpdir(), "baseline-stage-preflight-"));
  try {
    mkdirSync(path.join(root, "scripts"));
    const script = "scripts/prepare-signed-updates.sh";
    copyFileSync(script, path.join(root, script));
    copyFileSync(
      "scripts/release-build-number.mjs",
      path.join(root, "scripts/release-build-number.mjs")
    );
    for (const helper of ["check-release-credentials.mjs", "official-signing-identity.mts"]) {
      copyFileSync(path.join("scripts", helper), path.join(root, "scripts", helper));
    }
    writeFileSync(path.join(root, "package.json"), JSON.stringify({ version: "1.0.0" }));
    writeFileSync(path.join(root, "npm"), "#!/bin/sh\necho unexpected-sparkle >&2\nexit 31\n", {
      mode: 0o755
    });
    const result = spawnSync("bash", [script, "1.0.0", "--ci-run", "42"], {
      cwd: root,
      encoding: "utf8",
      env: { PATH: `${root}:${process.env.PATH}`, ...env }
    });
    expect(result.status).toBe(1);
    expect(result.stderr).toContain(expected);
    expect(result.stderr).not.toContain("unexpected-sparkle");
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
