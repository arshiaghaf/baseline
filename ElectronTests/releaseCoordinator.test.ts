// SPDX-FileCopyrightText: 2026 Arshia Ghaf
// SPDX-License-Identifier: GPL-3.0-only

import { describe, expect, it } from "vitest";
import {
  releaseAssetNames,
  verifyReleaseContract,
  type PreparedAssets,
  type ReleaseMetadata
} from "../scripts/release-contract.mjs";

const version = "0.13.0";
const names = releaseAssetNames(version);
const notes = "### Fixed\n\n- Correct release preparation.\n";
const prepared: PreparedAssets = {
  notes,
  assets: new Map(names.map((name) => [name, { size: 200, digest: "sha256:" + "a".repeat(64) }]))
};
function release(overrides: Partial<ReleaseMetadata> = {}): ReleaseMetadata {
  return {
    tag_name: `v${version}`,
    name: `Baseline ${version}`,
    body: notes.trimEnd(),
    draft: true,
    prerelease: false,
    assets: names.map((name) => ({ name, state: "uploaded", ...prepared.assets.get(name)! })),
    ...overrides
  };
}

describe("release publication contract", () => {
  it("accepts only all five byte-matched assets for publication", () => {
    expect(verifyReleaseContract(version, release(), prepared, true).size).toBe(5);
    expect(verifyReleaseContract(version, release({ draft: false }), prepared, false).size).toBe(5);
    expect(names[0]).toBe("Baseline-0.13.0.dmg");
  });
  it("allows completing a partial draft without overwriting existing assets", () => {
    const partial = release({ assets: release().assets.slice(0, 2) });
    expect(verifyReleaseContract(version, partial, prepared, true, true).size).toBe(2);
    expect(() => verifyReleaseContract(version, partial, prepared, true)).toThrow(
      "Missing release assets"
    );
  });
  it.each([
    { prerelease: true },
    { draft: false },
    { body: "wrong notes" },
    { name: "wrong" },
    { tag_name: "v0.13.1" },
    { assets: [...release().assets, release().assets[0]!] },
    { assets: release().assets.map((asset) => ({ ...asset, digest: "sha256:" + "b".repeat(64) })) },
    { assets: release().assets.map((asset) => ({ ...asset, state: "starter" })) },
    { assets: release().assets.map((asset) => ({ ...asset, size: 1 })) }
  ])("rejects conflicting draft %j even when retrying", (overrides) => {
    expect(() =>
      verifyReleaseContract(version, release(overrides), prepared, true, true)
    ).toThrow();
  });
});
