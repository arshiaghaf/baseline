#!/usr/bin/env bash
# SPDX-FileCopyrightText: 2026 Arshia Ghaf
# SPDX-License-Identifier: GPL-3.0-only
set -euo pipefail

# Explicit local signing preparation only. Never exports a key or publishes a release.
if ! [[ $# -eq 1 || ( $# -eq 3 && "$2" == --ci-run && "$3" =~ ^[1-9][0-9]*$ ) ]] ||
   ! [[ "$1" =~ ^(0|[1-9][0-9]*)[.](0|[1-9][0-9]?)[.](0|[1-9][0-9]?)$ ]]; then
  echo "Usage: scripts/prepare-signed-updates.sh <stable-version> [--ci-run <release-run-id>]" >&2
  exit 1
fi
version="$1"
root="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$root"
test "$(node -p 'require("./package.json").version')" = "$version"
if [[ -n "${BASELINE_SELF_UPDATE_PUBLIC_KEY+x}" || -n "${BASELINE_BUILD_NUMBER+x}" ]]; then
  echo "Production signing refuses public-key or build-number overrides." >&2
  exit 1
fi
destination="dist/signed-updates-${version}"
if [[ -e "$destination" || -L "$destination" ]]; then
  echo "Refusing to overwrite existing signed update preparation: $destination" >&2
  exit 1
fi
npm run prepare:sparkle
sparkle_version="$(node -p 'require("./native/self-updater/upstream.json").version')"
sparkle_bin="node_modules/.cache/baseline-sparkle/${sparkle_version}/upstream/bin"
account="$(node -p 'require("./native/self-updater/publisher.json").keychainAccount')"
# Public-key-only lookup ensures this Mac's key matches the key embedded in builds.
public_key="$("$sparkle_bin/generate_keys" --account "$account" -p)"
expected_key="$(node -p 'require("./native/self-updater/publisher.json").publicKey')"
if [[ "$public_key" != "$expected_key" ]]; then
  echo "This Mac's Keychain signing key does not match the approved publisher." >&2
  exit 1
fi
mkdir -p dist
work="$(mktemp -d "dist/.update-source-${version}.XXXXXX")"
mount="$PWD/$work/mount"
mounted=false
stage=""
cleanup() {
  if [[ -n "$stage" && -d "$stage" ]]; then
    printf 'Incomplete signed update staging was retained at %s.\n' "$stage" >&2
  fi
  if [[ "$mounted" == true ]]; then
    /usr/bin/hdiutil detach "$mount" || { echo "Detach $mount before removing $work." >&2; return 1; }
  fi
  if [[ -d "$mount" ]]; then rmdir "$mount" || return 1; fi
  rm -rf "$work"
}
trap cleanup EXIT

if [[ $# -eq 3 ]]; then
  # Only the successful release workflow for this exact checkout may replace a
  # second build. Never fall back to signing a stale local app on any failure.
  node scripts/fetch-release-artifact.mjs "$version" "$3" "$work"
  dmg="$work/Baseline-${version}-unsigned.dmg"
  notes="$work/Baseline-${version}-unsigned-release-notes.md"
  mkdir "$mount"
  /usr/bin/hdiutil attach -readonly -nobrowse -verify -mountpoint "$mount" "$dmg"
  mounted=true
  [[ "$(readlink "$mount/Applications")" == /Applications ]]
  [[ -s "$mount/.DS_Store" && -s "$mount/.background/background.tiff" && -s "$mount/.VolumeIcon.icns" ]]
  app="$mount/Baseline.app"
else
  BASELINE_ENABLE_SIGNED_UPDATES=1 scripts/prepare-unsigned-release.sh "$version"
  app="out/Baseline-darwin-arm64/Baseline.app"
  notes="dist/Baseline-${version}-unsigned-release-notes.md"
fi

stage="$(mktemp -d "dist/.signed-updates-${version}.XXXXXX")"
node scripts/archive-update.mjs "$version" "$app" "$stage/Baseline-${version}-arm64.zip" "$work/extracted"
if [[ "$mounted" == true ]]; then
  /usr/bin/hdiutil detach "$mount"
  mounted=false
fi
cp "$notes" "$stage/Baseline-${version}-arm64.md"
prefix="https://github.com/arshiaghaf/baseline/releases/download/v${version}/"
"$sparkle_bin/generate_appcast" \
  --account "$account" \
  --disable-signing-warning \
  --maximum-deltas 0 \
  --download-url-prefix "$prefix" \
  --release-notes-url-prefix "$prefix" \
  "$stage"
cmp "$notes" "$stage/Baseline-${version}-arm64.md"
node scripts/finalize-signed-update.mjs "$version" "$stage" "$destination"
echo "Signed update artifacts prepared for review at $destination. Nothing was published."
