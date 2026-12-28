// @vitest-environment node
// SPDX-FileCopyrightText: 2026 Arshia Ghaf
// SPDX-License-Identifier: GPL-3.0-only

import { execFileSync, spawnSync } from "node:child_process";
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync, copyFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import historicalTitles from "../scripts/historical-release-titles.json";

function prepareNotes(changelog: string, version = "0.8.0"): string {
  const root = mkdtempSync(path.join(tmpdir(), "baseline-release-notes-"));
  try {
    mkdirSync(path.join(root, "scripts"));
    copyFileSync(
      path.resolve("scripts/prepare-unsigned-release.sh"),
      path.join(root, "scripts/prepare-unsigned-release.sh")
    );
    for (const script of ["release-notes.mjs", "release-build-number.mjs"]) {
      copyFileSync(path.resolve("scripts", script), path.join(root, "scripts", script));
    }
    // Exercise the real release entry point without packaging an application.
    writeFileSync(
      path.join(root, "scripts/create-unsigned-dmg.sh"),
      '#!/usr/bin/env bash\nset -eu\nmkdir -p dist\nprintf fixture > "dist/Baseline-$1-unsigned.dmg"\n',
      { mode: 0o755 }
    );
    for (const file of ["package.json", "package-lock.json"]) {
      writeFileSync(path.join(root, file), JSON.stringify({ version }));
    }
    writeFileSync(path.join(root, "CHANGELOG.md"), changelog);
    execFileSync("bash", ["scripts/prepare-unsigned-release.sh", version], {
      cwd: root,
      stdio: "pipe"
    });
    return readFileSync(
      path.join(root, `dist/Baseline-${version}-unsigned-release-notes.md`),
      "utf8"
    );
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}

interface ReleaseFixture {
  tagName: string;
  isDraft: boolean;
  isPrerelease: boolean;
  name: string;
  body: string;
  assets: { name: string; size?: number; state?: string; digest?: string }[];
}

const requiredAssets = ["Baseline-0.8.0-unsigned.dmg", "Baseline-0.8.0-unsigned.dmg.sha256"];

function uploaded(name: string) {
  return { name, size: 1024, state: "uploaded", digest: "sha256:" + "a".repeat(64) };
}

function checkRelease(overrides: Partial<ReleaseFixture> = {}, tag = "v0.8.0") {
  const root = mkdtempSync(path.join(tmpdir(), "baseline-release-assets-"));
  try {
    const bin = path.join(root, "bin");
    mkdirSync(bin);
    writeFileSync(path.join(bin, "gh"), '#!/usr/bin/env bash\ncat "$RELEASE_FIXTURE"\n', {
      mode: 0o755
    });
    const releasePath = path.join(root, "release.json");
    writeFileSync(
      releasePath,
      JSON.stringify({
        tagName: "v0.8.0",
        isDraft: false,
        isPrerelease: false,
        name: "Baseline 0.8.0",
        body: "### Fixed\n\n- Release entry.\n",
        assets: requiredAssets.map(uploaded),
        ...overrides
      })
    );
    return spawnSync("bash", [path.resolve("scripts/check-release-assets.sh"), tag], {
      cwd: root,
      encoding: "utf8",
      env: { ...process.env, PATH: `${bin}:${process.env.PATH}`, RELEASE_FIXTURE: releasePath }
    });
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}

describe("release asset and note contract", () => {
  function release(version: string) {
    const [major, minor, patch] = version.split(".").map(Number) as [number, number, number];
    const dmg =
      version === "0.11.0" || version === "0.12.0" || version === "0.10.0"
        ? `Baseline-${version}-unsigned.dmg`
        : `Baseline-${version}.dmg`;
    return {
      tagName: `v${version}`,
      name: Object.hasOwn(historicalTitles, `v${version}`) ? `Baseline ${version}` : version,
      assets: [
        dmg,
        `${dmg}.sha256`,
        "appcast.xml",
        `Baseline-${version}-arm64.zip`,
        `Baseline-${version}-arm64.md`,
        ...(major > 0 || minor > 13 || (minor === 13 && patch >= 2) ? ["Baseline.dmg"] : [])
      ].map(uploaded)
    };
  }

  it.each([{ isDraft: true }, { isPrerelease: true }, { isDraft: undefined }])(
    "rejects a non-public or unverified release: %j",
    (visibility) => {
      const fixture = release("0.12.0");
      const result = checkRelease({ ...fixture, ...visibility }, fixture.tagName);
      expect(result.status).toBe(1);
      expect(result.stdout).toContain("Expected a published stable release");
    }
  );

  it("allows the last manual-only release without updater files", () => {
    const fixture = release("0.10.0");
    fixture.assets = fixture.assets.slice(0, 2);
    expect(checkRelease(fixture, fixture.tagName).status).toBe(0);
  });

  it.each(["0.11.0", "0.12.1", "0.13.1", "0.13.2", "0.13.3", "0.14.0", "1.0.0"])(
    "requires complete updater assets for %s",
    (version) => {
      const fixture = release(version);
      expect(checkRelease(fixture, fixture.tagName).status).toBe(0);
      for (const missing of fixture.assets.slice(2)) {
        const assets = fixture.assets.filter((asset) => asset !== missing);
        assets.push(uploaded(missing.name + ".extra"));
        const result = checkRelease({ ...fixture, assets }, fixture.tagName);
        expect(result.status).toBe(1);
        expect(result.stdout).toContain(`missing asset: ${missing.name}`);
      }
    }
  );

  it("rejects a stable download that does not match the original DMG", () => {
    const fixture = release("0.13.2");
    const assets = fixture.assets.map((asset) =>
      asset.name === "Baseline.dmg" ? { ...asset, digest: "sha256:" + "b".repeat(64) } : asset
    );
    const result = checkRelease({ ...fixture, assets }, fixture.tagName);
    expect(result.status).toBe(1);
    expect(result.stdout).toContain("Stable download must match");
  });

  it.each([{ state: "starter" }, { size: 0 }])("rejects incomplete uploads: %j", (partial) => {
    const fixture = release("0.12.0");
    const assets = fixture.assets.map((asset) =>
      asset.name === "appcast.xml" ? { ...asset, ...partial } : asset
    );
    const result = checkRelease({ ...fixture, assets }, fixture.tagName);
    expect(result.status).toBe(1);
    expect(result.stdout).toContain("incomplete asset: appcast.xml");
  });

  it.each(["Highlights", "Added", "Fixed"])("accepts generated %s-only notes", (heading) => {
    const notes = prepareNotes(`## 0.8.0 — 2026-10-18\n\n### ${heading}\n\n- Release entry.\n`);
    expect(checkRelease({ body: notes }).status).toBe(0);
  });

  it.each(["", "### Internal\n- Entry.", "### Highlights extra\n- Entry."])(
    "rejects notes without a supported exact heading: %j",
    (body) => {
      const result = checkRelease({ body });
      expect(result.status).toBe(1);
      expect(result.stdout).toContain("Release notes must contain");
    }
  );

  it.each(["early", "late"])("finds required assets in a large list (%s)", (position) => {
    const padding = Array.from({ length: 12000 }, (_, index) => ({
      name: `unrelated-artifact-${index}.zip`
    }));
    const required = requiredAssets.map(uploaded);
    const assets = position === "early" ? [...required, ...padding] : [...padding, ...required];
    expect(checkRelease({ assets }).status).toBe(0);
  });

  it.each(["early", "late"])("accepts a supported heading in large notes (%s)", (position) => {
    const padding = "- Release detail.\n".repeat(20000);
    const body = position === "early" ? `### Fixed\n${padding}` : `${padding}### Fixed\n`;
    expect(checkRelease({ body }).status).toBe(0);
  });

  it.each([
    "# Baseline",
    "## What's Changed",
    "## Download",
    "## SHA-256",
    "## Install",
    "## Build Note"
  ])("rejects forbidden section %s", (heading) => {
    const result = checkRelease({ body: `### Fixed\n- Entry.\n${heading}\n` });
    expect(result.status).toBe(1);
    expect(result.stdout).toContain(`unexpected section: ${heading}`);
  });

  it.each(["early", "late"])("rejects a forbidden section in large notes (%s)", (position) => {
    const padding = "- Release detail.\n".repeat(20000);
    // Keep the supported heading last to independently exercise forbidden-section admission.
    const body =
      position === "early"
        ? `## Download\n${padding}### Fixed\n`
        : `${padding}## Download\n### Fixed\n`;
    const result = checkRelease({ body });
    expect(result.status).toBe(1);
    expect(result.stdout).toContain("unexpected section: ## Download");
  });

  it.each(requiredAssets)("rejects missing exact required asset %s", (missing) => {
    const assets = requiredAssets
      .filter((name) => name !== missing)
      .concat(`${missing}.extra`)
      .map(uploaded);
    const result = checkRelease({ assets });
    expect(result.status).toBe(1);
    expect(result.stdout).toContain(`missing asset: ${missing}`);
  });

  it("accepts the mapped title, with the same stable asset and notes checks", () => {
    expect(checkRelease({ name: "2026.1018.1" }).status).toBe(0);
    expect(checkRelease({ name: "2026.1018.2" }).status).toBe(1);
    expect(checkRelease({ name: "2026.1016.1" }).status).toBe(1);
    expect(checkRelease({ name: "2026.1018.1", isDraft: true }).status).toBe(1);
    expect(checkRelease({ name: "2026.1018.1", assets: [] }).status).toBe(1);
    expect(checkRelease({ name: "2026.1018.1", body: "not a changelog" }).status).toBe(1);
  });

  it.each([
    [{ tagName: "v0.8.1" }, "Release tag is"],
    [{ name: "Baseline Preview" }, "Release title is"]
  ] as const)("rejects inconsistent release metadata %j", (overrides, message) => {
    const result = checkRelease(overrides);
    expect(result.status).toBe(1);
    expect(result.stdout).toContain(message);
  });

  it("accepts calendar versions with all normal modern assets", () => {
    expect(checkRelease(release("2026.1228.2"), "v2026.1228.2").status).toBe(0);
    expect(
      checkRelease({ ...release("2026.1228.2"), name: "Baseline 2026.1228.2" }, "v2026.1228.2")
        .status
    ).toBe(1);
    expect(checkRelease(release("2026.229.1"), "v2026.229.1").status).toBe(1);
  });

  it("rejects an invalid requested tag", () => {
    const result = checkRelease({}, "v0.8.0-preview");
    expect(result.status).toBe(1);
    expect(result.stdout).toContain("Tag must look like");
  });
});

describe("release note extraction", () => {
  it("requires the prepared calendar date in the finalized changelog", () => {
    const notes = "### Fixed\n\n- Corrected update display.\n";
    expect(prepareNotes(`## 2026.1228.2 — 2026-12-28\n\n${notes}`, "2026.1228.2")).toBe(notes);
    expect(() => prepareNotes(`## 2026.1228.2 — 2026-12-29\n\n${notes}`, "2026.1228.2")).toThrow(
      "Calendar release date must match changelog"
    );
  });

  it("preserves Highlights and detailed sections in order, including links", () => {
    const notes = `### Highlights

- **Find updates sooner.** Results appear during refresh. ([#1](https://github.com/example/app/pull/1))

### Added

- New refresh control.

### Fixed

- Recover failed checks.
`;
    expect(prepareNotes(`# Changelog\n\n## 0.8.0 — 2026-10-18\n\n${notes}`)).toBe(notes);
  });

  it("keeps older Added-only entries without adding a compatibility notice", () => {
    const notes = "### Added\n\n- Existing release entry.\n";
    expect(prepareNotes(`## 0.8.0 — 2026-10-18\n\n${notes}`)).toBe(notes);
  });

  it("excludes neighboring releases and unsupported subsections", () => {
    expect(
      prepareNotes(`## 0.9.0 — Unreleased

### Highlights

- Future entry.

## 0.8.0 — 2026-10-18

### Highlights

- Current highlight.

### Internal

- Private preparation detail.

### Fixed

- Current fix.

## 0.7.1 — 2026-10-16

### Fixed

- Previous fix.
`)
    ).toBe("### Highlights\n\n- Current highlight.\n\n### Fixed\n\n- Current fix.\n");
  });

  it("still rejects an Unreleased section instead of preparing artifacts", () => {
    expect(() => prepareNotes("## 0.8.0 — Unreleased\n\n### Highlights\n\n- Pending.\n")).toThrow();
  });
});

it("rejects duplicate finalized headings or a changelog with no material bullet", () => {
  expect(() => prepareNotes("## 0.8.0 — 2026-10-18\n\n### Added\n\n")).toThrow();
  expect(() =>
    prepareNotes(
      "## 0.8.0 — 2026-10-18\n\n### Fixed\n- One\n\n## 0.8.0 — 2026-10-19\n\n### Fixed\n- Two"
    )
  ).toThrow();
});
