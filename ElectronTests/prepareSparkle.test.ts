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
  realpathSync,
  readdirSync,
  rmSync,
  statSync,
  utimesSync,
  writeFileSync
} from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { expect, it } from "vitest";

it.skipIf(process.platform !== "darwin").each(["ordinary", "rollback", "concurrent"])(
  "prepares pinned tools safely (%s)",
  (scenario) => {
    const root = realpathSync(mkdtempSync(path.join(tmpdir(), "baseline-prepare-")));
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
      const prepare = (...flags: string[]) =>
        spawnSync(process.execPath, [...flags, script], { encoding: "utf8" });
      const data = execFileSync("/usr/bin/tar", ["-cJf", "-", "-C", path.join(root, "input"), "."]);
      pin(data);
      expect(prepare().status).toBe(0);
      expect(readdirSync(output).sort()).toEqual(["LICENSE", "Sparkle.framework", "bin"]);
      utimesSync(archive, 1, 1);
      writeFileSync(tool, "stale");
      expect(prepare().status).toBe(0);
      expect(statSync(archive).mtimeMs).toBe(1000);
      expect(readFileSync(tool, "utf8")).toBe("bin/sign_update");
      if (scenario !== "ordinary") {
        const inject = path.join(root, "inject.mjs");
        // Run the actual prep entry point. Interleave a second successful
        // invocation or throw at the exact final rename, with no sleeps.
        writeFileSync(
          inject,
          `
          import fs from "node:fs/promises";
          import path from "node:path";
          import { execFileSync } from "node:child_process";
          import { syncBuiltinESMExports } from "node:module";
          const original = fs.rename;
          fs.rename = async (source, destination) => {
            if (path.basename(source) === "upstream" && destination === ${JSON.stringify(output)}) {
              if (${scenario === "concurrent"}) {
                execFileSync(process.execPath, [${JSON.stringify(script)}]);
              } else {
                throw new Error("Injected final rename failure");
              }
            }
            return original(source, destination);
          };
          syncBuiltinESMExports();
        `
        );
        // Mark the old tree so assertions distinguish it from either newly
        // prepared tree. The archive is unchanged throughout.
        writeFileSync(path.join(output, "previous-generation"), "previous");
        const result = prepare("--import", inject);
        expect(result.status).not.toBe(0);
        expect(readFileSync(tool, "utf8")).toBe("bin/sign_update");
        if (scenario === "rollback") {
          expect(result.stderr).toContain("Injected final rename failure");
          expect(readFileSync(path.join(output, "previous-generation"), "utf8")).toBe("previous");
          expect(readdirSync(cache).sort()).toEqual(["Sparkle.tar.xz", "upstream"]);
        } else {
          expect(result.stderr).toContain("Previous tools retained");
          const staging = readdirSync(cache).find((name) => name.startsWith(".prepare-"));
          expect(staging).toBeDefined();
          expect(
            readFileSync(path.join(cache, staging!, "previous/previous-generation"), "utf8")
          ).toBe("previous");
        }
        return;
      }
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
