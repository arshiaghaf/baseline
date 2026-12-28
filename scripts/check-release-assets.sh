#!/usr/bin/env bash
# SPDX-FileCopyrightText: 2026 Arshia Ghaf
# SPDX-License-Identifier: GPL-3.0-only
set -euo pipefail

if [[ $# -gt 1 ]]; then
  echo "Usage: scripts/check-release-assets.sh [tag]"
  exit 1
fi

TAG="${1:-$(git describe --tags --abbrev=0)}"
REPOSITORY="arshiaghaf/baseline"

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
if [[ "$TAG" != v* ]] || ! node -e 'require(process.argv[1]).buildNumberForAppVersion(process.argv[2])' "$ROOT/release-build-number.mjs" "${TAG#v}" >/dev/null 2>&1; then
  echo "Tag must look like v0.1.0 or a valid calendar release"
  exit 1
fi

command -v gh >/dev/null 2>&1 || {
  echo "gh is required."
  exit 1
}

VERSION="${TAG#v}"
TITLE_MAP="$ROOT/historical-release-titles.json"
# A draft is visible to the publisher but not available to installed clients.
# Read the complete response once: early-exit consumers can cause SIGPIPE under pipefail.
gh release view "$TAG" --repo "$REPOSITORY" --json assets,body,name,tagName,isDraft,isPrerelease |
  node -e '
const version = process.argv[1];
const historicalTitles = require(process.argv[2]);
const { assets, tagName, name, body, isDraft, isPrerelease } =
  JSON.parse(require("node:fs").readFileSync(0, "utf8"));

function fail(message) {
  console.log(message);
  process.exitCode = 1;
}
if (tagName !== `v${version}`) fail(`Release tag is ${tagName}, expected v${version}`);
const historicalTitle = historicalTitles[`v${version}`];
if (typeof historicalTitle === "string" ? name !== historicalTitle && name !== `Baseline ${version}` : name !== version) {
  fail(`Release title is ${name}, expected ${version} or its registered historical title`);
}
if (isDraft !== false || isPrerelease !== false) fail("Expected a published stable release.");

const [major, minor, patch] = version.split(".").map(Number);
const legacy = major === 0 && (minor < 12 || (minor === 12 && patch === 0));
const dmg = `Baseline-${version}${legacy ? "-unsigned" : ""}.dmg`;
const required = [dmg, `${dmg}.sha256`];
// Native self-updates first shipped in 0.11.0.
if (major > 0 || minor >= 11) {
  required.push("appcast.xml", `Baseline-${version}-arm64.zip`, `Baseline-${version}-arm64.md`);
}
// The permanent direct download was added to v0.13.2.
const hasStableDownload = major > 0 || minor > 13 || (minor === 13 && patch >= 2);
if (hasStableDownload) required.push("Baseline.dmg");
for (const name of required) {
  const asset = assets.find((item) => item.name === name);
  if (!asset || asset.state !== "uploaded" || !Number.isSafeInteger(asset.size) || asset.size <= 0) {
    fail(`Release v${version} has ${asset ? "incomplete" : "missing"} asset: ${name}`);
  }
}

if (hasStableDownload) {
  const original = assets.find((item) => item.name === dmg);
  const alias = assets.find((item) => item.name === "Baseline.dmg");
  if (original && alias && (
    !/^sha256:[0-9a-f]{64}$/.test(original.digest) ||
    original.digest !== alias.digest ||
    original.size !== alias.size
  )) fail("Stable download must match the versioned DMG digest and size.");
}

if (typeof body !== "string" || !/^### (Highlights|Added|Fixed)$/m.test(body)) {
  fail("Release notes must contain a Highlights, Added, or Fixed section.");
} else {
  for (const heading of ["# Baseline", "## What\x27s Changed", "## Download", "## SHA-256", "## Install", "## Build Note"]) {
    if (body.includes(heading)) fail(`Release notes contain unexpected section: ${heading}`);
  }
}
' "$VERSION" "$TITLE_MAP"

echo "Release $TAG has the expected published asset metadata and notes."
