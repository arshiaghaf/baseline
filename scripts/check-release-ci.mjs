// SPDX-FileCopyrightText: 2026 Arshia Ghaf
// SPDX-License-Identifier: GPL-3.0-only

import { execFileSync } from "node:child_process";
import { appendFileSync } from "node:fs";
import console from "node:console";
import process from "node:process";
import { releaseNotes } from "./release-notes.mjs";
import { buildNumberForAppVersion } from "./release-build-number.mjs";
import {
  verifyDocumentationPR,
  verifyDocumentationPush,
  verifyMetadataParentCI
} from "./release-ci-evidence.mts";

const git = (...args) =>
  execFileSync("git", args, { encoding: "utf8", maxBuffer: 16 * 1024 * 1024 });
const repoApi = (endpoint) =>
  JSON.parse(
    execFileSync("gh", ["api", `repos/arshiaghaf/baseline/${endpoint}`], {
      encoding: "utf8",
      maxBuffer: 16 * 1024 * 1024
    })
  );

const proof = { git, repoApi, releaseNotes, buildNumber: buildNumberForAppVersion };
let metadataOnly = false;
try {
  const {
    GITHUB_EVENT_NAME,
    GITHUB_REF,
    GITHUB_SHA,
    GITHUB_REPOSITORY,
    BASELINE_CI_BEFORE,
    BASELINE_CI_PR_BASE,
    BASELINE_CI_PR_HEAD
  } = process.env;
  if (
    GITHUB_REPOSITORY?.toLowerCase() === "arshiaghaf/baseline" &&
    git("rev-parse", "HEAD").trim() === GITHUB_SHA
  ) {
    if (GITHUB_EVENT_NAME === "pull_request") {
      verifyDocumentationPR(proof, BASELINE_CI_PR_BASE, BASELINE_CI_PR_HEAD, GITHUB_SHA);
      console.log("Verified documentation-only pull request");
      metadataOnly = true;
    } else if (GITHUB_EVENT_NAME === "push" && GITHUB_REF === "refs/heads/main") {
      try {
        verifyDocumentationPush(proof, BASELINE_CI_BEFORE, GITHUB_SHA);
        console.log("Verified documentation-only main push");
      } catch {
        const evidence = verifyMetadataParentCI(proof, BASELINE_CI_BEFORE, GITHUB_SHA);
        console.log("Verified release metadata with full-CI code ancestor", evidence);
      }
      metadataOnly = true;
    }
  }
} catch (error) {
  // An unavailable API, invalid metadata or incomplete ancestry forces full CI.
  console.log("Full CI required:", error instanceof Error ? error.message : String(error));
}
appendFileSync(process.env.GITHUB_OUTPUT, `metadata-only=${metadataOnly}\n`);
