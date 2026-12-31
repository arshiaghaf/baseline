// SPDX-FileCopyrightText: 2026 Arshia Ghaf
// SPDX-License-Identifier: GPL-3.0-only

import { createHash, type Hash } from "node:crypto";
import { constants } from "node:fs";
import { lstat, open, readdir } from "node:fs/promises";
import path from "node:path";
import { isValidHomebrewToken } from "../shared/security";

export type ApprovedPackage = {
  token: string;
  installed?: string;
  target?: string;
  checksum?: string;
};
export type HomebrewManualReason =
  "unverified-package" | "unsupported-brew" | "administrator" | "unverified-cask";

export function supportsNoSudo(stdout: string): boolean {
  // Homebrew cmd/--version.sh permits core, cask or both, in that order.
  const [first, ...lines] = stdout.replace(/\r?\n$/u, "").split(/\r?\n/u);
  let last = 0;
  for (const line of lines) {
    const repo =
      /^Homebrew\/homebrew-(core|cask) (N\/A|\(no Git repository\)|\(git revision [a-f0-9]{4,64}; last commit \d{4}-\d{2}-\d{2}\))$/u.exec(
        line
      );
    if (!repo || (repo[1] === "cask" && repo[2] === "N/A")) return false;
    const position = repo[1] === "core" ? 1 : 2;
    if (position <= last) return false;
    last = position;
  }
  const match = /^Homebrew (\d{1,4})\.(\d{1,4})\.(\d{1,4})$/u.exec(first ?? "");
  if (!match) return false;
  const [major, minor, patch] = match.slice(1).map(Number);
  return major! > 7 || (major === 7 && (minor! > 0 || patch! >= 7));
}

function record(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === "object" && !Array.isArray(value);
}

// Only ordinary app moves. Zap is metadata unless --zap is requested, which
// Baseline never does. Reject scripts, uninstall directives and unknown steps.
function artifactsReason(artifacts: unknown): HomebrewManualReason | undefined {
  if (!Array.isArray(artifacts) || !artifacts.length) return "unverified-cask";
  let app = false;
  for (const artifact of artifacts) {
    if (!record(artifact)) return "unverified-cask";
    const keys = Object.keys(artifact);
    if (keys.length === 1 && Array.isArray(artifact.zap)) continue;
    if (keys.length === 1 && Array.isArray(artifact.pkg) && typeof artifact.pkg[0] === "string")
      return "administrator";
    if (
      keys.some((key) => key !== "app" && key !== "target") ||
      !Array.isArray(artifact.app) ||
      typeof artifact.app[0] !== "string" ||
      !artifact.app[0].endsWith(".app")
    )
      return "unverified-cask";
    app = true;
  }
  return app ? undefined : "unverified-cask";
}

// Never interpret Ruby. Bound reads and refuse links, special files and partial
// data. Newer Homebrew stores uninstall artifacts in the receipt and may leave
// only supplemental fields in the timestamped JSON.
async function readMetadata(file: string) {
  const handle = await open(file, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
  try {
    const stat = await handle.stat();
    if (!stat.isFile() || stat.size > 1024 * 1024) return;
    const buffer = Buffer.alloc(stat.size + 1);
    const { bytesRead } = await handle.read(buffer, 0, buffer.length, 0);
    if (bytesRead !== stat.size) return;
    const value: unknown = JSON.parse(buffer.toString("utf8", 0, bytesRead));
    return record(value) ? value : undefined;
  } finally {
    await handle.close();
  }
}

async function installedReason(
  room: string,
  token: string,
  tap: string,
  installed: string,
  evidence?: Hash
): Promise<HomebrewManualReason | undefined> {
  if (!(await lstat(room)).isDirectory()) return "unverified-cask";
  const root = path.join(room, token);
  const metadata = path.join(root, ".metadata");
  if (!(await lstat(root)).isDirectory() || !(await lstat(metadata)).isDirectory())
    return "unverified-cask";
  const receipt = await readMetadata(path.join(metadata, "INSTALL_RECEIPT.json"));
  if (
    !receipt ||
    !record(receipt.source) ||
    receipt.source.tap !== tap ||
    receipt.source.version !== installed ||
    receipt.uninstall_flight_blocks !== false
  )
    return "unverified-cask";
  const reason = artifactsReason(receipt.uninstall_artifacts);
  if (reason) return reason;
  const versions = (await readdir(metadata, { withFileTypes: true })).filter(
    (entry) => !entry.isFile()
  );
  if (versions.length !== 1 || !versions[0]!.isDirectory() || versions[0]!.name !== installed)
    return "unverified-cask";
  const directory = path.join(metadata, installed);
  const stamps = await readdir(directory, { withFileTypes: true });
  if (stamps.length !== 1 || !stamps[0]!.isDirectory()) return "unverified-cask";
  const casks = path.join(directory, stamps[0]!.name, "Casks");
  if (!(await lstat(casks)).isDirectory()) return "unverified-cask";
  const files = await readdir(casks);
  if (files.length !== 1 || files[0] !== token + ".json") return "unverified-cask";
  const saved = await readMetadata(path.join(casks, files[0]));
  if (
    !saved ||
    (saved.token !== undefined && saved.token !== token) ||
    (saved.tap !== undefined && saved.tap !== tap) ||
    (saved.version !== undefined && saved.version !== installed)
  )
    return "unverified-cask";
  if (
    saved.variations !== undefined &&
    (!record(saved.variations) || Object.keys(saved.variations).length)
  )
    return "unverified-cask";
  evidence?.update(JSON.stringify([receipt, saved]));
  if (saved.artifacts !== undefined) return artifactsReason(saved.artifacts);
  if (Object.keys(saved).some((key) => key !== "url_specs" && key !== "version"))
    return "unverified-cask";
  return undefined;
}

export type PackagePlan = { token: string; reason?: HomebrewManualReason };

export async function planPackages(
  cask: boolean,
  approved: ApprovedPackage[],
  operation: string,
  tokens: string[],
  stdout: string,
  room: string,
  evidence?: Map<string, string>
): Promise<PackagePlan[]> {
  let rows: unknown;
  try {
    rows = JSON.parse(stdout)[cask ? "casks" : "formulae"];
  } catch {
    /* inconclusive metadata */
  }
  const invalid = (token: string): PackagePlan => ({
    token,
    reason: cask ? "unverified-cask" : "unverified-package"
  });
  if (!Array.isArray(rows) || new Set(tokens).size !== tokens.length) return tokens.map(invalid);
  const plans: PackagePlan[] = [];
  for (const token of tokens) {
    const parts = token.split("/");
    const name = parts.at(-1)!;
    const official = cask ? "homebrew/cask" : "homebrew/core";
    const tap = parts.length === 3 ? parts.slice(0, 2).join("/") : official;
    const matches = rows.filter((row) => {
      if (!record(row)) return false;
      const full = cask ? row.full_token : row.full_name;
      return (
        (cask ? row.token : row.name) === name &&
        row.tap === tap &&
        (full === tap + "/" + name || (tap === official && full === name))
      );
    });
    const row = matches[0];
    const approvals = approved.filter((item) => item.token === token);
    const approval = approvals[0];
    if (
      !isValidHomebrewToken(token) ||
      matches.length !== 1 ||
      !approval ||
      approvals.length !== 1 ||
      row.pinned !== false ||
      (approval.checksum && row.ruby_source_checksum?.sha256 !== approval.checksum) ||
      (operation === "install" ? approval.installed !== undefined : !approval.installed)
    ) {
      plans.push(invalid(token));
      continue;
    }
    // Only fallback reads share this ephemeral evidence. Even a same-version
    // replacement that looks safe independently must not inherit admission.
    const digest = evidence ? createHash("sha256").update(JSON.stringify(row)) : undefined;
    const matchesProbe = () => {
      if (!digest || !evidence) return true;
      const current = digest.digest("hex");
      const previous = evidence.get(token);
      if (previous !== undefined) return previous === current;
      evidence.set(token, current);
      return true;
    };
    if (!cask) {
      const revision = row.revision;
      const stable = row.versions?.stable;
      const target =
        typeof stable === "string" && stable && Number.isSafeInteger(revision) && revision >= 0
          ? stable + (revision ? "_" + revision : "")
          : undefined;
      const installed = row.installed;
      const valid =
        target &&
        target === approval.target &&
        Array.isArray(installed) &&
        (operation === "install"
          ? installed.length === 0
          : installed.length === 1 && installed[0]?.version === approval.installed);
      plans.push(valid && matchesProbe() ? { token } : invalid(token));
      continue;
    }
    if (
      (operation !== "uninstall" && (!approval.target || row.version !== approval.target)) ||
      (operation === "install" ? row.installed !== null : row.installed !== approval.installed)
    ) {
      plans.push(invalid(token));
      continue;
    }
    let reason: HomebrewManualReason | undefined;
    if (operation !== "uninstall") {
      reason = artifactsReason(row.artifacts);
      if (
        row.variations !== undefined &&
        (!record(row.variations) ||
          Object.values(row.variations).some(
            (variation) =>
              !record(variation) || "artifacts" in variation || "depends_on" in variation
          ))
      )
        reason = "unverified-cask";
      if (
        row.depends_on !== undefined &&
        (!record(row.depends_on) || row.depends_on.cask || row.depends_on.formula)
      )
        reason = "unverified-cask";
    }
    if (operation !== "install" && !reason) {
      try {
        reason = await installedReason(room, name, tap, row.installed, digest);
      } catch {
        reason = "unverified-cask";
      }
    }
    plans.push(!reason && !matchesProbe() ? invalid(token) : { token, reason });
  }
  return plans;
}
