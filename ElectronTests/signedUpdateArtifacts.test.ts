// @vitest-environment node
// SPDX-FileCopyrightText: 2026 Arshia Ghaf
// SPDX-License-Identifier: GPL-3.0-only

import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, expect, it } from "vitest";

const script = path.resolve("scripts/finalize-signed-update.mjs");
const version = "1.0.0";
const assets = ["appcast.xml", "Baseline-1.0.0-arm64.zip", "Baseline-1.0.0-arm64.md"];
let root: string;
let stage: string;
let destination: string;
beforeEach(() => {
  root = mkdtempSync(path.join(tmpdir(), "baseline-sign-stage-"));
  stage = path.join(root, ".stage");
  destination = path.join(root, "signed-updates-1.0.0");
  mkdirSync(stage);
});
afterEach(() => rmSync(root, { recursive: true, force: true }));

function finalize() {
  return spawnSync(process.execPath, [script, version, stage, destination], { encoding: "utf8" });
}

it("retains incomplete staging separately and allows a completed retry", () => {
  for (const asset of assets.slice(1)) writeFileSync(path.join(stage, asset), asset);
  const incomplete = finalize();
  expect(incomplete.status).toBe(1);
  expect(incomplete.stderr).toContain("Missing or empty signed update asset: appcast.xml");
  expect(existsSync(destination)).toBe(false);
  expect(existsSync(stage)).toBe(true);

  writeFileSync(path.join(stage, "appcast.xml"), "");
  expect(finalize().status).toBe(1);
  expect(existsSync(destination)).toBe(false);

  writeFileSync(path.join(stage, "appcast.xml"), "fixture feed");
  expect(finalize().status).toBe(0);
  expect(existsSync(stage)).toBe(false);
  expect(readFileSync(path.join(destination, "appcast.xml"), "utf8")).toBe("fixture feed");
  for (const asset of assets.slice(1)) {
    expect(readFileSync(path.join(destination, asset), "utf8")).toBe(asset);
  }
});

it("does not replace a previously completed output", () => {
  for (const asset of assets) writeFileSync(path.join(stage, asset), asset);
  mkdirSync(destination);
  writeFileSync(path.join(destination, "appcast.xml"), "previous feed");
  const duplicate = finalize();
  expect(duplicate.status).toBe(1);
  expect(duplicate.stderr).toContain("Refusing to overwrite");
  expect(readFileSync(path.join(destination, "appcast.xml"), "utf8")).toBe("previous feed");
  expect(existsSync(stage)).toBe(true);
});
