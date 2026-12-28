// SPDX-FileCopyrightText: 2026 Arshia Ghaf
// SPDX-License-Identifier: GPL-3.0-only

import {
  compareVersions,
  isSameCorePrereleasePromotion,
  isVersionEmpty,
  isVersionGreater,
  version,
  type VersionValue
} from "./version";

export function sparkleMarketingVersion(
  displayVersion: VersionValue,
  buildVersion?: VersionValue
): VersionValue {
  const match = /^(.+?)\s+\((\d+(?:\.\d+)*)\)$/u.exec(displayVersion.raw.trim());
  if (
    !match ||
    !buildVersion ||
    !/^\d+(?:\.\d+)*$/u.test(buildVersion.raw.trim()) ||
    compareVersions(match[2]!, buildVersion) !== 0
  ) {
    return displayVersion;
  }
  // Only remove a display annotation corroborated by the machine version.
  return version(match[1]);
}

export type SparkleVersionEvidence = {
  parsedVersion: VersionValue;
  buildVersion: VersionValue;
  hasMarketingVersion: boolean;
};

export function isSparkleVersionNewer(
  item: SparkleVersionEvidence,
  localVersion: VersionValue,
  localBuildVersion?: VersionValue
): boolean {
  if (!item.hasMarketingVersion && localBuildVersion && !isVersionEmpty(localBuildVersion)) {
    return (
      !isVersionEmpty(item.buildVersion) && isVersionGreater(item.buildVersion, localBuildVersion)
    );
  }
  const marketingVersionComparison = compareVersions(item.parsedVersion, localVersion);
  if (marketingVersionComparison > 0) {
    if (
      isSameCorePrereleasePromotion(item.parsedVersion, localVersion) &&
      localBuildVersion &&
      !isVersionEmpty(localBuildVersion)
    ) {
      return (
        !isVersionEmpty(item.buildVersion) && isVersionGreater(item.buildVersion, localBuildVersion)
      );
    }
    return true;
  }
  if (
    marketingVersionComparison < 0 ||
    !localBuildVersion ||
    isVersionEmpty(localBuildVersion) ||
    isVersionEmpty(item.buildVersion)
  ) {
    return false;
  }
  return isVersionGreater(item.buildVersion, localBuildVersion);
}
