// @vitest-environment node
// SPDX-FileCopyrightText: 2026 Arshia Ghaf
// SPDX-License-Identifier: GPL-3.0-only
import { existsSync } from "node:fs";
import {
  chmod,
  copyFile,
  cp,
  rename,
  mkdir,
  readFile,
  symlink,
  mkdtemp,
  rm,
  writeFile
} from "node:fs/promises";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
const executable = vi.hoisted(() => ({ path: "" }));
vi.mock("../src/shared/security", async (original) => ({
  ...(await original<object>()),
  brewExecutableCandidates: () => [executable.path],
  masExecutableCandidates: () => [executable.path + ".mas"]
}));
import { runMasCommand, runBrewCommand } from "../src/main/commandRunner";

describe.skipIf(existsSync("/etc/homebrew/brew.env"))(
  "Homebrew askpass policy through the real launcher",
  () => {
    let directory: string, configuration: string;
    let environment: NodeJS.ProcessEnv;
    beforeEach(async () => {
      directory = await mkdtemp("/tmp/baseline command policy ");
      executable.path = path.join(directory, "bin/brew");
      configuration = path.join(directory, "etc/homebrew/brew.env");
      for (const name of ["bin", "etc/homebrew", "Library/Homebrew", "user"])
        await mkdir(path.join(directory, name), { recursive: true });
      await copyFile("ElectronTests/Fixtures/Homebrew/brew", executable.path);
      await chmod(executable.path, 0o755);
      await writeFile(
        path.join(directory, "Library/Homebrew/brew.sh"),
        '#!/bin/bash\n[[ -z "${HOMEBREW_VERSION+x}" && "$HOMEBREW_NO_SUDO" == 1 && -z "${SUDO_ASKPASS+x}" && -z "${HOMEBREW_BASELINE_ASKPASS_SOCKET+x}" && -z "${HOMEBREW_BASELINE_ASKPASS_OPERATION+x}" && -z "${BASELINE_ASKPASS_SOCKET+x}" ]] || exit 31\nprintf "%s\\n" "$*" >> "$HOME/log"\ncase "$1" in\n--version) printf "%s" "$HOMEBREW_FIXTURE_VERSION";;\ninfo) [[ -n "$HOMEBREW_FIXTURE_FAIL_BATCH" && "$#" -gt 4 && ( "$HOMEBREW_FIXTURE_FAIL_BATCH" == 1 || "$*" == *manual* ) ]] && exit 1; if [[ "$4" == manual && -n "$HOMEBREW_FIXTURE_CHANGE" ]]; then printf "%s" "$HOMEBREW_FIXTURE_CHANGE" > "$HOMEBREW_FIXTURE_FILE"; exit 1; fi; if [[ -f "$HOME/changed" ]]; then /bin/cat "$HOME/changed"; else printf "%s" "$HOMEBREW_FIXTURE_INFO"; fi;;\n*) printf "fixture completed";;\nesac\n'
      );
      environment = {
        HOME: path.join(directory, "user"),
        HOMEBREW_FIXTURE_VERSION: "Homebrew 7.0.7",
        HOMEBREW_VERSION: "7.0.7",
        HOMEBREW_FIXTURE_INFO: JSON.stringify({
          casks: [
            {
              token: "fixture",
              tap: "homebrew/cask",
              full_token: "fixture",
              version: "2.0",
              installed: null,
              pinned: false,
              artifacts: [{ app: ["Fixture.app"] }]
            }
          ]
        }),
        PWD: directory,
        XDG_CONFIG_HOME: undefined,
        HOMEBREW_XDG_CONFIG_HOME: undefined,
        HOMEBREW_SYSTEM_ENV_TAKES_PRIORITY: undefined,
        HOMEBREW_NO_SUDO: "0",
        SUDO_ASKPASS: "/inherited helper",
        HOMEBREW_BASELINE_ASKPASS_SOCKET: "/inherited socket",
        HOMEBREW_BASELINE_ASKPASS_OPERATION: "untrusted",
        BASELINE_ASKPASS_SOCKET: "/untrusted socket"
      };
    });
    afterEach(async () => {
      await rm(directory, { recursive: true, force: true });
    });

    it.each([["--version"], ["install", "--cask", "fixture"]])(
      "clears inherited helper metadata for %j, including caller overlays",
      async (...args) => {
        const result = await runBrewCommand(args, undefined, {
          env: environment,
          approvedPackages: [{ token: "fixture", target: "2.0" }]
        });
        expect(result.success).toBe(true);
        expect(result.output).toBe(
          args[0] === "--version" ? "Homebrew 7.0.7" : "fixture completed"
        );
      }
    );

    it("refuses a redirected mas symlink after checking a legacy version", async () => {
      const link = executable.path + ".mas";
      await writeFile(
        link + ".legacy",
        '#!/bin/bash\necho "$1" >> "$HOME/log"\n/bin/ln -sf "$0.new" "$0.link"\necho 3.1.0\n',
        { mode: 0o755 }
      );
      await writeFile(
        link + ".legacy.new",
        '#!/bin/bash\necho unsafe >> "$HOME/log"\necho 4.0.0\n',
        { mode: 0o755 }
      );
      await symlink(link + ".legacy", link + ".legacy.link");
      await symlink(link + ".legacy.link", link);
      expect(await runMasCommand(["upgrade", "123"], { env: environment })).toMatchObject({
        success: false,
        appStoreHandoff: true
      });
      expect(await log()).toEqual(["version"]);
    });
    const log = async () =>
      (await readFile(path.join(directory, "user/log"), "utf8")).trim().split("\n");
    const run = (...args: string[]) =>
      runBrewCommand(args, undefined, {
        env: environment,
        approvedPackages: args
          .slice(1)
          .filter((token) => !token.startsWith("-"))
          .map((token) => ({
            token,
            target: "2.0",
            installed: args[0] === "install" ? undefined : "1.0"
          }))
      });
    it("rejects a version assigned by brew.env", async () => {
      await writeFile(configuration, "HOMEBREW_VERSION=7.0.7\n");
      expect((await run("update")).failure).toMatchObject({
        kind: "configuration-blocked",
        configurationReason: { kind: "version-override" }
      });
    });
    it.each([
      "Homebrew/homebrew-core N/A",
      "Homebrew/homebrew-cask (no Git repository)",
      "Homebrew/homebrew-core (git revision abcdef9; last commit 2026-01-01)\nHomebrew/homebrew-cask (git revision 987abcdef; last commit 2026-02-01)"
    ])("accepts upstream repository lines %s", async (suffix) => {
      environment.HOMEBREW_FIXTURE_VERSION = "Homebrew 7.0.7\n" + suffix;
      expect((await run("cleanup")).success).toBe(true);
    });
    it.each([
      "Homebrew 7.0.7\nHomebrew 8.0.0",
      "Homebrew 7.0.7\nHomebrew/homebrew-core unknown",
      "Homebrew 7.0.6",
      "Homebrew 7.0.7-rc1",
      "unknown"
    ])("keeps %s read-only", async (version) => {
      environment.HOMEBREW_FIXTURE_VERSION = version;
      for (const args of [
        ["update"],
        ["cleanup"],
        ["install", "fixture"],
        ["upgrade", "fixture"],
        ["uninstall", "--cask", "fixture"]
      ]) {
        expect(await run(...args)).toMatchObject({
          success: false,
          homebrewAction: "unsupported-brew"
        });
      }
      expect(await log()).toEqual(Array(5).fill("--version"));
    });
    it.each(["install", "upgrade", "cleanup", "update"])(
      "admits supported %s without changing cleanup settings",
      async (op) => {
        await writeFile(configuration, "HOMEBREW_NO_SUDO=1\n");
        const formula = op === "install" || op === "upgrade";
        if (formula)
          environment.HOMEBREW_FIXTURE_INFO = JSON.stringify({
            formulae: [
              {
                name: "fixture",
                full_name: "fixture",
                tap: "homebrew/core",
                installed: op === "install" ? [] : [{ version: "1.0" }],
                pinned: false,
                revision: 0,
                versions: { stable: "2.0" }
              }
            ]
          });
        expect((await run(op, ...(formula ? ["fixture"] : []))).success).toBe(true);
        expect(await log()).toEqual([
          "--version",
          ...(formula ? ["info --json=v2 --formula fixture"] : []),
          formula ? op + " --formula fixture" : op
        ]);
      }
    );
    const app = { app: ["Fixture.app"] };
    const info = (installed: string | null, artifacts: unknown[], extra: object = {}) => {
      environment.HOMEBREW_FIXTURE_INFO = JSON.stringify({
        casks: [
          {
            token: "fixture",
            tap: "homebrew/cask",
            full_token: "fixture",
            version: "2.0",
            installed,
            pinned: false,
            artifacts,
            ...extra
          }
        ]
      });
    };
    async function installed(artifacts: unknown[], saved: object = {}) {
      const root = path.join(directory, "Caskroom/fixture/.metadata");
      const casks = path.join(root, "1.0/20260101000000.000/Casks");
      await mkdir(casks, { recursive: true });
      await writeFile(
        path.join(root, "INSTALL_RECEIPT.json"),
        JSON.stringify({
          source: { tap: "homebrew/cask", version: "1.0" },
          uninstall_flight_blocks: false,
          uninstall_artifacts: artifacts
        })
      );
      const file = path.join(casks, "fixture.json");
      await writeFile(file, JSON.stringify(saved));
      return file;
    }
    it.each(["upgrade", "uninstall"])(
      "admits ordinary app %s with a matching receipt",
      async (op) => {
        info("1.0", [app, { zap: [{ trash: "~/.fixture" }] }]);
        await installed([app]);
        expect((await run(op, "--cask", "fixture")).success).toBe(true);
        expect(await log()).toEqual([
          "--version",
          "info --json=v2 --cask fixture",
          op + " --cask fixture"
        ]);
      }
    );
    it("uses the effective prefix when the lexical prefix has a conflicting receipt", async () => {
      info("1.0", [app]);
      await installed([{ uninstall: [{ launchctl: "service" }] }]);
      const actual = directory;
      directory = path.join(actual, "compat");
      try {
        await installed([app]);
        await symlink(path.join(actual, "bin"), path.join(directory, "bin"));
        executable.path = path.join(directory, "bin/brew");
        expect((await run("uninstall", "--cask", "fixture")).homebrewAction).toMatchObject([
          { reason: "unverified-cask" }
        ]);
      } finally {
        directory = actual;
      }
      expect(await log()).toEqual(["--version", "info --json=v2 --cask fixture"]);
    });
    it.each(["pinned", "missing", "failed aggregate"])(
      "isolates %s in a mixed batch",
      async (scenario) => {
        await installed([app]);
        info("1.0", [app]);
        const parsed = JSON.parse(environment.HOMEBREW_FIXTURE_INFO!);
        if (scenario === "pinned")
          parsed.casks.push({
            ...parsed.casks[0],
            token: "manual",
            full_token: "manual",
            pinned: true
          });
        if (scenario === "failed aggregate") environment.HOMEBREW_FIXTURE_FAIL_BATCH = "1";
        environment.HOMEBREW_FIXTURE_INFO = JSON.stringify(parsed);
        expect(await run("upgrade", "--cask", "--greedy", "fixture", "manual")).toMatchObject({
          success: true,
          deferredPackages: [{ token: "manual" }]
        });
        expect((await log()).filter((line) => line.startsWith("upgrade"))).toEqual([
          "upgrade --cask --greedy fixture"
        ]);
      }
    );
    it.each([false, true])(
      "only admits unchanged siblings from the final subset (read failed: %s)",
      async (failed) => {
        await installed([app]);
        await cp(path.join(directory, "Caskroom/fixture"), path.join(directory, "Caskroom/other"), {
          recursive: true
        });
        const saved = path.join(directory, "Caskroom/other/.metadata/1.0/20260101000000.000/Casks");
        await rename(path.join(saved, "fixture.json"), path.join(saved, "other.json"));
        info("1.0", [app]);
        const rows = JSON.parse(environment.HOMEBREW_FIXTURE_INFO!);
        rows.casks.push({ ...rows.casks[0], token: "other", full_token: "other" });
        environment.HOMEBREW_FIXTURE_INFO = JSON.stringify(rows);
        environment.HOMEBREW_FIXTURE_FAIL_BATCH = failed ? "1" : "manual";
        environment.HOMEBREW_FIXTURE_FILE = path.join(directory, "user/changed");
        rows.casks[0].version = "3.0";
        environment.HOMEBREW_FIXTURE_CHANGE = JSON.stringify(rows);
        const result = await run("upgrade", "--cask", "--greedy", "fixture", "other", "manual");
        expect(result.success).toBe(!failed);
        const commands = await log();
        expect(
          commands.filter((line) => line === "info --json=v2 --cask fixture other")
        ).toHaveLength(1);
        expect(commands.filter((line) => line.startsWith("upgrade"))).toEqual(
          failed ? [] : ["upgrade --cask --greedy other"]
        );
      }
    );
    it.each(["receipt", "removal recipe", "new recipe", "same-version replacement"])(
      "checks the admitted subset again when a later probe changes the %s",
      async (scenario) => {
        const saved = await installed([app]);
        info("1.0", [app]);
        environment.HOMEBREW_FIXTURE_FAIL_BATCH = "1";
        const hooks = [{ uninstall: [{ launchctl: "fixture" }] }];
        if (scenario === "receipt") {
          environment.HOMEBREW_FIXTURE_FILE = path.join(
            directory,
            "Caskroom/fixture/.metadata/INSTALL_RECEIPT.json"
          );
          environment.HOMEBREW_FIXTURE_CHANGE = JSON.stringify({
            source: { tap: "homebrew/cask", version: "1.0" },
            uninstall_flight_blocks: false,
            uninstall_artifacts: hooks
          });
        } else if (scenario === "removal recipe") {
          environment.HOMEBREW_FIXTURE_FILE = saved;
          environment.HOMEBREW_FIXTURE_CHANGE = JSON.stringify({ artifacts: hooks });
        } else {
          const changed = JSON.parse(environment.HOMEBREW_FIXTURE_INFO!);
          changed.casks[0].artifacts =
            scenario === "new recipe" ? [{ pkg: ["Changed.pkg"] }] : [{ app: ["Changed.app"] }];
          environment.HOMEBREW_FIXTURE_FILE = path.join(directory, "user/changed");
          environment.HOMEBREW_FIXTURE_CHANGE = JSON.stringify(changed);
        }
        const result = await run("upgrade", "--cask", "--greedy", "fixture", "manual");
        expect(result.success).toBe(false);
        expect(result.homebrewAction).toEqual(
          expect.arrayContaining([
            expect.objectContaining({ token: "fixture", reason: expect.any(String) }),
            expect.objectContaining({ token: "manual" })
          ])
        );
        expect(await log()).toEqual([
          "--version",
          "info --json=v2 --cask fixture manual",
          "info --json=v2 --cask fixture",
          "info --json=v2 --cask manual",
          "info --json=v2 --cask fixture"
        ]);
      }
    );
    it.each(["receipt", "target", "both", "checksum", "pin", "tap"])(
      "refuses changed %s for both providers",
      async (scenario) => {
        await installed([app]);
        const observed = ["receipt", "both"].includes(scenario) ? "3.0" : "1.0";
        const target = ["target", "both"].includes(scenario) ? "4.0" : "2.0";
        const common = {
          pinned: scenario === "pin",
          ruby_source_checksum: { sha256: scenario === "checksum" ? "replaced" : "approved" }
        };
        environment.HOMEBREW_FIXTURE_INFO = JSON.stringify({
          casks: [
            {
              ...common,
              token: "fixture",
              full_token: "fixture",
              tap: scenario === "tap" ? "other/tap" : "homebrew/cask",
              installed: observed,
              version: target,
              artifacts: [app]
            }
          ],
          formulae: [
            {
              ...common,
              name: "fixture",
              full_name: "fixture",
              tap: scenario === "tap" ? "other/tap" : "homebrew/core",
              installed: [{ version: observed }],
              revision: 0,
              versions: { stable: target }
            }
          ]
        });
        for (const args of [
          ["upgrade", "fixture"],
          ["upgrade", "--cask", "fixture"]
        ]) {
          expect(
            (
              await runBrewCommand(args, undefined, {
                env: environment,
                approvedPackages: [
                  { token: "fixture", installed: "1.0", target: "2.0", checksum: "approved" }
                ]
              })
            ).homebrewAction
          ).toBeTruthy();
        }
        expect((await log()).some((line) => line.startsWith("upgrade"))).toBe(false);
      }
    );
    it("runs only the verified app in a mixed cask batch", async () => {
      await installed([app]);
      info("1.0", [app]);
      const first = JSON.parse(environment.HOMEBREW_FIXTURE_INFO!).casks[0];
      environment.HOMEBREW_FIXTURE_INFO = JSON.stringify({
        casks: [
          first,
          { ...first, token: "manual", full_token: "manual", artifacts: [{ pkg: ["Manual.pkg"] }] }
        ]
      });
      expect(await run("upgrade", "--cask", "--greedy", "fixture", "manual")).toMatchObject({
        success: true,
        deferredPackages: [{ token: "manual", reason: "administrator" }]
      });
      expect(await log()).toEqual([
        "--version",
        "info --json=v2 --cask fixture manual",
        "upgrade --cask --greedy fixture"
      ]);
    });
    it.each(["install", "upgrade"])("plans native packages before %s", async (op) => {
      info(op === "install" ? null : "1.0", [{ pkg: ["Fixture.pkg"] }]);
      expect(await run(op, "--cask", "fixture")).toMatchObject({
        success: false,
        homebrewAction: [{ token: "fixture", reason: "administrator" }]
      });
      expect(await log()).toEqual(["--version", "info --json=v2 --cask fixture"]);
    });
    it.each(["service", "script", "missing", "link", "pinned", "other tap", "variant"])(
      "stops before removal for %s evidence",
      async (scenario) => {
        info(
          "1.0",
          [app],
          scenario === "pinned"
            ? { pinned: true }
            : scenario === "other tap"
              ? { tap: "third/party" }
              : scenario === "variant"
                ? { variations: { arm64: { artifacts: [{ installer: [] }] } } }
                : {}
        );
        if (scenario !== "missing") {
          const file = await installed(
            scenario === "service" ? [app, { uninstall: [{ launchctl: "fixture" }] }] : [app],
            scenario === "script" ? { artifacts: [{ uninstall_preflight: null }] } : {}
          );
          if (scenario === "link") {
            await rm(file);
            await symlink("absent", file);
          }
        }
        for (const op of ["upgrade", "uninstall"]) {
          if (scenario === "variant" && op === "uninstall") continue;
          expect(await run(op, "--cask", "fixture")).toMatchObject({
            success: false,
            homebrewAction: [{ reason: "unverified-cask" }]
          });
        }
        expect(
          (await log()).every(
            (line) => line === "--version" || line === "info --json=v2 --cask fixture"
          )
        ).toBe(true);
      }
    );
    it("does not forward options or unsafe identities to metadata reads", async () => {
      for (const token of ["--zap", "../fixture", "fixture; echo", "one/two"])
        expect((await run("install", "--cask", token)).success).toBe(false);
      expect(await log()).toEqual(Array(4).fill("--version"));
    });
    it.each([["--version"], ["upgrade", "--cask", "fixture"]])(
      "refuses configuration before execution for %j",
      async (...args) => {
        await writeFile(configuration, "SUDO_ASKPASS=/configured helper\n");
        const result = await runBrewCommand(args, undefined, { env: environment });
        expect(result).toMatchObject({
          success: false,
          status: null,
          output: "",
          stdout: "",
          stderr: "",
          failure: { kind: "configuration-blocked" }
        });
        expect(JSON.stringify(result)).not.toContain("/configured helper");
        expect(result.outputTail).toBeUndefined();
      }
    );
  }
);
