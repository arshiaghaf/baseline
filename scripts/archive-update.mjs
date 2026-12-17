// SPDX-FileCopyrightText: 2026 Arshia Ghaf
// SPDX-License-Identifier: GPL-3.0-only

import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { createReadStream, lstatSync, readFileSync, readdirSync, readlinkSync } from "node:fs";
import path from "node:path";
import process from "node:process";
import { buildNumberForAppVersion } from "./release-build-number.mjs";

const [version, app, archive, extracted] = process.argv.slice(2);
assert.ok(lstatSync(app).isDirectory(), "Expected a real Baseline.app directory.");
const contents = path.join(app, "Contents");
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
  SUVerifyUpdateBeforeExtraction: true
}))
  assert.equal(info[field], expected, `Unexpected ${field} in release app.`);

assert.deepEqual(
  JSON.parse(readFileSync(path.join(contents, "Resources/self-update.json"), "utf8")),
  { enabled: true, publicKey: publisher.publicKey, feedURL: feed }
);
for (const file of [
  "MacOS/Baseline",
  "Resources/admin-askpass",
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

function verify(bundle) {
  execFileSync("/usr/bin/codesign", ["--verify", "--deep", "--strict", bundle]);
}

// Compare without following framework symlinks. Check permissions separately:
// archive extraction can silently strip executable bits without changing bytes.
async function fingerprint(file) {
  const stat = lstatSync(file);
  if (stat.isSymbolicLink()) return ["link", readlinkSync(file)];
  if (stat.isDirectory()) return ["directory"];
  assert.ok(stat.isFile(), `Unexpected bundle entry: ${file}`);
  const hash = createHash("sha256");
  for await (const chunk of createReadStream(file)) hash.update(chunk);
  return ["file", stat.mode & 0o111, hash.digest("hex")];
}

verify(app);
execFileSync("/usr/bin/ditto", ["-c", "-k", "--sequesterRsrc", "--keepParent", app, archive]);
execFileSync("/usr/bin/ditto", ["-x", "-k", archive, extracted]);
assert.deepEqual(readdirSync(extracted), ["Baseline.app"]);
const restored = path.join(extracted, "Baseline.app");
verify(restored);
const entries = (root) =>
  readdirSync(root, { recursive: true, withFileTypes: true })
    .map((entry) => path.relative(root, path.join(entry.parentPath, entry.name)))
    .sort();
const originals = entries(app);
assert.deepEqual(entries(restored), originals);
for (const file of originals) {
  const [before, after] = await Promise.all(
    [app, restored].map((root) => fingerprint(path.join(root, file)))
  );
  assert.deepEqual(after, before, `ZIP round trip changed ${file}`);
}
