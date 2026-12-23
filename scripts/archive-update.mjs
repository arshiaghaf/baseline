// SPDX-FileCopyrightText: 2026 Arshia Ghaf
// SPDX-License-Identifier: GPL-3.0-only

import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { createReadStream, lstatSync, readdirSync, readlinkSync } from "node:fs";
import path from "node:path";
import process from "node:process";
import { verifyReleaseBundle } from "./verify-release-bundle.mjs";
import { verifyOfficialSignedApp } from "./official-signing-identity.mts";

const [version, app, archive, extracted, distribution] = process.argv.slice(2);
assert.ok(
  distribution === undefined || distribution === "--notarized",
  "Unexpected archive option"
);
assert.ok(
  process.argv.length === 6 || process.argv.length === 7,
  "Expected version, app, archive and extraction path"
);

function verify(bundle) {
  verifyReleaseBundle(version, bundle);
  if (distribution === "--notarized") {
    verifyOfficialSignedApp(bundle);
    execFileSync("/usr/bin/xcrun", ["stapler", "validate", bundle], { stdio: "inherit" });
    execFileSync("/usr/sbin/spctl", ["--assess", "--type", "execute", bundle], {
      stdio: "inherit"
    });
  }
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
