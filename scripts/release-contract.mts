// SPDX-FileCopyrightText: 2026 Arshia Ghaf
// SPDX-License-Identifier: GPL-3.0-only

import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { lstatSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { setTimeout as delay } from "node:timers/promises";

export type PreparedAssets = {
  notes: string;
  assets: Map<string, { size: number; digest: string }>;
};

export type ReleaseMetadata = {
  tag_name: string;
  name: string;
  draft: boolean;
  prerelease: boolean;
  body: string;
  assets: { name: string; state: string; size: number; digest: string }[];
};

export const stableDownloadAsset = "Baseline.dmg";

/** Canonical staged, signed release assets (no duplicate binaries). */
export function releaseAssetNames(version: string) {
  return [
    `Baseline-${version}.dmg`,
    `Baseline-${version}.dmg.sha256`,
    `Baseline-${version}-arm64.zip`,
    `Baseline-${version}-arm64.md`,
    "appcast.xml"
  ] as const;
}

/** The public download alias is a copy of the verified versioned DMG. */
export function publishedReleaseAssetNames(version: string) {
  return [...releaseAssetNames(version), stableDownloadAsset] as const;
}

/** Compare GitHub's uploaded bytes metadata to the independently verified local set. */
export function verifyReleaseContract(
  version: string,
  release: ReleaseMetadata | undefined,
  prepared: PreparedAssets,
  draft: boolean,
  allowMissing = false
) {
  assert.ok(release, "Release not found");
  assert.equal(release.tag_name, `v${version}`);
  assert.equal(release.name, `Baseline ${version}`);
  assert.equal(release.draft, draft);
  assert.equal(release.prerelease, false);
  assert.equal(release.body.trimEnd() + "\n", prepared.notes);
  const expectedNames = new Set<string>(publishedReleaseAssetNames(version));
  const seen = new Set<string>();
  const dmg = prepared.assets.get(releaseAssetNames(version)[0]);
  assert.ok(dmg, "Missing verified DMG");
  assert.deepEqual(
    prepared.assets.get(stableDownloadAsset),
    dmg,
    "Stable download must match the verified versioned DMG"
  );
  for (const asset of release.assets) {
    const expected = prepared.assets.get(asset.name);
    assert.ok(
      expectedNames.has(asset.name) && expected && !seen.has(asset.name),
      `Unexpected or duplicate asset: ${asset.name}`
    );
    seen.add(asset.name);
    assert.equal(asset.state, "uploaded", `Incomplete upload: ${asset.name}`);
    assert.equal(asset.size, expected.size, `Size mismatch: ${asset.name}`);
    assert.equal(asset.digest, expected.digest, `Digest mismatch: ${asset.name}`);
  }
  if (!allowMissing) assert.equal(seen.size, expectedNames.size, "Missing release assets");
  return seen;
}

/** Wait only for delayed visibility. API and contract errors still fail immediately. */
export async function waitForReleaseVisibility<T>(
  read: () => T | undefined,
  ready: (release: T) => boolean,
  wait: (milliseconds: number) => Promise<unknown> = delay
): Promise<T> {
  // GitHub can acknowledge a draft or asset upload before its list endpoint
  // reflects that change. Do not issue another create or overwrite request.
  for (let attempt = 0; attempt < 6; attempt++) {
    const release = read();
    if (release && ready(release)) return release;
    if (attempt < 5) await wait(1_000 * 2 ** attempt);
  }
  throw new Error("Release is not yet visible after the upload; retry draft to resume safely");
}

/** Only a complete public byte check may start a fresh 24-hour reuse window. */
export async function verifyPublicReleaseDownloads(
  version: string,
  fingerprint: { tag: string; head: string; releaseId: number; assets: unknown[] },
  receiptPath: string,
  verify: (name: string) => Promise<void>
): Promise<void> {
  let reuseBinaries = false;
  if (lstatSync(receiptPath, { throwIfNoEntry: false })?.isFile()) {
    try {
      const receipt = JSON.parse(readFileSync(receiptPath, "utf8"));
      // Historic checkedAt receipts could have been renewed by a partial check.
      const age = Date.now() - Date.parse(receipt.fullyVerifiedAt);
      reuseBinaries =
        age >= 0 &&
        age < 24 * 60 * 60 * 1000 &&
        JSON.stringify(receipt.fingerprint) === JSON.stringify(fingerprint);
    } catch {
      // A missing or corrupt receipt is not evidence of verified bytes.
    }
  }
  const [dmg, , zip] = releaseAssetNames(version);
  for (const name of publishedReleaseAssetNames(version)) {
    if (reuseBinaries && (name === dmg || name === zip || name === stableDownloadAsset)) continue;
    await verify(name);
  }
  if (reuseBinaries) return;
  const temporary = receiptPath + "." + randomUUID();
  writeFileSync(
    temporary,
    JSON.stringify({ fingerprint, fullyVerifiedAt: new Date().toISOString() }) + "\n",
    { flag: "wx", mode: 0o600 }
  );
  renameSync(temporary, receiptPath);
}
