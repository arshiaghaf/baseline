// SPDX-FileCopyrightText: 2026 Arshia Ghaf
// SPDX-License-Identifier: GPL-3.0-only

import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import {
  copyFileSync,
  createReadStream,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  rmdirSync,
  renameSync,
  writeFileSync
} from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import process from "node:process";
import console from "node:console";
import { Buffer } from "node:buffer";
import { buildNumberForAppVersion } from "./release-build-number.mjs";
import { releaseNotes } from "./release-notes.mjs";
import { verifyReleaseMainCI } from "./release-ci-evidence.mts";
import {
  releaseAssetNames,
  publishedReleaseAssetNames,
  stableDownloadAsset,
  verifyReleaseContract,
  waitForReleaseVisibility
} from "./release-contract.mts";

const repository = "arshiaghaf/baseline";
const tap = "arshiaghaf/homebrew-tap";
const [command = "plan", version, argument] = process.argv.slice(2);
const git = (...args) => execFileSync("git", args, { encoding: "utf8" }).trim();
const gh = (...args) =>
  execFileSync("gh", args, {
    encoding: "utf8",
    stdio: ["ignore", "pipe", "inherit"],
    maxBuffer: 16 * 1024 * 1024
  });
const api = (endpoint) => JSON.parse(gh("api", "--hostname", "github.com", endpoint));
const repoApi = (endpoint) => api(`repos/${repository}/${endpoint}`);
const latest = () => repoApi("releases/latest");
const readJSON = (file) => JSON.parse(readFileSync(file, "utf8"));
const localVersion = () => readJSON("package.json").version;
const head = () => git("rev-parse", "HEAD");
const clean = () => assert.equal(git("status", "--porcelain"), "", "Use a clean release checkout");
const tag = version && `v${version}`;
const build = (value) => Number(buildNumberForAppVersion(value));
const names = version && releaseAssetNames(version);
const publishedNames = version && publishedReleaseAssetNames(version);
const stage = version && path.resolve("dist", `signed-updates-${version}`);

function requirePublisher() {
  assert.equal(
    api("user").login.toLowerCase(),
    repository.split("/")[0],
    "Use the maintainer's GitHub account"
  );
}

function requireNewVersion() {
  const prior = latest();
  assert.equal(prior.draft, false);
  assert.equal(prior.prerelease, false);
  assert.ok(
    build(version) > build(prior.tag_name.slice(1)),
    "Release must be newer than latest stable"
  );
  const priorSha = repoApi(`commits/refs/tags/${prior.tag_name}`).sha;
  assert.equal(git("rev-parse", `${prior.tag_name}^{commit}`), priorSha);
  git("merge-base", "--is-ancestor", priorSha, head());
}

function releaseCommit() {
  clean();
  assert.equal(localVersion(), version);
  const lock = readJSON("package-lock.json");
  assert.equal(lock.version, version);
  assert.equal(lock.packages[""].version, version);
  const sha = head();
  assert.equal(
    repoApi(`commits/refs/tags/${tag}`).sha,
    sha,
    "Checkout must match the remote release tag"
  );
  assert.equal(git("rev-parse", `${tag}^{commit}`), sha);
  // Revalidate the exact main-push run and the underlying checked trees. A
  // successful lightweight run alone is not evidence of full app CI.
  verifyReleaseMainCI(
    {
      git: (...args) =>
        execFileSync("git", args, { encoding: "utf8", maxBuffer: 16 * 1024 * 1024 }),
      repoApi,
      releaseNotes,
      buildNumber: buildNumberForAppVersion
    },
    sha
  );
  return sha;
}

function verifyTagRun(runId, sha) {
  assert.match(runId, /^[1-9]\d*$/);
  const run = repoApi(`actions/runs/${runId}`);
  assert.equal(String(run.id), runId);
  assert.equal(run.path, ".github/workflows/release.yml");
  assert.equal(run.repository.full_name.toLowerCase(), repository);
  assert.equal(run.head_repository.full_name.toLowerCase(), repository);
  assert.equal(run.head_sha, sha);
  assert.equal(run.event, "push");
  assert.equal(run.head_branch, tag);
  assert.equal(run.status, "completed");
  assert.equal(run.conclusion, "success");
  return run;
}

async function sha256(file) {
  const hash = createHash("sha256");
  for await (const chunk of createReadStream(file)) hash.update(chunk);
  return hash.digest("hex");
}

async function prepared() {
  const sha = releaseCommit();
  assert.ok(lstatSync(stage).isDirectory());
  assert.deepEqual(
    readdirSync(stage).sort(),
    [...names, "provenance.json"].sort(),
    "Unexpected staged files"
  );
  execFileSync("/usr/bin/xcrun", ["stapler", "validate", path.join(stage, names[0])], {
    stdio: "inherit"
  });
  execFileSync("/usr/bin/codesign", ["--verify", "--strict", path.join(stage, names[0])], {
    stdio: "inherit"
  });
  execFileSync(
    "/usr/sbin/spctl",
    [
      "--assess",
      "--type",
      "open",
      "--context",
      "context:primary-signature",
      path.join(stage, names[0])
    ],
    { stdio: "inherit" }
  );
  const provenance = readJSON(path.join(stage, "provenance.json"));
  assert.equal(provenance.version, version);
  assert.equal(provenance.head, sha);
  const run = verifyTagRun(provenance.runId, sha);
  assert.equal(
    provenance.runAttempt,
    run.run_attempt,
    "Staged artifact belongs to an older CI attempt"
  );
  assert.ok(Number.isSafeInteger(provenance.artifactId) && provenance.artifactId > 0);
  assert.match(provenance.artifactDigest, /^sha256:[0-9a-f]{64}$/);
  const artifact = repoApi(`actions/artifacts/${provenance.artifactId}`);
  assert.equal(artifact.id, provenance.artifactId);
  assert.equal(artifact.name, `Baseline-${version}-unsigned-release`);
  assert.equal(artifact.workflow_run.id, run.id);
  assert.equal(artifact.workflow_run.head_sha, sha);
  assert.equal(artifact.digest, provenance.artifactDigest);
  assert.equal(artifact.expired, false);
  assert.ok(Date.parse(artifact.created_at) >= Date.parse(run.run_started_at));
  const notes = releaseNotes(readFileSync("CHANGELOG.md", "utf8"), version);
  assert.equal(
    readFileSync(path.join(stage, names[3]), "utf8"),
    notes,
    "Notes differ from finalized changelog"
  );
  execFileSync(
    process.execPath,
    ["scripts/finalize-signed-update.mjs", version, stage, "--verify-only"],
    { stdio: "inherit" }
  );
  const assets = new Map();
  for (const name of names) {
    const file = path.join(stage, name);
    const stat = lstatSync(file);
    assert.ok(stat.isFile() && stat.size > 0, `Not a regular release asset: ${name}`);
    assets.set(name, { size: stat.size, digest: `sha256:${await sha256(file)}` });
  }
  assert.equal(
    readFileSync(path.join(stage, names[1]), "utf8"),
    `${assets.get(names[0]).digest.slice(7)}  ${names[0]}\n`
  );
  assert.equal(
    assets.get(names[0]).digest,
    `sha256:${provenance.dmgSha256}`,
    "DMG changed after distribution preparation"
  );
  assets.set(stableDownloadAsset, assets.get(names[0]));
  return { notes, assets };
}

// Listing all releases includes authorized drafts and distinguishes absence
// from permission/network errors. Never interpret an API failure as absence.
function findRelease() {
  const pages = JSON.parse(
    gh(
      "api",
      "--hostname",
      "github.com",
      "--paginate",
      "--slurp",
      `repos/${repository}/releases?per_page=100`
    )
  );
  const matches = pages.flat().filter((r) => r.tag_name === tag);
  assert.ok(matches.length <= 1, "Ambiguous releases for this tag");
  return matches[0];
}

function verifyRelease(release, prepared, draft, allowMissing = false) {
  return verifyReleaseContract(version, release, prepared, draft, allowMissing);
}

async function verifyPublic(prepared) {
  const release = latest();
  verifyRelease(release, prepared, false);
  // Preserve byte-verification evidence across tap dispatch and interrupted runs.
  // A different release/asset ID or digest always forces a new download.
  const receiptPath = path.resolve("dist", `public-release-${version}.json`);
  const fingerprint = {
    tag,
    head: head(),
    releaseId: release.id,
    assets: release.assets
      .map(({ id, name, digest, size }) => ({ id, name, digest, size }))
      .sort((a, b) => a.name.localeCompare(b.name))
  };
  let previouslyVerified = false;
  if (lstatSync(receiptPath, { throwIfNoEntry: false })?.isFile()) {
    try {
      const receipt = readJSON(receiptPath);
      const elapsed = Date.now() - Date.parse(receipt.checkedAt);
      previouslyVerified =
        elapsed >= 0 &&
        elapsed < 24 * 60 * 60 * 1000 &&
        JSON.stringify(receipt.fingerprint) === JSON.stringify(fingerprint);
    } catch {
      // Missing or corrupt evidence must never skip a public download.
    }
  }
  // Exercise public unauthenticated distribution, including Sparkle's fixed
  // latest feed URL. Verify all bytes, not just API metadata.
  const directory = mkdtempSync(path.join(tmpdir(), "baseline-public-release-"));
  try {
    for (const name of publishedNames) {
      if (
        previouslyVerified &&
        (name === names[0] || name === names[2] || name === stableDownloadAsset)
      )
        continue;
      const file = path.join(directory, name);
      const route =
        name === "appcast.xml" || name === stableDownloadAsset
          ? "latest/download"
          : `download/${tag}`;
      execFileSync(
        "/usr/bin/curl",
        [
          "--fail",
          "--silent",
          "--show-error",
          "--location",
          "--proto",
          "=https",
          "--proto-redir",
          "=https",
          "--connect-timeout",
          "20",
          "--max-time",
          "600",
          "--output",
          file,
          `https://github.com/${repository}/releases/${route}/${name}`
        ],
        { stdio: "inherit" }
      );
      assert.equal(
        `sha256:${await sha256(file)}`,
        prepared.assets.get(name).digest,
        `Public asset mismatch: ${name}`
      );
    }
    const temporary = receiptPath + "." + randomUUID();
    writeFileSync(
      temporary,
      JSON.stringify({ fingerprint, checkedAt: new Date().toISOString() }) + "\n",
      { flag: "wx", mode: 0o600 }
    );
    renameSync(temporary, receiptPath);
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
}

function requireTapUpdater() {
  const file = api(`repos/${tap}/contents/.github/scripts/baseline-release-contract.json?ref=main`);
  assert.equal(file.encoding, "base64");
  const contract = JSON.parse(Buffer.from(file.content, "base64").toString("utf8"));
  assert.deepEqual(
    contract,
    {
      schemaVersion: 1,
      legacyLastVersion: "0.12.0",
      notarizedDMG: "Baseline-{version}.dmg"
    },
    "The notarized Homebrew tap contract must be on main before release"
  );
}

function caskMatches(prepared) {
  const cask = api(`repos/${tap}/contents/Casks/baseline.rb?ref=main`);
  assert.equal(cask.encoding, "base64");
  const content = Buffer.from(cask.content, "base64").toString("utf8");
  const versionMatch = /^\s*version "([^"]+)"$/m.exec(content);
  const digestMatch = /^\s*sha256 "([0-9a-f]{64})"$/m.exec(content);
  assert.ok(versionMatch && digestMatch, "Unexpected cask contract");
  // Old casks legitimately use the historic unsigned filename until the
  // new release is dispatched; a matching version must use the new filename.
  assert.ok(
    content.includes("Baseline-#{version}.dmg") ||
      content.includes("Baseline-#{version}-unsigned.dmg"),
    "Unexpected cask download URL"
  );
  if (versionMatch[1] === version)
    assert.ok(
      content.includes("Baseline-#{version}.dmg"),
      "Tap points to the wrong release filename"
    );
  assert.ok(build(versionMatch[1]) <= build(version), "Refusing to roll the tap back");
  return (
    versionMatch[1] === version && digestMatch[1] === prepared.assets.get(names[0]).digest.slice(7)
  );
}

async function main() {
  assert.ok(
    ["plan", "stage", "draft", "publish", "verify", "tap"].includes(command),
    "Unknown release command"
  );
  if (command === "plan") {
    assert.ok(process.argv.length <= 3, "Usage: npm run release -- plan");
    clean();
    assert.equal(git("branch", "--show-current"), "main");
    const sha = head();
    assert.equal(repoApi("commits/main").sha, sha, "Fetch and fast-forward main first");
    const prior = latest();
    assert.equal(prior.draft, false);
    assert.equal(prior.prerelease, false);
    const previous = prior.tag_name;
    assert.match(previous, /^v\d+\.\d+\.\d+$/);
    assert.equal(
      localVersion(),
      previous.slice(1),
      "Reconcile package version with latest published release first"
    );
    const releaseSha = repoApi(`commits/refs/tags/${previous}`).sha;
    assert.equal(
      git("rev-parse", `${previous}^{commit}`),
      releaseSha,
      "Local release tag mismatch"
    );
    git("merge-base", "--is-ancestor", releaseSha, sha);
    assert.notEqual(releaseSha, sha, "No unreleased commits");
    releaseNotes(readFileSync("CHANGELOG.md", "utf8"), previous.slice(1));
    const [major, minor, patch] = previous.slice(1).split(".").map(Number);
    build(previous.slice(1));
    const versions = [
      patch < 99 ? `${major}.${minor}.${patch + 1}` : null,
      minor < 99 ? `${major}.${minor + 1}.0` : `${major + 1}.0.0`
    ].filter(Boolean);
    console.log(
      JSON.stringify(
        {
          previous,
          releaseSha,
          candidate: sha,
          versions,
          commits: git("log", "--format=%H %s", `${releaseSha}..${sha}`).split("\n").filter(Boolean)
        },
        null,
        2
      )
    );
    return;
  }

  build(version);
  assert.equal(process.platform, "darwin", "Run release operations on the maintainer Mac");
  const sha = releaseCommit();
  const common = git("rev-parse", "--path-format=absolute", "--git-common-dir");
  const lock = path.join(common, "baseline-release.lock");
  mkdirSync(lock); // Fail instead of racing another preparer in a different worktree.
  try {
    if (command === "stage") {
      assert.equal(process.argv.length, 5, "Usage: npm run release -- stage VERSION CI_RUN_ID");
      requireNewVersion();
      verifyTagRun(argument, sha);
      execFileSync("bash", ["scripts/prepare-signed-updates.sh", version, "--ci-run", argument], {
        stdio: "inherit"
      });
      await prepared();
      console.log(`Verified complete local release set: ${stage}`);
      return;
    }
    const files = await prepared();
    if (command === "draft") {
      assert.equal(process.argv.length, 4, "Usage: npm run release -- draft VERSION");
      requirePublisher();
      requireTapUpdater();
      requireNewVersion();
      let release = findRelease();
      if (!release) {
        gh(
          "release",
          "create",
          tag,
          "--repo",
          `github.com/${repository}`,
          "--verify-tag",
          "--draft",
          "--title",
          `Baseline ${version}`,
          "--notes-file",
          path.join(stage, names[3])
        );
        release = await waitForReleaseVisibility(findRelease, (visible) => {
          verifyRelease(visible, files, true, true);
          return true;
        });
      }
      const seen = verifyRelease(release, files, true, true);
      const aliasDirectory = mkdtempSync(path.join(tmpdir(), "baseline-download-alias-"));
      try {
        for (const name of publishedNames) {
          if (seen.has(name)) continue;
          const file =
            name === stableDownloadAsset ? path.join(aliasDirectory, name) : path.join(stage, name);
          if (name === stableDownloadAsset) {
            copyFileSync(path.join(stage, names[0]), file);
            assert.equal(
              `sha256:${await sha256(file)}`,
              files.assets.get(name).digest,
              "Stable DMG alias differs from the verified distribution"
            );
          }
          gh("release", "upload", tag, file, "--repo", `github.com/${repository}`);
        }
      } finally {
        rmSync(aliasDirectory, { recursive: true, force: true });
      }
      await waitForReleaseVisibility(
        findRelease,
        (visible) => verifyRelease(visible, files, true, true).size === publishedNames.length
      );
      console.log(`Verified complete draft ${tag}; nothing published.`);
    } else if (command === "publish") {
      assert.equal(process.argv.length, 5, "Usage: npm run release -- publish VERSION vVERSION");
      assert.equal(argument, tag, "Repeat the exact approved tag to publish");
      requirePublisher();
      requireTapUpdater();
      requireNewVersion();
      verifyRelease(findRelease(), files, true);
      gh("release", "edit", tag, "--repo", `github.com/${repository}`, "--draft=false", "--latest");
      await verifyPublic(files);
      console.log(`Published and verified ${tag}; next run the tap command.`);
    } else if (command === "verify") {
      assert.equal(process.argv.length, 4);
      await verifyPublic(files);
      assert.ok(caskMatches(files), "GitHub release verified, but Homebrew tap has not caught up");
      console.log(`GitHub, Sparkle and Homebrew verified for ${tag}`);
    } else {
      assert.equal(process.argv.length, 4);
      requirePublisher();
      requireTapUpdater();
      verifyRelease(latest(), files, false);
      if (caskMatches(files)) {
        console.log("Homebrew tap already matches");
        return;
      }
      // Verify the public download set before advancing Homebrew.
      await verifyPublic(files);
      const requestId = randomUUID();
      gh(
        "workflow",
        "run",
        "update-baseline-cask.yml",
        "--repo",
        `github.com/${tap}`,
        "--ref",
        "main",
        "-f",
        `tag=${tag}`,
        "-f",
        `request_id=${requestId}`
      );
      console.log(`Tap dispatched: ${requestId}. Wait for that run to pass, then execute verify.`);
    }
  } finally {
    rmdirSync(lock);
  }
}

await main();
