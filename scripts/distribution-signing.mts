// SPDX-FileCopyrightText: 2026 Arshia Ghaf
// SPDX-License-Identifier: GPL-3.0-only

import type { SignOptions } from "@electron/osx-sign";

/** Shared policy for Forge and the exact-CI-artifact signing lane. */
export function distributionSigningOptions(identity: string) {
  if (!/^Developer ID Application: .+ \([A-Z0-9]{10}\)$/.test(identity)) {
    throw new Error("BASELINE_SIGNING_IDENTITY must name a Developer ID Application certificate.");
  }
  return {
    identity,
    identityValidation: true,
    strictVerify: true,
    preAutoEntitlements: false,
    preEmbedProvisioningProfile: false,
    optionsForFile: () => ({
      hardenedRuntime: true,
      // Omitting timestamp uses Apple's timestamp server.
      entitlements: ["com.apple.security.cs.allow-jit"]
    })
  } satisfies Omit<SignOptions, "app">;
}
