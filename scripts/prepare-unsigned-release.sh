#!/usr/bin/env bash
# SPDX-FileCopyrightText: 2026 Arshia Ghaf
# SPDX-License-Identifier: GPL-3.0-only
set -euo pipefail

if [[ $# -ne 1 ]]; then
  echo "Usage: scripts/prepare-unsigned-release.sh <version>"
  exit 1
fi

VERSION="$1"
APP_NAME="Baseline"
ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
DMG_PATH="$ROOT_DIR/dist/${APP_NAME}-${VERSION}-unsigned.dmg"
CHECKSUM_PATH="$ROOT_DIR/dist/${APP_NAME}-${VERSION}-unsigned.dmg.sha256"
NOTES_PATH="$ROOT_DIR/dist/${APP_NAME}-${VERSION}-unsigned-release-notes.md"
CHANGELOG_SECTION_PATH="$(mktemp)"

trap 'rm -f "$CHANGELOG_SECTION_PATH"' EXIT

if ! node -e 'require(process.argv[1]).buildNumberForAppVersion(process.argv[2])' "$ROOT_DIR/scripts/release-build-number.mjs" "$VERSION" >/dev/null 2>&1; then
  echo "Invalid release version"
  exit 1
fi

cd "$ROOT_DIR"

command -v node >/dev/null 2>&1 || {
  echo "node is required."
  exit 1
}

PACKAGE_VERSION="$(node -p "require('./package.json').version")"
PACKAGE_LOCK_VERSION="$(node -p "require('./package-lock.json').version")"

if [[ "$PACKAGE_VERSION" != "$VERSION" ]]; then
  echo "package.json version ($PACKAGE_VERSION) must match release version ($VERSION)."
  exit 1
fi

if [[ "$PACKAGE_LOCK_VERSION" != "$VERSION" ]]; then
  echo "package-lock.json version ($PACKAGE_LOCK_VERSION) must match release version ($VERSION)."
  exit 1
fi

node scripts/release-notes.mjs "$VERSION" > "$CHANGELOG_SECTION_PATH"

BASELINE_RELEASE_BUILD=1 scripts/create-unsigned-dmg.sh "$VERSION"

if [[ ! -f "$DMG_PATH" ]]; then
  echo "Expected DMG was not created at $DMG_PATH"
  exit 1
fi

CHECKSUM="$(shasum -a 256 "$DMG_PATH" | awk '{print $1}')"

echo "${CHECKSUM}  ${APP_NAME}-${VERSION}-unsigned.dmg" > "$CHECKSUM_PATH"

cp "$CHANGELOG_SECTION_PATH" "$NOTES_PATH"

echo "Prepared unsigned release artifact:"
echo "$DMG_PATH"
echo
echo "Prepared checksum:"
echo "$CHECKSUM_PATH"
echo
echo "Prepared release notes:"
echo "$NOTES_PATH"
echo
echo "SHA-256:"
echo "${CHECKSUM}  ${APP_NAME}-${VERSION}-unsigned.dmg"
