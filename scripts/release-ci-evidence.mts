// SPDX-FileCopyrightText: 2026 Arshia Ghaf
// SPDX-License-Identifier: GPL-3.0-only

import assert from "node:assert/strict";
import { isDeepStrictEqual } from "node:util";

const repository = "arshiaghaf/baseline";
const workflow = ".github/workflows/ci.yml";
export const metadataJobName = "Validate CI scope";
const matrixJobs = ["xcode-27", "macos-26", "macos-15"].map((os) => `Build and test (${os})`);
const metadataFiles = new Set(["CHANGELOG.md", "package.json", "package-lock.json"]);
const shaPattern = /^[0-9a-f]{40}$/;

type Git = (...args: string[]) => string;
type RepoAPI = (endpoint: string) => unknown;
type ReleaseNotes = (changelog: string, version: string) => string;
type BuildNumber = (version: string) => string;

export type MetadataProof = {
  git: Git;
  repoApi: RepoAPI;
  releaseNotes: ReleaseNotes;
  buildNumber: BuildNumber;
};

type Run = {
  id: number;
  run_attempt: number;
  path: string;
  head_sha: string;
  head_branch: string;
  event: string;
  repository?: { full_name?: string };
  head_repository?: { full_name?: string };
  status: string;
  conclusion: string;
};

type Job = {
  name: string;
  status: string;
  conclusion: string;
  head_sha: string;
  run_id: number;
  run_attempt: number;
};

function validSHA(value: string) {
  return shaPattern.test(value);
}

/** Return the only parent of a non-root, non-merge commit. */
function soleParent(git: Git, head: string) {
  assert.ok(validSHA(head), "Invalid commit SHA");
  const parent = git("show", "-s", "--format=%P", head).trim();
  assert.ok(validSHA(parent), "Release metadata must be a single-parent commit");
  return parent;
}

function jsonAt(git: Git, sha: string, file: string) {
  const content = git("show", `${sha}:${file}`);
  assertText(content);
  const record: unknown = JSON.parse(content);
  assert.ok(record && typeof record === "object" && !Array.isArray(record));
  return record as Record<string, unknown>;
}

function versionAt(pkg: Record<string, unknown>) {
  assert.equal(typeof pkg.version, "string");
  return pkg.version as string;
}

/** Read exact raw tree changes, including modes and unquoted path bytes. */
function changesBetween(git: Git, parent: string, head: string) {
  assert.ok(validSHA(parent) && validSHA(head), "Invalid diff commit SHA");
  const raw = git(
    "diff",
    "--raw",
    "-z",
    "--no-renames",
    "--ignore-submodules=none",
    "--no-ext-diff",
    parent,
    head,
    "--"
  );
  const parts = raw.split("\0");
  assert.equal(parts.pop(), "", "Malformed git diff");
  assert.equal(parts.length % 2, 0, "Malformed git diff");
  const changes = [];
  const seen = new Set<string>();
  for (let i = 0; i < parts.length; i += 2) {
    const mode = parts[i]!;
    const file = parts[i + 1]!;
    assert.ok(!seen.has(file), "Duplicate diff path");
    seen.add(file);
    changes.push({ mode, file });
  }
  return changes;
}

/** Require exactly regular-file modifications, never additions, renames or mode changes. */
function changedMetadata(git: Git, parent: string, head: string) {
  const changed = new Set<string>();
  for (const { mode, file } of changesBetween(git, parent, head)) {
    assert.match(mode, /^:100644 100644 [0-9a-f]+ [0-9a-f]+ M$/);
    assert.ok(metadataFiles.has(file), `Not release metadata: ${file}`);
    changed.add(file);
  }
  assert.ok(changed.has("CHANGELOG.md"), "Release metadata must include changelog changes");
  return changed;
}

// Restrict the text shortcut to documented prose locations, not Markdown that
// may serve as app input, a fixture, a dependency/build asset, or a prompt.
const prosePath =
  /^(?:[A-Za-z0-9_-]+|docs\/[A-Za-z0-9_/-]+|assets(?:\/dmg)?\/README|\.github\/(?:pull_request_template|ISSUE_TEMPLATE\/[A-Za-z0-9_-]+))\.md$/i;

function assertText(text: string) {
  // UTF-8 decoding replaces malformed sequences with U+FFFD; reject those and
  // disallowed control characters, even if the filename suggests Markdown.
  assert.ok(text.length <= 2 * 1024 * 1024, "Metadata must be bounded UTF-8 text");
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i);
    assert.ok(
      (code >= 32 || code === 9 || code === 10 || code === 13) && code !== 127 && code !== 0xfffd,
      "Metadata must be bounded UTF-8 text"
    );
  }
}

// GitHub's Linux runner is case-sensitive, but the app builds on macOS.
// A new documentation file may not collide with an existing file/directory.
function assertCaseSafeTree(git: Git, sha: string) {
  const names = new Map<string, string>();
  for (const file of git("ls-tree", "-r", "--name-only", "-z", sha).split("\0").filter(Boolean)) {
    const segments = file.split("/");
    for (let i = 1; i <= segments.length; i++) {
      const prefix = segments.slice(0, i).join("/");
      const folded = prefix.normalize("NFC").toLowerCase();
      const existing = names.get(folded);
      assert.ok(!existing || existing === prefix, "Case-conflicting documentation path");
      names.set(folded, prefix);
    }
  }
}

/** Validate a Markdown-only final tree diff; callers establish event ancestry. */
export function validateDocumentationDiff(proof: MetadataProof, base: string, head: string) {
  const changes = changesBetween(proof.git, base, head);
  assert.ok(changes.length > 0, "Empty diff is not documentation evidence");
  assertCaseSafeTree(proof.git, head);
  for (const { mode, file } of changes) {
    assert.ok(
      prosePath.test(file) && !/(?:^|\/)(?:AGENTS|CLAUDE|GEMINI|SKILL)\.md$/i.test(file),
      `Not documentation: ${file}`
    );
    const modified = /^:100644 100644 [0-9a-f]+ [0-9a-f]+ M$/.test(mode);
    const added = /^:000000 100644 [0-9a-f]+ [0-9a-f]+ A$/.test(mode);
    const deleted = /^:100644 000000 [0-9a-f]+ [0-9a-f]+ D$/.test(mode);
    assert.ok(modified || added || deleted, `Not a regular Markdown file: ${file}`);
    if (!added) assertText(proof.git("show", `${base}:${file}`));
    if (!deleted) assertText(proof.git("show", `${head}:${file}`));
    if (file === "CHANGELOG.md") {
      assert.ok(!deleted && !added, "Changelog must remain present");
      const version = versionAt(jsonAt(proof.git, head, "package.json"));
      proof.releaseNotes(proof.git("show", `${head}:${file}`), version);
    }
  }
}

export function verifyDocumentationPush(proof: MetadataProof, before: string, head: string) {
  assert.ok(validSHA(before) && validSHA(head));
  proof.git("merge-base", "--is-ancestor", before, head);
  validateDocumentationDiff(proof, before, head);
}

/** A GitHub pull_request checkout is the synthetic merge of the exact event parents. */
export function verifyDocumentationPR(
  proof: MetadataProof,
  base: string,
  source: string,
  merge: string
) {
  assert.ok(validSHA(base) && validSHA(source) && validSHA(merge));
  assert.equal(
    proof.git("show", "-s", "--format=%P", merge).trim(),
    `${base} ${source}`,
    "Unexpected pull request merge parents"
  );
  validateDocumentationDiff(proof, base, merge);
}

function validateLock(lock: Record<string, unknown>, version: string) {
  assert.equal(lock.version, version, "Lockfile version mismatch");
  const packages = lock.packages as Record<string, unknown>;
  assert.ok(packages && typeof packages === "object" && !Array.isArray(packages));
  const root = packages[""] as Record<string, unknown>;
  assert.ok(root && typeof root === "object" && !Array.isArray(root));
  assert.equal(root.version, version, "Lockfile root version mismatch");
  return root;
}

/** Validate final trees, not commit messages, filenames alone, or untrusted event labels. */
export function validateReleaseMetadataDiff(
  proof: MetadataProof,
  parent: string,
  head: string
): { parent: string; version: string } {
  const { git, releaseNotes, buildNumber } = proof;
  assert.equal(soleParent(git, head), parent, "Before SHA is not the immediate parent");
  const changed = changedMetadata(git, parent, head);
  const oldPkg = jsonAt(git, parent, "package.json");
  const pkg = jsonAt(git, head, "package.json");
  const oldVersion = versionAt(oldPkg);
  const version = versionAt(pkg);
  const oldBuild = Number(buildNumber(oldVersion));
  const build = Number(buildNumber(version));
  const oldLock = jsonAt(git, parent, "package-lock.json");
  const lock = jsonAt(git, head, "package-lock.json");
  validateLock(oldLock, oldVersion);
  const root = validateLock(lock, version);

  if (version === oldVersion) {
    assert.equal(changed.size, 1, "Same-version fast path is changelog-only");
  } else {
    assert.ok(build > oldBuild, "Release version must increase");
    assert.ok(
      changed.size === 3 && changed.has("package.json") && changed.has("package-lock.json"),
      "Release version bump must modify package and lockfile together"
    );
  }

  // Remove only the three deliberate version differences before comparing all
  // keys (including dependencies, overrides, scripts and lockfile package hashes).
  pkg.version = oldVersion;
  lock.version = oldVersion;
  root.version = oldVersion;
  assert.ok(isDeepStrictEqual(pkg, oldPkg), "Package manifest changed beyond version");
  assert.ok(isDeepStrictEqual(lock, oldLock), "Lockfile changed beyond root version");

  const changelog = git("show", `${head}:CHANGELOG.md`);
  assertText(git("show", `${parent}:CHANGELOG.md`));
  assertText(changelog);
  releaseNotes(changelog, version); // Existing strict, shared release-note extraction.
  return { parent, version };
}

/** Select the newest exact main-push CI run, including a currently failed/in-flight rerun. */
function exactMainRun(repoApi: RepoAPI, sha: string): Run {
  assert.ok(validSHA(sha), "Invalid commit SHA");
  const response = repoApi(
    `actions/workflows/ci.yml/runs?head_sha=${sha}&branch=main&event=push&per_page=100`
  ) as { workflow_runs: Run[]; total_count: number };
  assert.ok(Array.isArray(response.workflow_runs));
  assert.equal(response.workflow_runs.length, response.total_count, "Incomplete CI run list");
  const matching = response.workflow_runs
    .filter((run) => run.head_sha === sha && run.head_branch === "main" && run.event === "push")
    .sort((a, b) => b.id - a.id);
  const run = matching[0];
  assert.ok(run, "No exact main CI run");
  assert.equal(run.path, workflow);
  assert.equal(run.repository?.full_name?.toLowerCase(), repository);
  assert.equal(run.head_repository?.full_name?.toLowerCase(), repository);
  assert.ok(Number.isSafeInteger(run.id) && run.id > 0);
  assert.ok(Number.isSafeInteger(run.run_attempt) && run.run_attempt > 0);
  assert.equal(run.status, "completed", "Main CI has not completed");
  assert.equal(run.conclusion, "success", "Main CI must succeed");
  return run;
}

function exactJobs(repoApi: RepoAPI, run: Run): Job[] {
  const response = repoApi(
    `actions/runs/${run.id}/attempts/${run.run_attempt}/jobs?per_page=100`
  ) as { jobs: Job[]; total_count: number };
  assert.ok(Array.isArray(response.jobs));
  assert.equal(response.jobs.length, response.total_count, "Incomplete CI job list");
  for (const job of response.jobs) {
    assert.equal(job.run_id, run.id);
    assert.equal(job.run_attempt, run.run_attempt);
    assert.equal(job.head_sha, run.head_sha);
    assert.equal(job.status, "completed");
  }
  return response.jobs;
}

function successfulJob(jobs: Job[], name: string): boolean {
  const matches = jobs.filter((job) => job.name === name);
  return matches.length === 1 && matches[0]!.conclusion === "success";
}

function fullMatrixSucceeded(jobs: Job[]) {
  return matrixJobs.every((name) => successfulJob(jobs, name));
}

export function verifyFullMainCI(repoApi: RepoAPI, sha: string) {
  const run = exactMainRun(repoApi, sha);
  assert.ok(fullMatrixSucceeded(exactJobs(repoApi, run)), "Full main CI matrix did not succeed");
  return run;
}

/** Walk only independently revalidated documentation diffs, not prior lightweight results. */
function verifiedCodeAncestor(proof: MetadataProof, initial: string) {
  let candidate = initial;
  for (let depth = 0; depth <= 32; depth++) {
    try {
      return { sha: candidate, run: verifyFullMainCI(proof.repoApi, candidate) };
    } catch (fullCIError) {
      // A failed or absent full run is never enough. An older ancestor is
      // admissible only when the intervening tree delta is validated prose.
      const parent = proof.git("show", "-s", "--format=%P", candidate).trim().split(" ")[0] ?? "";
      try {
        assert.ok(validSHA(parent));
        validateDocumentationDiff(proof, parent, candidate);
      } catch {
        throw fullCIError;
      }
      candidate = parent;
    }
  }
  throw new Error("Full CI required after more than 32 documentation-only ancestors");
}

/** A single release metadata commit may inherit code CI through prose-only history. */
export function verifyMetadataParentCI(proof: MetadataProof, before: string, head: string) {
  const metadata = validateReleaseMetadataDiff(proof, before, head);
  const { sha, run } = verifiedCodeAncestor(proof, metadata.parent);
  return { ...metadata, codeAncestor: sha, parentRunID: run.id, parentRunAttempt: run.run_attempt };
}

/** Publication accepts either the full matrix or a fresh, independently replayed proof. */
export function verifyReleaseMainCI(proof: MetadataProof, head: string) {
  const run = exactMainRun(proof.repoApi, head);
  const jobs = exactJobs(proof.repoApi, run);
  if (fullMatrixSucceeded(jobs)) return { mode: "full", runID: run.id };
  assert.ok(successfulJob(jobs, metadataJobName), "No successful release metadata check");

  // An approved release may acquire a Markdown-only correction before tagging.
  // Reconstruct the exact prose chain, then prove at most one untested version
  // bump against a full code ancestor. Never trust a prior lightweight result.
  let cursor = head;
  for (let depth = 0; depth <= 32; depth++) {
    const parent = proof.git("show", "-s", "--format=%P", cursor).trim().split(" ")[0] ?? "";
    assert.ok(validSHA(parent), "Cannot establish release ancestry");
    try {
      validateDocumentationDiff(proof, parent, cursor);
    } catch {
      return {
        mode: "metadata",
        runID: run.id,
        releaseMetadataCommit: cursor,
        ...verifyMetadataParentCI(proof, parent, cursor)
      };
    }
    cursor = parent;
    try {
      const full = verifyFullMainCI(proof.repoApi, cursor);
      return {
        mode: "metadata",
        runID: run.id,
        codeAncestor: cursor,
        parentRunID: full.id,
        parentRunAttempt: full.run_attempt
      };
    } catch {
      // The next iteration independently verifies that this intervening change
      // is prose-only or the one strict release-version commit.
    }
  }
  throw new Error("Full CI required after more than 32 post-release documentation changes");
}
