// @vitest-environment node
// SPDX-FileCopyrightText: 2026 Arshia Ghaf
// SPDX-License-Identifier: GPL-3.0-only

import { createHash } from "node:crypto";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { expect, it } from "vitest";

const repository = { full_name: "arshiaghaf/baseline" };
const head = "a".repeat(40);
const base = "Baseline-0.12.0-unsigned";
const dmg = `${base}.dmg`;
const notes = `${base}-release-notes.md`;
const checksum = `${dmg}.sha256`;
const sha = (bytes: Buffer) => createHash("sha256").update(bytes).digest("hex");

function fetchFixture(fault = "") {
  const root = mkdtempSync(path.join(tmpdir(), "baseline-release-artifact-"));
  try {
    const file = (name: string) => path.join(root, name);
    mkdirSync(file("output"));
    const bytes = Buffer.from("disk image");
    writeFileSync(file(dmg), bytes);
    writeFileSync(file(checksum), `${sha(bytes)}  ${dmg}\n`);
    if (fault === "checksum") writeFileSync(file(dmg), "altered");
    if (fault === "symlink") symlinkSync(dmg, file(notes));
    else writeFileSync(file(notes), "release notes");
    const files = [dmg, checksum, notes];
    if (fault === "extra") {
      writeFileSync(file("other"), "extra");
      files.push("other");
    }
    execFileSync("/usr/bin/zip", ["-q", "-y", "artifact.zip", ...files], { cwd: root });
    if (fault === "traversal") {
      const archive = file("artifact.zip");
      const zip = readFileSync(archive).toString("latin1");
      writeFileSync(archive, zip.replaceAll(notes, "../" + notes.slice(3)), "latin1");
    }
    const run = {
      id: 42,
      run_attempt: 2,
      run_started_at: "2026-03-01T00:00:00Z",
      repository: fault === "repository" ? { full_name: "other/baseline" } : repository,
      head_repository: fault === "fork" ? { full_name: "other/baseline" } : repository,
      head_sha: fault === "commit" ? "b".repeat(40) : head,
      path: fault === "workflow" ? ".github/workflows/ci.yml" : ".github/workflows/release.yml",
      status: "completed",
      conclusion: fault === "failed" ? "failure" : "success",
      event: "push",
      head_branch: fault === "ref" ? "main" : "v0.12.0"
    };
    const artifact = {
      id: 9,
      name: `${base}-release`,
      expired: false,
      workflow_run: { id: 42, head_sha: head },
      created_at: fault === "stale" ? "2026-02-01T00:00:00Z" : "2026-03-01T00:01:00Z",
      digest: `sha256:${sha(readFileSync(file("artifact.zip")))}`
    };
    if (fault === "digest") writeFileSync(file("artifact.zip"), "wrong");
    writeFileSync(file("run"), JSON.stringify(run));
    writeFileSync(
      file("tag"),
      JSON.stringify({ sha: fault === "moved tag" ? "c".repeat(40) : head })
    );
    writeFileSync(file("artifacts"), JSON.stringify({ total_count: 1, artifacts: [artifact] }));
    writeFileSync(
      file("git"),
      `#!/bin/sh
if [ "$1" = rev-parse ]; then echo ${head}; fi
`,
      { mode: 0o755 }
    );
    writeFileSync(
      file("gh"),
      `#!/bin/sh
case "$4" in
  repos/arshiaghaf/baseline/actions/runs/42) cat run ;;
  repos/arshiaghaf/baseline/commits/refs/tags/v0.12.0) cat tag ;;
  repos/arshiaghaf/baseline/actions/runs/42/artifacts*) cat artifacts ;;
  repos/arshiaghaf/baseline/actions/artifacts/9/zip) cat artifact.zip ;;
  *) exit 2 ;;
esac
`,
      { mode: 0o755 }
    );
    const result = spawnSync(
      process.execPath,
      [path.resolve("scripts/fetch-release-artifact.mjs"), "0.12.0", "42", "output"],
      {
        cwd: root,
        encoding: "utf8",
        env: { PATH: `${root}:/usr/bin:/bin` }
      }
    );
    if (result.status === 0)
      expect(readFileSync(file(`output/${notes}`), "utf8")).toBe("release notes");
    return result;
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}

it("retrieves the exact workflow artifact for the checked-out release", () => {
  const result = fetchFixture();
  expect(result.status, result.stderr).toBe(0);
});
it.each([
  "fork",
  "repository",
  "traversal",
  "commit",
  "workflow",
  "failed",
  "ref",
  "moved tag",
  "stale",
  "digest",
  "checksum",
  "symlink",
  "extra"
])("rejects an untrusted release artifact: %s", (fault) => {
  const result = fetchFixture(fault);
  expect(result.status).toBe(1);
  expect(result.stderr).toContain("AssertionError");
});
