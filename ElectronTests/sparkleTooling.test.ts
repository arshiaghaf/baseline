// @vitest-environment node
// SPDX-FileCopyrightText: 2026 Arshia Ghaf
// SPDX-License-Identifier: GPL-3.0-only

import { spawnSync } from "node:child_process";
import { copyFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { expect, it } from "vitest";

it("uses the pinned Sparkle tools after an upstream version change", () => {
  const root = mkdtempSync(path.join(tmpdir(), "baseline-sparkle-tools-"));
  try {
    const pin = "9.8.7";
    const bin = path.join(root, "node_modules/.cache/baseline-sparkle", pin, "upstream/bin");
    const native = path.join(root, "native/self-updater");
    mkdirSync(bin, { recursive: true });
    mkdirSync(native, { recursive: true });
    mkdirSync(path.join(root, "scripts"));
    const script = "scripts/prepare-signed-updates.sh";
    copyFileSync(script, path.join(root, script));
    writeFileSync(path.join(root, "package.json"), JSON.stringify({ version: "1.0.0" }));
    writeFileSync(path.join(native, "upstream.json"), JSON.stringify({ version: pin }));
    writeFileSync(
      path.join(native, "publisher.json"),
      JSON.stringify({ keychainAccount: "fixture", publicKey: "expected" })
    );
    // No real tools, signing keys, packaging or network: stop at the publisher check.
    writeFileSync(path.join(root, "npm"), "#!/bin/sh\nexit 0\n", { mode: 0o755 });
    writeFileSync(path.join(bin, "generate_keys"), "#!/bin/sh\necho mismatch\n", { mode: 0o755 });
    const result = spawnSync("bash", [script, "1.0.0"], {
      cwd: root,
      encoding: "utf8",
      env: { PATH: `${root}:${process.env.PATH}` }
    });
    expect(result.stderr).toContain("does not match the approved publisher");
    expect(result.status).toBe(1);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
