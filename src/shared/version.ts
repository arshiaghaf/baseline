// SPDX-FileCopyrightText: 2026 Arshia Ghaf
// SPDX-License-Identifier: GPL-3.0-only

export type VersionValue = {
  raw: string;
};

export function version(raw?: string | null): VersionValue {
  return {
    raw: (raw ?? "").trim()
  };
}

type ParsedVersion = {
  core: string[];
  prerelease?: {
    rank: number;
    components: string[];
  };
};

const prereleaseRanks: ReadonlyMap<string, number> = new Map([
  ["dev", 0],
  ["snapshot", 0],
  ["nightly", 0],
  ["canary", 0],
  ["alpha", 1],
  ["a", 1],
  ["beta", 2],
  ["b", 2],
  ["pre", 3],
  ["preview", 3],
  ["rc", 4],
  ["candidate", 4]
] as const);

function parseVersion(value: VersionValue | string): ParsedVersion {
  const raw = typeof value === "string" ? value : (value?.raw ?? "");
  const result: ParsedVersion = { core: [] };
  for (const [token] of raw.toLowerCase().matchAll(/[a-z]+|\d+/giu)) {
    if (/^\d/u.test(token)) {
      // Timestamp-style build IDs can exceed Number.MAX_SAFE_INTEGER. Preserve
      // all significant digits so consecutive builds stay distinguishable.
      const components = result.prerelease?.components ?? result.core;
      components.push(token.replace(/^0+(?=\d)/u, ""));
    } else if (result.core.length && !result.prerelease) {
      const rank = prereleaseRanks.get(token);
      if (rank !== undefined) result.prerelease = { rank, components: [] };
    }
  }
  return result;
}

function compareComponents(lhs: string[], rhs: string[]): number {
  const count = Math.max(lhs.length, rhs.length);
  for (let index = 0; index < count; index += 1) {
    const leftValue = lhs[index] ?? "0";
    const rightValue = rhs[index] ?? "0";
    if (leftValue.length !== rightValue.length)
      return leftValue.length < rightValue.length ? -1 : 1;
    if (leftValue !== rightValue) return leftValue < rightValue ? -1 : 1;
  }
  return 0;
}

export function isSameCorePrereleasePromotion(remote: VersionValue, local: VersionValue): boolean {
  const left = parseVersion(remote);
  const right = parseVersion(local);
  return (
    Boolean(left.prerelease || right.prerelease) && compareComponents(left.core, right.core) === 0
  );
}

export function compareVersions(lhs: VersionValue | string, rhs: VersionValue | string): number {
  const left = parseVersion(lhs);
  const right = parseVersion(rhs);
  const coreComparison = compareComponents(left.core, right.core);
  if (coreComparison !== 0) {
    return coreComparison;
  }

  if (left.prerelease && !right.prerelease) {
    return -1;
  }
  if (!left.prerelease && right.prerelease) {
    return 1;
  }
  if (left.prerelease && right.prerelease) {
    const rankComparison = left.prerelease.rank - right.prerelease.rank;
    return (
      rankComparison || compareComponents(left.prerelease.components, right.prerelease.components)
    );
  }

  return 0;
}

export function isVersionGreater(lhs: VersionValue | string, rhs: VersionValue | string): boolean {
  return compareVersions(lhs, rhs) > 0;
}

export function isVersionEmpty(value: VersionValue | string | null | undefined): boolean {
  const raw = typeof value === "string" ? value : (value?.raw ?? "");
  return raw.trim().length === 0;
}

export function maxVersion(lhs: VersionValue, rhs: VersionValue): VersionValue {
  return compareVersions(lhs, rhs) >= 0 ? lhs : rhs;
}
