// SPDX-FileCopyrightText: 2026 Arshia Ghaf
// SPDX-License-Identifier: GPL-3.0-only

import { expect, it } from "vitest";
import { preservePreviousHomebrewInventoryMembership } from "../src/main/homebrewReconciliation";
import type { HomebrewManagedItem } from "../src/shared/domain";
import { version } from "../src/shared/version";

function formula(
  token: string,
  tap = "homebrew/core",
  oldNames: string[] = []
): HomebrewManagedItem {
  return {
    id: `formula:${token}`,
    kind: "formula",
    name: token,
    token,
    installedVersion: version("1"),
    isOutdated: false,
    formulaIdentity: {
      name: token,
      fullName: tap === "homebrew/core" ? token : `${tap}/${token}`,
      tap,
      oldNames
    },
    formulaIdentityVerified: true
  };
}

it("reconciles large inventories without revalidating every prior identity for every current formula", () => {
  const items = Array.from({ length: 500 }, (_, i) => formula(`tool-${i}`));
  const current = items.map((item) => ({ ...item }));
  let evidenceReads = 0;
  for (const item of items) {
    const identity = item.formulaIdentity!;
    Object.defineProperty(item, "formulaIdentity", {
      get: () => {
        evidenceReads++;
        return identity;
      }
    });
  }
  expect(preservePreviousHomebrewInventoryMembership(current, items, undefined)).toEqual(current);
  expect(evidenceReads).toBeLessThanOrEqual(items.length * 5);
});

it("deduplicates same-tap alias evidence without making distinct prior matches interchangeable", () => {
  const previous = formula("old", "example/tools");
  const renamed = formula("new", "example/tools", ["old", "example/tools/old"]);
  const otherTap = { ...formula("old", "elsewhere/tools"), id: "formula:other-old" };
  expect(
    preservePreviousHomebrewInventoryMembership([renamed], [previous, otherTap], undefined)[0]?.id
  ).toBe(previous.id);
  const ambiguous = { ...formula("old", "example/tools"), id: "formula:duplicate" };
  expect(
    preservePreviousHomebrewInventoryMembership([renamed], [previous, ambiguous], undefined)[0]?.id
  ).toBe(renamed.id);
});
