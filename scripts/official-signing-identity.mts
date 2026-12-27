// SPDX-FileCopyrightText: 2026 Arshia Ghaf
// SPDX-License-Identifier: GPL-3.0-only

import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";

// Public signing identity of the first notarized release, v0.13.0. TCC stores
// code requirements, not version numbers. Certificate renewal within this team
// must remain possible; a team transfer requires an explicit migration plan.
export const officialTeamID = "QYB6GN2HTX";
const officialBundleID = "com.arshiaghaf.baseline";
export const officialAppRequirement = `identifier "${officialBundleID}" and anchor apple generic and certificate 1[field.1.2.840.113635.100.6.2.6] exists and certificate leaf[field.1.2.840.113635.100.6.1.13] exists and certificate leaf[subject.OU] = ${officialTeamID}`;

export function assertOfficialDistributionIdentity(identity: string): void {
  assert.match(
    identity,
    new RegExp(`^Developer ID Application: .+ \\(${officialTeamID}\\)$`),
    "Official Baseline releases must retain their Developer ID team to preserve macOS grants."
  );
}

/** Fail early during staging and re-check the selected identity just before signing. */
export function assertAvailableReleaseIdentity(
  identity: string,
  list = () =>
    execFileSync("/usr/bin/security", ["find-identity", "-v", "-p", "codesigning"], {
      encoding: "utf8"
    })
) {
  assertOfficialDistributionIdentity(identity);
  assert.ok(
    list()
      .split("\n")
      .some((line) => line.trimEnd().endsWith(`"${identity}"`)),
    "Developer ID identity is unavailable"
  );
}

/** Read-only authentication; discard the team's submission history. */
export function checkNotaryProfile(
  profile: string,
  check: (name: string) => void = (name) =>
    execFileSync("/usr/bin/xcrun", ["notarytool", "history", "--keychain-profile", name], {
      stdio: ["ignore", "ignore", "inherit"],
      timeout: 60_000
    })
) {
  try {
    check(profile);
  } catch (cause) {
    throw new Error(
      "Could not verify the notarytool profile. Check Apple connectivity and Keychain access in this same session before retrying.",
      { cause }
    );
  }
}

export function assertOfficialDesignatedRequirement(output: string): void {
  const lines = output.split(/\r?\n/).filter((line) => line.startsWith("designated => "));
  assert.equal(lines.length, 1, "Expected one designated code requirement.");
  const normalize = (requirement: string) =>
    requirement
      .replace(/\/\*\s*exists\s*\*\//g, "exists") // codesign displays existence as a comment
      .replace(new RegExp(`"${officialTeamID}"`, "g"), officialTeamID)
      .replace(/\s+/g, " ")
      .trim();
  assert.equal(
    normalize(lines[0]!.slice("designated => ".length)),
    officialAppRequirement,
    "Official Baseline's designated requirement changed; macOS grants may not survive upgrades."
  );
}

export function verifyOfficialSignedApp(app: string): void {
  // Validate the actual signature against the prior releases' requirement,
  // then make sure future versions will have that same requirement to satisfy.
  execFileSync(
    "/usr/bin/codesign",
    ["--verify", "--strict", "-R", `=${officialAppRequirement}`, app],
    {
      stdio: "pipe"
    }
  );
  const display = spawnSync("/usr/bin/codesign", ["-d", "-r-", app], { encoding: "utf8" });
  if (display.error) throw display.error;
  assert.equal(display.status, 0, "Could not read official Baseline's designated requirement.");
  assertOfficialDesignatedRequirement(`${display.stdout}\n${display.stderr}`);
}
