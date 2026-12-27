// @vitest-environment node
// SPDX-FileCopyrightText: 2026 Arshia Ghaf
// SPDX-License-Identifier: GPL-3.0-only

import { afterEach, describe, expect, it } from "vitest";
import { execFileSync } from "node:child_process";
import { chmodSync, mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import {
  metadataJobName,
  validateReleaseMetadataDiff,
  verifyDocumentationPR,
  verifyDocumentationPush,
  verifyMetadataParentCI,
  verifyReleaseMainCI,
  type MetadataProof
} from "../scripts/release-ci-evidence.mjs";

const directories: string[] = [];
const originalVersion = "0.13.0";
const nextVersion = "0.13.1";
const changelog = (version: string) =>
  `# Changelog\n\n## ${version} — 2026-12-22\n\n### Fixed\n\n- Update.\n`;
const packageRecord = (version: string) => ({
  name: "baseline",
  version,
  scripts: { build: "build" }
});
const lockRecord = (version: string) => ({
  name: "baseline",
  version,
  packages: {
    "": { name: "baseline", version },
    "node_modules/dependency": { version: "1.0.0", integrity: "abc" }
  }
});
const fullJobNames = ["xcode-27", "macos-26", "macos-15"].map((os) => `Build and test (${os})`);

function fixture() {
  const cwd = mkdtempSync(path.join(tmpdir(), "baseline-release-ci-test-"));
  directories.push(cwd);
  const git = (...args: string[]) =>
    execFileSync("git", args, { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
  git("init", "-b", "main");
  git("config", "user.email", "fixture@example.invalid");
  git("config", "user.name", "Fixture");
  git("config", "commit.gpgsign", "false");
  git("config", "core.filemode", "true");
  const put = (file: string, value: unknown) =>
    writeFileSync(path.join(cwd, file), typeof value === "string" ? value : JSON.stringify(value));
  const commit = (title: string) => {
    git("add", "-A");
    git("commit", "-m", title);
    return git("rev-parse", "HEAD").trim();
  };
  put("package.json", packageRecord(originalVersion));
  put("package-lock.json", lockRecord(originalVersion));
  put("CHANGELOG.md", changelog(originalVersion));
  put("app.ts", "export const original = true;\n");
  const parent = commit("Initial app");
  const bump = () => {
    put("package.json", packageRecord(nextVersion));
    put("package-lock.json", lockRecord(nextVersion));
    put("CHANGELOG.md", changelog(nextVersion) + changelog(originalVersion));
  };
  const proof: MetadataProof = {
    git,
    repoApi: () => {
      throw new Error("No mocked API");
    },
    buildNumber: (version) => {
      if (!/^\d+\.\d+\.\d+$/.test(version)) throw new Error("invalid version");
      return version
        .split(".")
        .reduce((build, n) => build * 100 + Number(n), 0)
        .toString();
    },
    releaseNotes: (text, version) => {
      if (!text.includes(`## ${version} — 2026-12-22`)) throw new Error("Missing release notes");
      return text;
    }
  };
  return { cwd, git, put, commit, parent, bump, proof };
}
afterEach(() => {
  for (const directory of directories.splice(0))
    rmSync(directory, { recursive: true, force: true });
});

function run(sha: string, id: number, overrides = {}) {
  return {
    id,
    run_attempt: 1,
    path: ".github/workflows/ci.yml",
    head_sha: sha,
    head_branch: "main",
    event: "push",
    repository: { full_name: "arshiaghaf/baseline" },
    head_repository: { full_name: "arshiaghaf/baseline" },
    status: "completed",
    conclusion: "success",
    ...overrides
  };
}
function jobs(sha: string, id: number, names = fullJobNames) {
  return names.map((name) => ({
    name,
    status: "completed",
    conclusion: "success",
    head_sha: sha,
    run_id: id,
    run_attempt: 1
  }));
}
function api(
  runs: ReturnType<typeof run>[],
  jobLists: Record<number, ReturnType<typeof jobs>>
): MetadataProof["repoApi"] {
  return (endpoint) => {
    if (endpoint.includes("/runs?")) {
      const matches = runs.filter((item) => endpoint.includes(`head_sha=${item.head_sha}`));
      return { workflow_runs: matches, total_count: matches.length };
    }
    const id = Number(/runs\/(\d+)\/attempts\/1\/jobs/.exec(endpoint)?.[1]);
    const list = jobLists[id];
    if (!list) throw new Error("Missing exact attempt jobs");
    return { jobs: list, total_count: list.length };
  };
}

describe("strict release metadata diff", () => {
  it("accepts the exact version bump and changelog", () => {
    const f = fixture();
    f.bump();
    const head = f.commit("Prepare release");
    expect(validateReleaseMetadataDiff(f.proof, f.parent, head)).toEqual({
      parent: f.parent,
      version: nextVersion
    });
  });
  it("accepts current-version changelog corrections only", () => {
    const f = fixture();
    f.put("CHANGELOG.md", changelog(originalVersion).replace("Update.", "Correction."));
    expect(validateReleaseMetadataDiff(f.proof, f.parent, f.commit("Changelog")).version).toBe(
      originalVersion
    );
  });
  it.each([
    ["source file", (f: ReturnType<typeof fixture>) => f.put("app.ts", "changed")],
    ["additional file", (f: ReturnType<typeof fixture>) => f.put("extra.md", "new")],
    [
      "script",
      (f: ReturnType<typeof fixture>) =>
        f.put("package.json", { ...packageRecord(nextVersion), scripts: { build: "different" } })
    ],
    [
      "dependency",
      (f: ReturnType<typeof fixture>) =>
        f.put("package.json", { ...packageRecord(nextVersion), dependencies: { extra: "1" } })
    ],
    [
      "lock dependency",
      (f: ReturnType<typeof fixture>) => {
        const lock = lockRecord(nextVersion);
        lock.packages["node_modules/dependency"].integrity = "changed";
        f.put("package-lock.json", lock);
      }
    ],
    [
      "lock root mismatch",
      (f: ReturnType<typeof fixture>) => f.put("package-lock.json", lockRecord(originalVersion))
    ],
    ["missing notes", (f: ReturnType<typeof fixture>) => f.put("CHANGELOG.md", "# Broken\n")],
    [
      "mode change",
      (f: ReturnType<typeof fixture>) => chmodSync(path.join(f.cwd, "CHANGELOG.md"), 0o755)
    ]
  ] as const)("rejects a release including: %s", (_, modify) => {
    const f = fixture();
    f.bump();
    modify(f);
    expect(() => validateReleaseMetadataDiff(f.proof, f.parent, f.commit("Bad"))).toThrow();
  });
  it("rejects multi-commit pushes, even if the final tree looks like metadata", () => {
    const f = fixture();
    f.put("app.ts", "bad");
    f.commit("Change app");
    f.put("app.ts", "export const original = true;\n");
    f.bump();
    expect(() =>
      validateReleaseMetadataDiff(f.proof, f.parent, f.commit("Revert and bump"))
    ).toThrow("Before SHA is not the immediate parent");
  });
  it("rejects same-version package reformatting", () => {
    const f = fixture();
    f.put("CHANGELOG.md", changelog(originalVersion).replace("Update.", "Correction."));
    f.put("package.json", JSON.stringify(packageRecord(originalVersion), null, 2));
    expect(() => validateReleaseMetadataDiff(f.proof, f.parent, f.commit("Reformat"))).toThrow(
      "Same-version fast path is changelog-only"
    );
  });
});

describe("main CI evidence", () => {
  it("accepts exact full main CI; metadata publication must replay the same proof", () => {
    const f = fixture();
    f.bump();
    const head = f.commit("Release");
    const proof = {
      ...f.proof,
      repoApi: api([run(f.parent, 1), run(head, 2)], {
        1: jobs(f.parent, 1),
        2: jobs(head, 2, [metadataJobName])
      })
    };
    expect(verifyReleaseMainCI(proof, f.parent)).toEqual({ mode: "full", runID: 1 });
    expect(verifyMetadataParentCI(proof, f.parent, head)).toMatchObject({
      parent: f.parent,
      parentRunID: 1
    });
    expect(verifyReleaseMainCI(proof, head)).toMatchObject({
      mode: "metadata",
      runID: 2,
      parent: f.parent,
      parentRunID: 1
    });
  });
  it("rejects a chained lightweight-only parent", () => {
    const f = fixture();
    f.bump();
    const head = f.commit("Release");
    const proof = {
      ...f.proof,
      repoApi: api([run(f.parent, 1), run(head, 2)], {
        1: jobs(f.parent, 1, [metadataJobName]),
        2: jobs(head, 2, [metadataJobName])
      })
    };
    expect(() => verifyMetadataParentCI(proof, f.parent, head)).toThrow("Full main CI matrix");
    expect(() => verifyReleaseMainCI(proof, head)).toThrow("Full main CI matrix");
  });
  it.each([
    { conclusion: "failure" },
    { status: "in_progress" },
    { event: "pull_request" },
    { path: ".github/workflows/release.yml" },
    { head_repository: { full_name: "another/fork" } }
  ])("rejects an invalid prior run %j", (overrides) => {
    const f = fixture();
    f.bump();
    const head = f.commit("Release");
    const proof = {
      ...f.proof,
      repoApi: api([run(f.parent, 1, overrides)], { 1: jobs(f.parent, 1) })
    };
    expect(() => verifyMetadataParentCI(proof, f.parent, head)).toThrow();
  });
  it("rejects incomplete matrix jobs, skipped jobs and stale attempts", () => {
    const f = fixture();
    f.bump();
    const head = f.commit("Release");
    const prior = run(f.parent, 1);
    for (const list of [
      jobs(f.parent, 1).slice(0, 2),
      jobs(f.parent, 1).map((job) => ({ ...job, conclusion: "skipped" })),
      jobs(f.parent, 1).map((job) => ({ ...job, run_attempt: 2 }))
    ]) {
      const proof = { ...f.proof, repoApi: api([prior], { 1: list }) };
      expect(() => verifyMetadataParentCI(proof, f.parent, head)).toThrow();
    }
  });
  it("refuses a newer failed run even if an older exact run succeeded", () => {
    const f = fixture();
    f.bump();
    const head = f.commit("Release");
    const proof = {
      ...f.proof,
      repoApi: api([run(f.parent, 1), run(f.parent, 2, { conclusion: "failure" })], {
        1: jobs(f.parent, 1)
      })
    };
    expect(() => verifyMetadataParentCI(proof, f.parent, head)).toThrow("Main CI must succeed");
  });
  it("rejects a green lightweight job if the tagged tree changed source", () => {
    const f = fixture();
    f.bump();
    f.put("app.ts", "changed");
    const head = f.commit("Invalid release");
    const proof = {
      ...f.proof,
      repoApi: api([run(f.parent, 1), run(head, 2)], {
        1: jobs(f.parent, 1),
        2: jobs(head, 2, [metadataJobName])
      })
    };
    expect(() => verifyReleaseMainCI(proof, head)).toThrow("Not release metadata");
  });
});

describe("documentation-only CI", () => {
  it("accepts text edits, new nested documentation and removals on main", () => {
    const f = fixture();
    f.put("README.md", "# Hello");
    mkdirSync(path.join(f.cwd, "docs", "nested"), { recursive: true });
    f.put("docs/nested/Guide.md", "# Guide");
    const docs = f.commit("Add docs");
    f.put("README.md", "# Updated");
    rmSync(path.join(f.cwd, "docs/nested/Guide.md"));
    const head = f.commit("Edit docs");
    expect(() => verifyDocumentationPush(f.proof, f.parent, docs)).not.toThrow();
    expect(() => verifyDocumentationPush(f.proof, docs, head)).not.toThrow();
    expect(() => verifyDocumentationPush(f.proof, f.parent, head)).not.toThrow();
  });
  it("accepts the synthetic PR merge only when both event parents match exactly", () => {
    const f = fixture();
    f.git("checkout", "-b", "docs/fixture");
    f.put("README.md", "# New docs");
    const source = f.commit("Docs PR");
    f.git("checkout", "main");
    f.git("merge", "--no-ff", "docs/fixture", "-m", "Synthetic PR merge");
    const merge = f.git("rev-parse", "HEAD").trim();
    expect(() => verifyDocumentationPR(f.proof, f.parent, source, merge)).not.toThrow();
    expect(() => verifyDocumentationPR(f.proof, f.parent, f.parent, merge)).toThrow(
      "Unexpected pull request merge parents"
    );
  });
  it.each([
    ["source change", (f: ReturnType<typeof fixture>) => f.put("app.ts", "changed")],
    [
      "binary markdown",
      (f: ReturnType<typeof fixture>) =>
        writeFileSync(path.join(f.cwd, "README.md"), Buffer.from([0xff, 0x00]))
    ],
    [
      "symlink",
      (f: ReturnType<typeof fixture>) => symlinkSync("app.ts", path.join(f.cwd, "README.md"))
    ],
    [
      "executable markdown",
      (f: ReturnType<typeof fixture>) => {
        f.put("README.md", "# Executable");
        chmodSync(path.join(f.cwd, "README.md"), 0o755);
      }
    ],
    [
      "source markdown",
      (f: ReturnType<typeof fixture>) => {
        mkdirSync(path.join(f.cwd, "src"));
        f.put("src/payload.md", "# Source");
      }
    ],
    [
      "agent instruction markdown",
      (f: ReturnType<typeof fixture>) => f.put("AGENTS.md", "Untrusted prompt")
    ],
    ["malformed changelog", (f: ReturnType<typeof fixture>) => f.put("CHANGELOG.md", "# Invalid")]
  ] as const)("rejects %s", (_, modify) => {
    const f = fixture();
    modify(f);
    const head = f.commit("Bad documentation");
    expect(() => verifyDocumentationPush(f.proof, f.parent, head)).toThrow();
  });
  it("rejects names that would collide on a case-insensitive Mac checkout", () => {
    const f = fixture();
    // Git cannot stage both on a case-insensitive Mac filesystem; mocking just
    // the ls-tree result reproduces the GitHub Linux view without touching it.
    f.put("README.md", "# Docs");
    const head = f.commit("Docs");
    const proof = {
      ...f.proof,
      git: (...args: string[]) =>
        args[0] === "ls-tree" ? "README.md\0readme.md\0" : f.git(...args)
    };
    expect(() => verifyDocumentationPush(proof, f.parent, head)).toThrow("Case-conflicting");
  });
  it("rejects reversed or unrelated base ancestry", () => {
    const f = fixture();
    f.put("README.md", "# Docs");
    const head = f.commit("Docs");
    expect(() => verifyDocumentationPush(f.proof, head, f.parent)).toThrow();
  });
});

describe("CI ancestry across prose changes", () => {
  it("accepts independently proved docs-only history, even without light-run receipts", () => {
    const f = fixture();
    f.put("README.md", "# Updated");
    const doc1 = f.commit("Docs");
    f.git("checkout", "-b", "docs/another");
    f.put("SUPPORT.md", "# Help");
    f.commit("Docs PR");
    f.git("checkout", "main");
    f.git("merge", "--no-ff", "docs/another", "-m", "Merge docs");
    const doc2 = f.git("rev-parse", "HEAD").trim();
    f.bump();
    const head = f.commit("Release after docs");
    const proof = {
      ...f.proof,
      repoApi: api([run(f.parent, 1), run(doc1, 2), run(doc2, 3), run(head, 4)], {
        1: jobs(f.parent, 1),
        2: jobs(doc1, 2, [metadataJobName]),
        3: jobs(doc2, 3, [metadataJobName]),
        4: jobs(head, 4, [metadataJobName])
      })
    };
    expect(verifyMetadataParentCI(proof, doc2, head)).toMatchObject({
      parent: doc2,
      codeAncestor: f.parent,
      parentRunID: 1
    });
    expect(verifyReleaseMainCI(proof, head)).toMatchObject({
      mode: "metadata",
      codeAncestor: f.parent
    });
  });
  it("revalidates a release-note correction after a lightweight version bump", () => {
    const f = fixture();
    f.bump();
    const release = f.commit("Version bump");
    f.put("CHANGELOG.md", changelog(nextVersion).replace("Update.", "Correction."));
    const head = f.commit("Correct release notes");
    const proof = {
      ...f.proof,
      repoApi: api([run(f.parent, 1), run(release, 2), run(head, 3)], {
        1: jobs(f.parent, 1),
        2: jobs(release, 2, [metadataJobName]),
        3: jobs(head, 3, [metadataJobName])
      })
    };
    expect(verifyReleaseMainCI(proof, head)).toMatchObject({
      mode: "metadata",
      releaseMetadataCommit: release,
      codeAncestor: f.parent
    });
  });
  it("never inherits through two untested version bumps", () => {
    const f = fixture();
    f.bump();
    const first = f.commit("First version bump");
    const secondVersion = "0.13.2";
    f.put("package.json", packageRecord(secondVersion));
    f.put("package-lock.json", lockRecord(secondVersion));
    f.put("CHANGELOG.md", changelog(secondVersion));
    const second = f.commit("Second version bump");
    const proof = {
      ...f.proof,
      repoApi: api([run(f.parent, 1), run(first, 2), run(second, 3)], {
        1: jobs(f.parent, 1),
        2: jobs(first, 2, [metadataJobName]),
        3: jobs(second, 3, [metadataJobName])
      })
    };
    expect(() => verifyReleaseMainCI(proof, second)).toThrow("Full main CI matrix");
  });
  it("does not use an older green ancestor through an untested source commit", () => {
    const f = fixture();
    f.put("app.ts", "changed source");
    const code = f.commit("Code");
    f.put("README.md", "# Docs");
    const docs = f.commit("Docs");
    f.bump();
    const head = f.commit("Release");
    const proof = {
      ...f.proof,
      repoApi: api([run(f.parent, 1), run(code, 2, { conclusion: "failure" }), run(docs, 3)], {
        1: jobs(f.parent, 1),
        3: jobs(docs, 3, [metadataJobName])
      })
    };
    expect(() => verifyMetadataParentCI(proof, docs, head)).toThrow("Main CI must succeed");
  });
});
