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

if [[ ! "$TAG" =~ ^v(0|[1-9][0-9]*)[.](0|[1-9][0-9]?)[.](0|[1-9][0-9]?)$ ]]; then
  echo "Tag must look like v0.1.0 with minor and patch below 100"
  exit 1
fi

command -v gh >/dev/null 2>&1 || {
  echo "gh is required."
  exit 1
}

VERSION="${TAG#v}"
RELEASE_JSON="$(gh release view "$TAG" --repo "$REPOSITORY" --json assets,body,name,tagName)"

release_tag="$(printf "%s" "$RELEASE_JSON" | node -p "JSON.parse(require('fs').readFileSync(0, 'utf8')).tagName")"
release_name="$(printf "%s" "$RELEASE_JSON" | node -p "JSON.parse(require('fs').readFileSync(0, 'utf8')).name")"
body="$(printf "%s" "$RELEASE_JSON" | node -p "JSON.parse(require('fs').readFileSync(0, 'utf8')).body")"

if [[ "$release_tag" != "$TAG" ]]; then
  echo "Release tag is $release_tag, expected $TAG"
  exit 1
fi

if [[ "$release_name" != "Baseline ${VERSION}" ]]; then
  echo "Release title is '$release_name', expected 'Baseline ${VERSION}'"
  exit 1
fi

# Keep names as structured data: a partially uploaded asset is not a download.
printf "%s" "$RELEASE_JSON" | node -e '
const version = process.argv[1];
const [major, minor] = version.split(".").map(Number);
const { assets } = JSON.parse(require("node:fs").readFileSync(0, "utf8"));
const dmg = `Baseline-${version}-unsigned.dmg`;
const required = [dmg, `${dmg}.sha256`];
// Native self-updates first shipped in 0.11.0.
if (major > 0 || minor >= 11) {
  required.push("appcast.xml", `Baseline-${version}-arm64.zip`, `Baseline-${version}-arm64.md`);
}
for (const name of required) {
  const asset = assets.find((item) => item.name === name);
  if (!asset || asset.state !== "uploaded" || !Number.isSafeInteger(asset.size) || asset.size <= 0) {
    console.log(`Release v${version} has ${asset ? "incomplete" : "missing"} asset: ${name}`);
    process.exitCode = 1;
  }
}
' "$VERSION"

# Avoid early-exit pipeline consumers under pipefail: SIGPIPE from printf can
# turn a found match into a failure, including a forbidden-section false negative.
if ! grep -E '^### (Highlights|Added|Fixed)$' <<< "$body" >/dev/null; then
  echo "Release notes must contain a Highlights, Added, or Fixed section."
  exit 1
fi

for forbidden in "# Baseline" "## What's Changed" "## Download" "## SHA-256" "## Install" "## Build Note"; do
  if grep -F -- "$forbidden" <<< "$body" >/dev/null; then
    echo "Release notes contain unexpected section: $forbidden"
    exit 1
  fi
done

echo "Release $TAG has expected Baseline assets and notes."
