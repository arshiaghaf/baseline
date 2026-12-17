// @vitest-environment node
// SPDX-FileCopyrightText: 2026 Arshia Ghaf
// SPDX-License-Identifier: GPL-3.0-only

import { execFileSync, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  copyFileSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  statSync,
  utimesSync,
  writeFileSync
} from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { expect, it } from "vitest";

it.skipIf(process.platform !== "darwin")(
  "refreshes tools from the pinned archive without rewriting it or exposing failed extractions",
  () => {
    const root = mkdtempSync(path.join(tmpdir(), "baseline-prepare-"));
    try {
      const cache = path.join(root, "node_modules/.cache/baseline-sparkle/1");
      const archive = path.join(cache, "Sparkle.tar.xz");
      const output = path.join(cache, "upstream");
      const tool = path.join(output, "bin/sign_update");
      const script = path.join(root, "scripts/prepare-sparkle.mjs");
      mkdirSync(path.dirname(script));
      copyFileSync("scripts/prepare-sparkle.mjs", script);
      mkdirSync(path.join(root, "native/self-updater"), { recursive: true });
      for (const name of [
        "bin/sign_update",
        "Sparkle.framework/Sparkle",
        "LICENSE",
        "Symbols/debug"
      ]) {
        const file = path.join(root, "input", name);
        mkdirSync(path.dirname(file), { recursive: true });
        writeFileSync(file, name);
      }
      const pin = (data: Buffer) =>
        writeFileSync(
          path.join(root, "native/self-updater/upstream.json"),
          JSON.stringify({
            version: "1",
            sha256: createHash("sha256").update(data).digest("hex"),
            url: `data:application/octet-stream;base64,${data.toString("base64")}`
          })
        );
      const prepare = () => spawnSync(process.execPath, [script], { encoding: "utf8" });
      const data = execFileSync("/usr/bin/tar", ["-cJf", "-", "-C", path.join(root, "input"), "."]);
      pin(data);
      expect(prepare().status).toBe(0);
      expect(readdirSync(output).sort()).toEqual(["LICENSE", "Sparkle.framework", "bin"]);
      utimesSync(archive, 1, 1);
      writeFileSync(tool, "stale");
      expect(prepare().status).toBe(0);
      expect(statSync(archive).mtimeMs).toBe(1000);
      expect(readFileSync(tool, "utf8")).toBe("bin/sign_update");
      writeFileSync(archive, "invalid");
      expect(prepare().stderr).toContain("checksum");
      pin(Buffer.from("invalid"));
      expect(prepare().status).not.toBe(0);
      expect(readFileSync(tool, "utf8")).toBe("bin/sign_update");
      expect(readdirSync(cache).sort()).toEqual(["Sparkle.tar.xz", "upstream"]);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  },
  15000
);
