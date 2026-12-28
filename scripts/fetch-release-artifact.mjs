// SPDX-FileCopyrightText: 2026 Arshia Ghaf
// SPDX-License-Identifier: GPL-3.0-only

import assert from "node:assert/strict";
import { buildNumberForAppVersion } from "./release-build-number.mjs";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { createReadStream, openSync, closeSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import process from "node:process";
import console from "node:console";

const [version, id, directory] = process.argv.slice(2);
buildNumberForAppVersion(version);
assert.match(id, /^[1-9]\d*$/);
const repository = "arshiaghaf/baseline";
const tag = `v${version}`;
const runPath = `actions/runs/${id}`;
const head = execFileSync("git", ["rev-parse", "HEAD"], { encoding: "utf8" }).trim();
assert.equal(
  execFileSync("git", ["status", "--porcelain"], { encoding: "utf8" }),
  "",
  "Use a clean checkout of the release tag."
);
const api = (endpoint) => ["api", "--hostname", "github.com", `repos/${repository}/${endpoint}`];
const get = (endpoint) => JSON.parse(execFileSync("gh", api(endpoint), { encoding: "utf8" }));
const run = get(runPath);
assert.equal(String(run.id), id);
assert.equal(run.repository.full_name.toLowerCase(), repository);
assert.equal(run.head_repository.full_name.toLowerCase(), repository);
assert.equal(run.path, ".github/workflows/release.yml");
assert.equal(run.event, "push");
assert.equal(run.head_branch, tag);
assert.equal(run.head_sha, head);
assert.equal(run.status, "completed");
assert.equal(run.conclusion, "success");
assert.equal(
  get(`commits/refs/tags/${tag}`).sha,
  head,
  "Release tag moved or checkout does not match."
);

const base = `Baseline-${version}-unsigned`;
const result = get(`${runPath}/artifacts?name=${base}-release`);
assert.equal(result.total_count, 1, "Expected exactly one release artifact.");
const [artifact] = result.artifacts;
assert.equal(artifact.name, `${base}-release`);
assert.equal(artifact.expired, false);
assert.equal(artifact.workflow_run.id, run.id);
assert.equal(artifact.workflow_run.head_sha, head);
assert.ok(
  Date.parse(artifact.created_at) >= Date.parse(run.run_started_at),
  "Artifact predates this workflow attempt."
);
assert.ok(Number.isSafeInteger(artifact.id) && artifact.id > 0);
assert.match(artifact.digest, /^sha256:[0-9a-f]{64}$/);

function save(name, command, args) {
  const file = path.join(directory, name);
  const fd = openSync(file, "wx", 0o600);
  try {
    execFileSync(command, args, { stdio: ["ignore", fd, "inherit"] });
  } finally {
    closeSync(fd);
  }
  return file;
}

async function sha256(file) {
  const hash = createHash("sha256");
  for await (const chunk of createReadStream(file)) hash.update(chunk);
  return hash.digest("hex");
}

// Authenticate the container against GitHub before extracting only named files.
// Never accept a checksum provided by a local DMG as evidence of its origin.
const archive = save("artifact.zip", "gh", api(`actions/artifacts/${artifact.id}/zip`));
assert.equal(`sha256:${await sha256(archive)}`, artifact.digest);
const list = (mode) => execFileSync("/usr/bin/unzip", ["-Z", mode, archive], { encoding: "utf8" });
const files = [`${base}.dmg`, `${base}.dmg.sha256`, `${base}-release-notes.md`];
assert.deepEqual(
  list("-1").trimEnd().split("\n").sort(),
  files.sort(),
  "Unexpected artifact members."
);
assert.equal(
  list("-l")
    .split("\n")
    .filter((line) => line.startsWith("-")).length,
  files.length,
  "Expected regular files in the release artifact."
);
const extract = (name) => save(name, "/usr/bin/unzip", ["-p", archive, name]);
const dmg = extract(`${base}.dmg`);
const checksum = extract(`${base}.dmg.sha256`);
assert.equal(readFileSync(checksum, "utf8"), `${await sha256(dmg)}  ${base}.dmg\n`);
const notes = extract(`${base}-release-notes.md`);
assert.ok(readFileSync(notes).length, "Release notes are missing.");
writeFileSync(
  path.join(directory, "provenance.json"),
  JSON.stringify({
    version,
    head,
    runId: id,
    runAttempt: run.run_attempt,
    artifactId: artifact.id,
    artifactDigest: artifact.digest
  }) + "\n",
  { flag: "wx" }
);
console.log(
  `Verified ${tag} at ${head}, run ${id} attempt ${run.run_attempt}, artifact ${artifact.id} (${artifact.digest}).`
);
