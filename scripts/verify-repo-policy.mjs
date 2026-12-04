// SPDX-FileCopyrightText: 2026 Arshia Ghaf
// SPDX-License-Identifier: GPL-3.0-only

import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { ESLint } from "eslint";

const generated = new Set([
  "node_modules", "out", ".vite", "dist", "coverage", "test-results", "playwright-report"
]);
const tracked = execFileSync("git", ["ls-files", "-z"], { encoding: "utf8" }).split("\0");
const unexpected = tracked.filter((file) => file.split("/").some((part) => generated.has(part)));
assert.deepEqual(unexpected, [], "Generated outputs must not be tracked");

const lint = new ESLint();
const filePath = "src/renderer/ipc.ts";
for (const [code, rule] of [
  ['import "node:fs";', "no-restricted-imports"],
  ['import "electron";', "no-restricted-imports"],
  ['import "../main/updateStore";', "no-restricted-imports"],
  ['void fetch("https://example.invalid/");', "no-restricted-globals"],
  ['void window.fetch("https://example.invalid/");', "no-restricted-globals"]
]) {
  const [result] = await lint.lintText(code, { filePath });
  assert(result.messages.some((message) => message.ruleId === rule), `Expected ${rule}: ${code}`);
}
const [valid] = await lint.lintText('import type { BaselineAPI } from "../shared/ipc"; export type API = BaselineAPI;', { filePath });
assert.equal(valid.errorCount, 0, "Shared IPC types must remain available to the renderer");
