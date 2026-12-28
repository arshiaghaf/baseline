// SPDX-FileCopyrightText: 2026 Arshia Ghaf
// SPDX-License-Identifier: GPL-3.0-only

import { describe, expect, it } from "vitest";
import { buildNumberForAppVersion, validBuildNumber } from "../src/shared/buildNumber";
import {
  buildNumberForAppVersion as releaseBuildNumber,
  nextCalendarVersion,
  verifyCalendarTransition,
  calendarReleaseDate
} from "../scripts/release-build-number.mjs";

describe("build numbers", () => {
  it("derives public release build numbers with room for one-off rebuilds", () => {
    expect(buildNumberForAppVersion("0.1.0")).toBe("10000");
    expect(buildNumberForAppVersion("0.2.0")).toBe("20000");
    expect(buildNumberForAppVersion("0.3.0")).toBe("30000");
    expect(validBuildNumber("30001")).toBe("30001");
    expect(buildNumberForAppVersion("0.3.1")).toBe("30100");
    expect(buildNumberForAppVersion("0.4.0")).toBe("40000");
  });

  it("keeps pre-1.0 and post-1.0 build numbers monotonic", () => {
    expect(buildNumberForAppVersion("0.3.10")).toBe("31000");
    expect(buildNumberForAppVersion("0.4.0")).toBe("40000");
    expect(buildNumberForAppVersion("1.0.0")).toBe("1000000");
    expect(buildNumberForAppVersion("1.0.1")).toBe("1000100");
    expect(buildNumberForAppVersion("1.1.0")).toBe("1010000");
    expect(buildNumberForAppVersion("3.0.0")).toBe("3000000");
  });

  it("does not derive release build numbers for prerelease or build suffixes", () => {
    expect(buildNumberForAppVersion("0.3.0-beta.1")).toBeUndefined();
    expect(buildNumberForAppVersion("0.3.0+build.1")).toBeUndefined();
  });

  it("does not derive release build numbers for components outside packed slots", () => {
    expect(buildNumberForAppVersion("0.3.100")).toBeUndefined();
    expect(buildNumberForAppVersion("0.100.0")).toBeUndefined();
    expect(buildNumberForAppVersion("0.03.0")).toBeUndefined();
  });
});

describe("calendar releases", () => {
  it.each([
    ["2026.101.1", "1000001"],
    ["2026.1228.2", "1036102"],
    ["2026.1231.99", "1036499"],
    ["2027.101.1", "1036501"],
    ["2028.229.1", "1078901"]
  ])("derives the same scalar in the app and packaging tools (%s)", (version, expected) => {
    expect(buildNumberForAppVersion(version)).toBe(expected);
    expect(releaseBuildNumber(version)).toBe(expected);
  });

  it.each([
    "2025.1228.1",
    "2026.229.1",
    "2026.431.1",
    "2026.1301.1",
    "2026.101.0",
    "2026.101.100",
    "2026.0101.1",
    "2026.101.01",
    "2026.100.1"
  ])("rejects an invalid calendar version without a legacy fallback (%s)", (version) => {
    expect(buildNumberForAppVersion(version)).toBeUndefined();
    expect(() => releaseBuildNumber(version)).toThrow();
  });

  it("uses Toronto dates and increments an existing release on the same day", () => {
    const late = new Date("2026-12-29T04:59:59Z");
    const midnight = new Date("2026-12-29T05:00:00Z");
    expect(nextCalendarVersion("2026.1228.1", late)).toBe("2026.1228.2");
    expect(nextCalendarVersion("2026.1228.1", midnight)).toBe("2026.1229.1");
    expect(() => nextCalendarVersion("2026.1228.99", late)).toThrow(
      "Daily release sequence exhausted"
    );
    expect(() => nextCalendarVersion("2026.1229.1", late)).toThrow("Invalid release calendar date");
  });

  it("permits publishing after midnight without allowing future dates or invalid sequences", () => {
    const now = new Date("2026-12-29T05:00:00Z");
    expect(() => verifyCalendarTransition("2026.1228.1", "2026.1228.2", now)).not.toThrow();
    expect(() => verifyCalendarTransition("2026.1228.1", "2026.1229.1", now)).not.toThrow();
    expect(() => verifyCalendarTransition("2026.1228.1", "2026.1230.1", now)).toThrow(
      "Invalid release calendar date"
    );
    expect(() => verifyCalendarTransition("2026.1228.1", "2026.1227.1", now)).toThrow(
      "Invalid release calendar date"
    );
    expect(() => verifyCalendarTransition("2026.1228.1", "2026.1228.3", now)).toThrow(
      "Invalid daily release sequence"
    );
    expect(() => verifyCalendarTransition("2026.1228.1", "2026.1229.2", now)).toThrow(
      "Invalid daily release sequence"
    );
    expect(calendarReleaseDate("2026.1228.2")).toBe("2026-12-28");
  });
});
