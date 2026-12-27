// @vitest-environment node
// SPDX-FileCopyrightText: 2026 Arshia Ghaf
// SPDX-License-Identifier: GPL-3.0-only

import { describe, expect, it } from "vitest";
import {
  assertOfficialDesignatedRequirement,
  assertOfficialDistributionIdentity,
  officialAppRequirement,
  officialTeamID
} from "../scripts/official-signing-identity.mjs";

describe("official release permission continuity", () => {
  it("allows certificate renewal for the established signing team", () => {
    expect(() =>
      assertOfficialDistributionIdentity(`Developer ID Application: Renewed (${officialTeamID})`)
    ).not.toThrow();
  });

  it.each([
    "-",
    "Apple Development: Name (QYB6GN2HTX)",
    "Developer ID Application: Name (ABCDEFGHIJ)"
  ])("rejects an unrelated or local signing identity: %s", (identity) =>
    expect(() => assertOfficialDistributionIdentity(identity)).toThrow()
  );

  it("accepts the designated requirement format observed in both v0.13.0 and v0.13.1", () => {
    const printed = officialAppRequirement.replaceAll(" exists", " /* exists */");
    expect(() =>
      assertOfficialDesignatedRequirement(
        `Executable=/Applications/Baseline.app/Contents/MacOS/Baseline\ndesignated => ${printed}\n`
      )
    ).not.toThrow();
    expect(() =>
      assertOfficialDesignatedRequirement(
        `designated => ${officialAppRequirement.replace(officialTeamID, `"${officialTeamID}"`)}`
      )
    ).not.toThrow();
  });

  it.each([
    'cdhash H"aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa"',
    officialAppRequirement.replace(officialTeamID, "ABCDEFGHIJ"),
    officialAppRequirement.replace("com.arshiaghaf.baseline", "com.example.baseline"),
    `${officialAppRequirement} and cdhash H"aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa"`,
    `designated => ${officialAppRequirement}\ndesignated => ${officialAppRequirement}`,
    ""
  ])("rejects unstable or unexpected requirements (%s)", (requirement) => {
    expect(() => assertOfficialDesignatedRequirement(`designated => ${requirement}`)).toThrow();
  });
});
