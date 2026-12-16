// SPDX-FileCopyrightText: 2026 Arshia Ghaf
// SPDX-License-Identifier: GPL-3.0-only

import { describe, expect, it } from "vitest";
import { compareVersions, isVersionGreater, version } from "../src/shared/version";

describe("version comparison", () => {
  it("normalizes numeric version components", () => {
    expect(isVersionGreater(version("1.2.10"), version("1.2.2"))).toBe(true);
    expect(isVersionGreater(version("v3-beta"), version("2"))).toBe(true);
    expect(compareVersions(version("1.0"), version("1.0.0"))).toBe(0);
    expect(compareVersions(version(undefined), version(""))).toBe(0);
  });

  it("compares decimal segments exactly beyond the safe integer range", () => {
    const first = "20261216100000000";
    const next = "20261216100000001";
    expect(compareVersions(first, next)).toBeLessThan(0);
    expect(compareVersions(`1.0-rc.${next}`, `1-rc.${first}`)).toBeGreaterThan(0);
    expect(compareVersions(`000${next}.0`, next)).toBe(0);
    expect(compareVersions("9".repeat(320), "1" + "0".repeat(320))).toBeLessThan(0);
  });

  it("orders prerelease suffixes before matching stable releases", () => {
    expect(compareVersions(version("1.0.0"), version("1.0.0-beta.2"))).toBeGreaterThan(0);
    expect(compareVersions(version("1.0.0-beta.2"), version("1.0.0"))).toBeLessThan(0);
    expect(compareVersions(version("2.0"), version("2.0-rc.1"))).toBeGreaterThan(0);
    expect(compareVersions(version("2.0-rc.1"), version("2.0"))).toBeLessThan(0);
    expect(compareVersions(version("1.0.0-rc.1"), version("1.0.0-beta.9"))).toBeGreaterThan(0);
    expect(compareVersions(version("1.0.0-beta.10"), version("1.0.0-beta.2"))).toBeGreaterThan(0);
  });
});
