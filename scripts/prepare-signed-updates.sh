#!/usr/bin/env bash
# SPDX-FileCopyrightText: 2026 Arshia Ghaf
# SPDX-License-Identifier: GPL-3.0-only
set -euo pipefail

# Explicit local signing preparation only. Never exports a key or publishes a release.
if ! [[ $# -eq 1 || ( $# -eq 3 && "$2" == --ci-run && "$3" =~ ^[1-9][0-9]*$ ) ]]; then
  echo "Usage: scripts/prepare-signed-updates.sh <stable-version> [--ci-run <release-run-id>]" >&2
  exit 1
fi
version="$1"
root="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$root"
node -e 'require("./scripts/release-build-number.mjs").buildNumberForAppVersion(process.argv[1])' "$version"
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
if [[ $# -eq 3 ]]; then
  : "${BASELINE_SIGNING_IDENTITY:?Set your Developer ID signing identity}"
  : "${BASELINE_NOTARY_PROFILE:?Set your notarytool Keychain profile name}"
  # Check credentials in this process's execution context before fetching the
  # large CI artifact, signing the app, or asking for the Sparkle key.
  node scripts/check-release-credentials.mjs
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
  node scripts/verify-release-bundle.mjs "$version" "$mount/Baseline.app"
  mkdir "$work/distribution"
  node scripts/notarize-release.mjs "$version" "$mount/Baseline.app" "$work/distribution"
  /usr/bin/hdiutil detach "$mount"
  mounted=false
  dmg="$work/distribution/Baseline-${version}.dmg"
  mkdir -p "$mount"
  /usr/bin/hdiutil attach -readonly -nobrowse -verify -mountpoint "$mount" "$dmg"
  mounted=true
  [[ "$(readlink "$mount/Applications")" == /Applications ]]
  [[ -s "$mount/.DS_Store" && -s "$mount/.background/background.tiff" && -s "$mount/.VolumeIcon.icns" ]]
  app="$mount/Baseline.app"
  /usr/bin/xcrun stapler validate "$app"
  /usr/sbin/spctl --assess --type execute --verbose=2 "$app"
else
  BASELINE_ENABLE_SIGNED_UPDATES=1 scripts/prepare-unsigned-release.sh "$version"
  app="out/Baseline-darwin-arm64/Baseline.app"
  notes="dist/Baseline-${version}-unsigned-release-notes.md"
fi

stage="$(mktemp -d "dist/.signed-updates-${version}.XXXXXX")"
if [[ $# -eq 3 ]]; then
  node scripts/archive-update.mjs "$version" "$app" "$stage/Baseline-${version}-arm64.zip" "$work/extracted" --notarized
else
  node scripts/archive-update.mjs "$version" "$app" "$stage/Baseline-${version}-arm64.zip" "$work/extracted"
fi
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
if [[ $# -eq 3 ]]; then
  # Keep the notarized DMG and its checksum with the Sparkle assets.
  # Both public paths carry precisely the same stapled app.
  cp "$dmg" "$stage/Baseline-${version}.dmg"
  checksum="$(shasum -a 256 "$stage/Baseline-${version}.dmg" | awk '{print $1}')"
  printf '%s  %s\n' "$checksum" "Baseline-${version}.dmg" > "$stage/Baseline-${version}.dmg.sha256"
  node - "$work/provenance.json" "$stage" "$checksum" <<'NODE'
const fs = require("node:fs");
const [source, stage, dmgSha256] = process.argv.slice(2);
const provenance = JSON.parse(fs.readFileSync(source, "utf8"));
fs.writeFileSync(stage + "/provenance.json", JSON.stringify({ ...provenance, dmgSha256 }) + "\n", { flag: "wx" });
NODE
fi
node scripts/finalize-signed-update.mjs "$version" "$stage" "$destination"
echo "Signed update artifacts prepared for review at $destination. Nothing was published."
