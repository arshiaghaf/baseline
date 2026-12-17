// SPDX-FileCopyrightText: 2026 Arshia Ghaf
// SPDX-License-Identifier: GPL-3.0-only

/**
 * Index case-sensitive evidence without choosing an arbitrary duplicate.
 * Multiple aliases from one entry are still one match; separate entries with
 * the same key are ambiguous, even if their contents are identical.
 */
export function uniqueHomebrewEntries<T>(
  entries: readonly T[],
  keys: (entry: T) => (string | undefined)[]
): (key: string) => T | undefined {
  const matches = new Map<string, T | undefined>();
  for (const entry of entries) {
    const names = keys(entry);
    for (const key of names.length < 2 ? names : new Set(names)) {
      if (key !== undefined) matches.set(key, matches.has(key) ? undefined : entry);
    }
  }
  return (key) => matches.get(key);
}
