// SPDX-FileCopyrightText: 2026 Arshia Ghaf
// SPDX-License-Identifier: GPL-3.0-only

// Standalone Node scripts cannot import the app's bundler-resolved TS module.
// Keep parity with src/shared/buildNumber.ts, including the two reserved digits.
export function buildNumberForAppVersion(version) {
  if (!/^(0|[1-9]\d*)\.(0|[1-9]\d?)\.(0|[1-9]\d?)$/.test(version)) {
    throw new Error("Invalid stable release version");
  }
  const [major, minor, patch] = version.split(".").map(Number);
  const build = major * 1_000_000 + minor * 10_000 + patch * 100;
  if (!Number.isSafeInteger(build) || build <= 0) throw new Error("Invalid release build number");
  return String(build);
}
