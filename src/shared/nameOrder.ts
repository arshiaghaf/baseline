// SPDX-FileCopyrightText: 2026 Arshia Ghaf
// SPDX-License-Identifier: GPL-3.0-only

export const compareNames = new Intl.Collator(undefined, { sensitivity: "base" }).compare;

export function sortByName(lhs: { displayName: string }, rhs: { displayName: string }): number {
  return compareNames(lhs.displayName, rhs.displayName);
}
