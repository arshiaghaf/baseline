// SPDX-FileCopyrightText: 2026 Arshia Ghaf
// SPDX-License-Identifier: GPL-3.0-only

import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { lstatSync, readFileSync } from "node:fs";
import path from "node:path";
import process from "node:process";
import { pathToFileURL } from "node:url";
import { buildNumberForAppVersion } from "./release-build-number.mjs";

export function verifyReleaseBundle(version, app) {
  assert.ok(lstatSync(app).isDirectory(), "Expected a real Baseline.app directory.");
  const contents = path.join(app, "Contents");
  assert.equal(lstatSync(path.join(contents, "Resources/admin-askpass"), { throwIfNoEntry: false }), undefined, "Unexpected administrator helper.");
  const publisher = JSON.parse(readFileSync("native/self-updater/publisher.json", "utf8"));
  const feed = "https://github.com/arshiaghaf/baseline/releases/latest/download/appcast.xml";
  const info = JSON.parse(
    execFileSync(
      "/usr/bin/plutil",
      ["-convert", "json", "-o", "-", path.join(contents, "Info.plist")],
      { encoding: "utf8" }
    )
  );
  for (const [field, expected] of Object.entries({
    CFBundleIdentifier: "com.arshiaghaf.baseline",
    CFBundleShortVersionString: version,
    CFBundleVersion: buildNumberForAppVersion(version),
    LSMinimumSystemVersion: "15.0",
    BaselineSignedUpdatesEnabled: true,
    SUPublicEDKey: publisher.publicKey,
    SUFeedURL: feed,
    SURequireSignedFeed: true,
    SUVerifyUpdateBeforeExtraction: true,
    SUShowReleaseNotes: false
  }))
    assert.equal(info[field], expected, `Unexpected ${field} in release app.`);

  assert.deepEqual(
    JSON.parse(readFileSync(path.join(contents, "Resources/self-update.json"), "utf8")),
    { enabled: true, publicKey: publisher.publicKey, feedURL: feed }
  );
  for (const file of [
    "MacOS/Baseline",
    "Frameworks/Electron Framework.framework/Electron Framework",
    "Helpers/Baseline Updater.app/Contents/MacOS/Baseline Updater"
  ]) {
    assert.equal(
      execFileSync("/usr/bin/lipo", ["-archs", path.join(contents, file)], {
        encoding: "utf8"
      }).trim(),
      "arm64"
    );
  }
  for (const file of ["cli/bin/baseline", "cli/cli.cjs", info.CFBundleIconFile]) {
    const stat = lstatSync(path.join(contents, "Resources", file));
    assert.ok(stat.isFile() && stat.size > 0, `Missing release resource: ${file}`);
  }

  execFileSync("/usr/bin/codesign", ["--verify", "--deep", "--strict", app]);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  assert.equal(process.argv.length, 4, "Usage: node scripts/verify-release-bundle.mjs VERSION APP");
  verifyReleaseBundle(process.argv[2], process.argv[3]);
}
