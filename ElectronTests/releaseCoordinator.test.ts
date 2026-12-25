// SPDX-FileCopyrightText: 2026 Arshia Ghaf
// SPDX-License-Identifier: GPL-3.0-only

import { describe, expect, it, vi } from "vitest";
import {
  releaseAssetNames,
  publishedReleaseAssetNames,
  stableDownloadAsset,
  verifyReleaseContract,
  waitForReleaseVisibility,
  type PreparedAssets,
  type ReleaseMetadata
} from "../scripts/release-contract.mjs";

const version = "0.13.3";
const names = publishedReleaseAssetNames(version);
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
  it("accepts all six byte-matched published assets, without duplicating the staged files", () => {
    expect(verifyReleaseContract(version, release(), prepared, true).size).toBe(6);
    expect(verifyReleaseContract(version, release({ draft: false }), prepared, false).size).toBe(6);
    expect(names[0]).toBe("Baseline-0.13.3.dmg");
    expect(releaseAssetNames(version)).toHaveLength(5);
    expect(names.at(-1)).toBe(stableDownloadAsset);
  });
  it("allows completing a partial draft without overwriting existing assets", () => {
    const partial = release({ assets: release().assets.slice(0, 2) });
    expect(verifyReleaseContract(version, partial, prepared, true, true).size).toBe(2);
    expect(() => verifyReleaseContract(version, partial, prepared, true)).toThrow(
      "Missing release assets"
    );
  });
  it("requires the alias and rejects independently changed aliases", () => {
    const withoutAlias = release({
      assets: release().assets.filter((asset) => asset.name !== stableDownloadAsset)
    });
    expect(() => verifyReleaseContract(version, withoutAlias, prepared, true)).toThrow(
      "Missing release assets"
    );
    const wrongAlias = { size: 201, digest: "sha256:" + "b".repeat(64) };
    const wrongPrepared = {
      ...prepared,
      assets: new Map(prepared.assets).set(stableDownloadAsset, wrongAlias)
    };
    expect(() => verifyReleaseContract(version, release(), wrongPrepared, true)).toThrow(
      "Stable download must match"
    );
    expect(() =>
      verifyReleaseContract(
        version,
        release({
          assets: release().assets.map((asset) =>
            asset.name === stableDownloadAsset ? { ...asset, ...wrongAlias } : asset
          )
        }),
        prepared,
        true,
        true
      )
    ).toThrow("Size mismatch: Baseline.dmg");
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

describe("draft visibility retry", () => {
  it("waits for a newly created draft or uploaded asset to appear", async () => {
    const partial = release({ assets: release().assets.slice(0, 2) });
    const complete = release();
    const read = vi
      .fn()
      .mockReturnValueOnce(undefined)
      .mockReturnValueOnce(partial)
      .mockReturnValue(complete);
    const wait = vi.fn<(milliseconds: number) => Promise<void>>().mockResolvedValue(undefined);
    const result = await waitForReleaseVisibility(
      read,
      (visible) =>
        verifyReleaseContract(version, visible, prepared, true, true).size === names.length,
      wait
    );
    expect(result).toBe(complete);
    expect(read).toHaveBeenCalledTimes(3);
    expect(wait.mock.calls).toEqual([[1000], [2000]]);
  });
  it("does not retry an inconsistent draft or an API failure", async () => {
    const wait = vi.fn<(milliseconds: number) => Promise<void>>().mockResolvedValue(undefined);
    const mismatch = vi.fn(() => release({ body: "different" }));
    await expect(
      waitForReleaseVisibility(
        mismatch,
        (visible) => {
          verifyReleaseContract(version, visible, prepared, true, true);
          return true;
        },
        wait
      )
    ).rejects.toThrow();
    expect(mismatch).toHaveBeenCalledOnce();
    const failed = vi.fn(() => {
      throw new Error("Permission denied");
    });
    await expect(waitForReleaseVisibility(failed, () => true, wait)).rejects.toThrow(
      "Permission denied"
    );
    expect(failed).toHaveBeenCalledOnce();
    expect(wait).not.toHaveBeenCalled();
  });
  it("stops after bounded retries with a safe resumable error", async () => {
    const read = vi.fn(() => undefined);
    const wait = vi.fn<(milliseconds: number) => Promise<void>>().mockResolvedValue(undefined);
    await expect(waitForReleaseVisibility(read, () => true, wait)).rejects.toThrow(
      "retry draft to resume safely"
    );
    expect(read).toHaveBeenCalledTimes(6);
    expect(wait.mock.calls).toEqual([[1000], [2000], [4000], [8000], [16000]]);
  });
});
