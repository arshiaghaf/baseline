// SPDX-FileCopyrightText: 2026 Arshia Ghaf
// SPDX-License-Identifier: GPL-3.0-only

import assert from "node:assert/strict";
import { isDeepStrictEqual } from "node:util";

const repository = "arshiaghaf/baseline";
const workflow = ".github/workflows/ci.yml";
export const metadataJobName = "Validate release metadata";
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
  const record: unknown = JSON.parse(git("show", `${sha}:${file}`));
  assert.ok(record && typeof record === "object" && !Array.isArray(record));
  return record as Record<string, unknown>;
}

function versionAt(pkg: Record<string, unknown>) {
  assert.equal(typeof pkg.version, "string");
  return pkg.version as string;
}

/** Require exactly regular-file modifications, never additions, renames or mode changes. */
function changedMetadata(git: Git, parent: string, head: string) {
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
  const changed = new Set<string>();
  assert.equal(parts.length % 2, 0, "Malformed git diff");
  for (let i = 0; i < parts.length; i += 2) {
    const mode = parts[i]!;
    const file = parts[i + 1]!;
    assert.match(mode, /^:100644 100644 [0-9a-f]+ [0-9a-f]+ M$/);
    assert.ok(metadataFiles.has(file) && !changed.has(file), `Not release metadata: ${file}`);
    changed.add(file);
  }
  assert.ok(changed.has("CHANGELOG.md"), "Release metadata must include changelog changes");
  return changed;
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

/** Only the exact direct main-push parent may supply a previous full-matrix result. */
export function verifyMetadataParentCI(proof: MetadataProof, before: string, head: string) {
  const metadata = validateReleaseMetadataDiff(proof, before, head);
  const run = verifyFullMainCI(proof.repoApi, metadata.parent);
  return { ...metadata, parentRunID: run.id, parentRunAttempt: run.run_attempt };
}

/** Publication accepts either the full matrix or a fresh, independently replayed proof. */
export function verifyReleaseMainCI(proof: MetadataProof, head: string) {
  const run = exactMainRun(proof.repoApi, head);
  const jobs = exactJobs(proof.repoApi, run);
  if (fullMatrixSucceeded(jobs)) return { mode: "full", runID: run.id };
  assert.ok(successfulJob(jobs, metadataJobName), "No successful release metadata check");
  return {
    mode: "metadata",
    runID: run.id,
    ...verifyMetadataParentCI(proof, soleParent(proof.git, head), head)
  };
}
