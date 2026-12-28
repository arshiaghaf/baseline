// @vitest-environment node
// SPDX-FileCopyrightText: 2026 Arshia Ghaf
// SPDX-License-Identifier: GPL-3.0-only

import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, it, vi } from "vitest";
import {
  releaseAssetNames,
  publishedReleaseAssetNames,
  stableDownloadAsset,
  verifyReleaseContract,
  verifyTapCask,
  verifyPublicReleaseDownloads,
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
    name: version,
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
    expect(
      verifyReleaseContract(
        version,
        release({ draft: false, name: `Baseline ${version}` }),
        prepared,
        false
      ).size
    ).toBe(6);
    expect(names[0]).toBe("Baseline-0.13.3.dmg");
    expect(releaseAssetNames(version)).toHaveLength(5);
    expect(names.at(-1)).toBe(stableDownloadAsset);
  });
  it("accepts only the mapped title of the same published historical version", () => {
    expect(
      verifyReleaseContract(
        version,
        release({ draft: false, name: `Baseline ${version}` }),
        prepared,
        false
      ).size
    ).toBe(6);
    expect(() =>
      verifyReleaseContract(version, release({ name: `Baseline ${version}` }), prepared, true)
    ).toThrow("Unexpected release title");
    const historical = release({ draft: false, name: "2026.1228.1" });
    expect(verifyReleaseContract(version, historical, prepared, false).size).toBe(6);
    expect(() =>
      verifyReleaseContract(version, { ...historical, draft: true }, prepared, true)
    ).toThrow("Unexpected release title");
    for (const name of ["2026.1223.1", "2026.1228.2", "Baseline 2026.1228.1", "Baseline Preview"]) {
      expect(() =>
        verifyReleaseContract(version, { ...historical, name }, prepared, false)
      ).toThrow("Unexpected release title");
    }
    expect(() =>
      verifyReleaseContract(version, { ...historical, body: "wrong" }, prepared, false)
    ).toThrow();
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

describe("public download verification", () => {
  it("rechecks every byte on expiry, without renewing the window on partial checks", async () => {
    const directory = mkdtempSync(path.join(tmpdir(), "public-release-receipt-"));
    const receipt = path.join(directory, "receipt.json");
    const fingerprint = { tag: `v${version}`, head: "release", releaseId: 54, assets: [] };
    const verify = vi.fn<(name: string) => Promise<void>>().mockResolvedValue(undefined);
    const run = async () => {
      verify.mockClear();
      await verifyPublicReleaseDownloads(version, fingerprint, receipt, verify);
      return verify.mock.calls.map(([name]) => name);
    };
    vi.useFakeTimers();
    try {
      vi.setSystemTime(new Date("2026-12-20T01:00:00Z"));
      // The old format is untrustworthy even with matching IDs and a fresh timestamp.
      writeFileSync(receipt, JSON.stringify({ fingerprint, checkedAt: new Date().toISOString() }));
      expect(await run()).toEqual(names);
      const initialReceipt = readFileSync(receipt, "utf8");
      vi.setSystemTime(new Date("2026-12-21T00:59:59Z"));
      expect(await run()).toEqual([names[1], names[3], "appcast.xml"]);
      expect(readFileSync(receipt, "utf8")).toBe(initialReceipt);
      vi.setSystemTime(new Date("2026-12-21T01:00:00Z"));
      verify.mockRejectedValueOnce(new Error("public artifact unavailable"));
      await expect(run()).rejects.toThrow("public artifact unavailable");
      expect(readFileSync(receipt, "utf8")).toBe(initialReceipt);
      expect(await run()).toEqual(names);
      // Replacing a release invalidates the evidence even within the new window.
      fingerprint.releaseId++;
      expect(await run()).toEqual(names);
    } finally {
      vi.useRealTimers();
      rmSync(directory, { recursive: true, force: true });
    }
  });
});

describe("Homebrew release verification", () => {
  const digest = "a".repeat(64);
  const url =
    "https://github.com/arshiaghaf/baseline/releases/download/v#{version}/Baseline-#{version}.dmg";
  const cask = (releaseVersion = version, downloadURL = url, checksum = digest) =>
    `cask "baseline" do
  version "${releaseVersion}"
  sha256 "${checksum}"
  url "${downloadURL}"
  livecheck do
    url :url
  end
end
`;
  const verify = (content: string) => verifyTapCask(content, version, "sha256:" + digest);

  it("accepts only the exact current version and verified digest", () => {
    expect(verify(cask())).toBe(true);
    expect(verify(cask("0.13.2"))).toBe(false);
    expect(verify(cask(version, url, "b".repeat(64)))).toBe(false);
    expect(verify(cask("0.12.0", url.replace(".dmg", "-unsigned.dmg")))).toBe(false);
    expect(() => verify(cask("0.13.4"))).toThrow("roll the tap back");
  });

  it.each([
    url.replace("v#{version}", "v0.13.2"),
    url.replace("arshiaghaf/baseline", "example/other"),
    url.replace(".dmg", "-unsigned.dmg"),
    url + "?source=other"
  ])("rejects the wrong installer URL (%s), even with a matching comment", (wrongURL) => {
    expect(() => verify(cask(version, wrongURL) + `# url "${url}"\n`)).toThrow(
      "Unexpected cask download URL"
    );
  });

  it("rejects ambiguous or absent top-level release stanzas", () => {
    expect(() => verify(cask().replace("  livecheck", `  url "${url}"\n  livecheck`))).toThrow(
      "Unexpected cask url contract"
    );
    expect(() => verify(cask().replace(`  url "${url}"\n`, ""))).toThrow(
      "Unexpected cask url contract"
    );
  });
});
