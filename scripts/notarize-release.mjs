// SPDX-FileCopyrightText: 2026 Arshia Ghaf
// SPDX-License-Identifier: GPL-3.0-only

import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { lstatSync } from "node:fs";
import path from "node:path";
import process from "node:process";
import console from "node:console";
import { sign } from "@electron/osx-sign";
import { distributionSigningOptions } from "./distribution-signing.mts";
import { buildNumberForAppVersion } from "./release-build-number.mjs";

const [version, source, destination] = process.argv.slice(2);
assert.equal(
  process.argv.length,
  5,
  "Usage: node scripts/notarize-release.mjs VERSION SOURCE_APP EMPTY_DESTINATION"
);
buildNumberForAppVersion(version);
assert.equal(process.platform, "darwin");
assert.ok(lstatSync(source).isDirectory());
assert.ok(lstatSync(destination).isDirectory());
const plist = JSON.parse(
  execFileSync(
    "/usr/bin/plutil",
    ["-convert", "json", "-o", "-", path.join(source, "Contents", "Info.plist")],
    { encoding: "utf8" }
  )
);
assert.equal(plist.CFBundleIdentifier, "com.arshiaghaf.baseline", "Unexpected app identity");
assert.equal(plist.CFBundleShortVersionString, version, "Unexpected source app version");
const identity = process.env.BASELINE_SIGNING_IDENTITY;
const profile = process.env.BASELINE_NOTARY_PROFILE;
assert.ok(
  identity && profile,
  "Set BASELINE_SIGNING_IDENTITY and BASELINE_NOTARY_PROFILE (Keychain profile name only)"
);
const options = distributionSigningOptions(identity);
const team = /\(([A-Z0-9]{10})\)$/.exec(identity)[1];
const app = path.resolve(destination, "Baseline.app");
const zip = path.resolve(destination, "notarization.zip");
const dmg = path.resolve(destination, `Baseline-${version}.dmg`);
for (const file of [app, zip, dmg])
  assert.equal(
    lstatSync(file, { throwIfNoEntry: false }),
    undefined,
    "Never overwrite distribution preparation"
  );

const call = (command, args) => execFileSync(command, args, { stdio: "inherit" });
const xcrun = (...args) => call("/usr/bin/xcrun", args);
const codesign = (...args) => call("/usr/bin/codesign", args);
function notarize(file) {
  const result = JSON.parse(
    execFileSync(
      "/usr/bin/xcrun",
      [
        "notarytool",
        "submit",
        file,
        "--keychain-profile",
        profile,
        "--wait",
        "--output-format",
        "json"
      ],
      { encoding: "utf8" }
    )
  );
  assert.match(result.id, /^[\da-f-]{36}$/i);
  console.log(`Apple notarization: ${path.basename(file)} ${result.id} ${result.status}`);
  if (result.status !== "Accepted") {
    console.error(
      `Inspect rejection with xcrun notarytool log ${result.id} --keychain-profile <profile>`
    );
    throw new Error("Apple did not accept notarization");
  }
}

const identities = execFileSync("/usr/bin/security", ["find-identity", "-v", "-p", "codesigning"], {
  encoding: "utf8"
});
assert.ok(
  identities.split("\n").some((line) => line.trimEnd().endsWith(`"${identity}"`)),
  "Developer ID identity is unavailable"
);
codesign("--verify", "--deep", "--strict", source);
call("/usr/bin/ditto", [source, app]);
await sign({ app, platform: "darwin", ...options });
codesign("--verify", "--deep", "--strict", app);
codesign(
  "--verify",
  "--strict",
  "-R",
  `=anchor apple generic and certificate leaf[subject.OU] = "${team}" and certificate leaf[field.1.2.840.113635.100.6.1.13] exists`,
  app
);
call("/usr/bin/ditto", ["-c", "-k", "--sequesterRsrc", "--keepParent", app, zip]);
notarize(zip);
xcrun("stapler", "staple", app);
xcrun("stapler", "validate", app);
call("/usr/sbin/spctl", ["--assess", "--type", "execute", "--verbose=2", app]);

// The Sparkle ZIP will be produced from the app mounted out of this DMG.
call(process.execPath, ["scripts/package-dmg.mjs", app, dmg, `Baseline ${version}`]);
codesign("--force", "--sign", identity, "--timestamp", dmg);
notarize(dmg);
xcrun("stapler", "staple", dmg);
xcrun("stapler", "validate", dmg);
codesign("--verify", "--strict", dmg);
call("/usr/sbin/spctl", [
  "--assess",
  "--type",
  "open",
  "--context",
  "context:primary-signature",
  "--verbose=2",
  dmg
]);
call("/usr/bin/hdiutil", ["verify", dmg]);
console.log("Developer ID signed and Apple notarized distribution prepared locally.");
