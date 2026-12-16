// SPDX-FileCopyrightText: 2026 Arshia Ghaf
// SPDX-License-Identifier: GPL-3.0-only

import { lstatSync, renameSync } from "node:fs";
import path from "node:path";
import process from "node:process";

const [version, stage, destination] = process.argv.slice(2);
if (!version || !stage || !destination || process.argv.length !== 5) {
  throw new Error("Usage: node scripts/finalize-signed-update.mjs <version> <stage> <destination>");
}

for (const asset of [
  "appcast.xml",
  `Baseline-${version}-arm64.zip`,
  `Baseline-${version}-arm64.md`
]) {
  const file = lstatSync(path.join(stage, asset), { throwIfNoEntry: false });
  if (!file?.isFile() || file.size === 0) {
    throw new Error(`Missing or empty signed update asset: ${asset}`);
  }
}

if (lstatSync(destination, { throwIfNoEntry: false })) {
  throw new Error(`Refusing to overwrite existing signed update preparation: ${destination}`);
}
// The staging directory lives beside the final directory: publish it as one rename.
renameSync(stage, destination);
