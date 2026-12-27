// SPDX-FileCopyrightText: 2026 Arshia Ghaf
// SPDX-License-Identifier: GPL-3.0-only

import assert from "node:assert/strict";
import process from "node:process";
import {
  assertAvailableReleaseIdentity,
  checkNotaryProfile
} from "./official-signing-identity.mts";

const { BASELINE_SIGNING_IDENTITY: identity, BASELINE_NOTARY_PROFILE: profile } = process.env;
assert.ok(identity && profile, "Set the release signing identity and notarytool profile.");
assertAvailableReleaseIdentity(identity);
checkNotaryProfile(profile);
