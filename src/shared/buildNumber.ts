// SPDX-FileCopyrightText: 2026 Arshia Ghaf
// SPDX-License-Identifier: GPL-3.0-only

const buildNumberPattern = /^[0-9][0-9.]*$/u;
import { buildNumberForAppVersion as releaseBuildNumber } from "../../scripts/release-build-number.mjs";

export function validBuildNumber(value: string | undefined): string | undefined {
  const trimmed = value?.trim();
  return trimmed && buildNumberPattern.test(trimmed) ? trimmed : undefined;
}

export function buildNumberForAppVersion(value: string): string | undefined {
  try {
    return releaseBuildNumber(value.trim());
  } catch {
    return undefined;
  }
}
