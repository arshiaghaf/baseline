// SPDX-FileCopyrightText: 2026 Arshia Ghaf
// SPDX-License-Identifier: GPL-3.0-only

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
import process from "node:process";
import { buildNumberForAppVersion, calendarReleaseDate } from "./release-build-number.mjs";

const headings = new Set(["### Highlights", "### Added", "### Fixed"]);

export function releaseNotes(changelog, version) {
  buildNumberForAppVersion(version);
  const lines = changelog.split(/\r?\n/);
  const pattern = new RegExp(`^## ${version.replaceAll(".", "\\.")} — \\d{4}-\\d{2}-\\d{2}$`);
  const matches = lines.flatMap((line, index) => (pattern.test(line) ? [index] : []));
  assert.equal(matches.length, 1, `Expected one finalized changelog heading for ${version}`);
  const start = matches[0];
  const date = calendarReleaseDate(version);
  if (date)
    assert.equal(
      lines[start],
      `## ${version} — ${date}`,
      "Calendar release date must match changelog"
    );
  const end = lines.findIndex((line, index) => index > start && line.startsWith("## "));
  const section = lines.slice(start + 1, end < 0 ? lines.length : end);
  const output = [];
  let include = false;
  for (const line of section) {
    if (line.startsWith("### ")) include = headings.has(line);
    if (include) output.push(line);
  }
  assert.ok(
    output.some((line) => /^- \S/.test(line)),
    "Release must include a material changelog entry"
  );
  return output.join("\n").trimEnd() + "\n";
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  assert.equal(process.argv.length, 3, "Usage: node scripts/release-notes.mjs <version>");
  process.stdout.write(releaseNotes(readFileSync("CHANGELOG.md", "utf8"), process.argv[2]));
}
