// SPDX-FileCopyrightText: 2026 Arshia Ghaf
// SPDX-License-Identifier: GPL-3.0-only
/* global fetch, AbortSignal, console */

import { createHash } from "node:crypto";
import { Buffer } from "node:buffer";
import { execFileSync } from "node:child_process";
import { mkdir, mkdtemp, readFile, rename, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const upstream = JSON.parse(
  await readFile(path.join(root, "native/self-updater/upstream.json"), "utf8")
);
const cache = path.join(root, "node_modules/.cache/baseline-sparkle", upstream.version);
await mkdir(cache, { recursive: true });
const archive = path.join(cache, "Sparkle.tar.xz");
let bytes;
let downloaded = false;
try {
  bytes = await readFile(archive);
} catch (error) {
  if (error.code !== "ENOENT") throw error;
  const response = await fetch(upstream.url, { signal: AbortSignal.timeout(60000) });
  if (!response.ok)
    throw new Error(`Sparkle download failed (${response.status}).`, { cause: error });
  if (!response.body || Number(response.headers.get("content-length")) > 32 * 1024 * 1024)
    throw new Error("Sparkle archive exceeds the download limit.", { cause: error });
  const reader = response.body.getReader();
  const chunks = [];
  let length = 0;
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      length += value.byteLength;
      if (length > 32 * 1024 * 1024)
        throw new Error("Sparkle archive exceeds the download limit.", { cause: error });
      chunks.push(Buffer.from(value));
    }
    bytes = Buffer.concat(chunks, length);
    downloaded = true;
  } finally {
    await reader.cancel();
  }
}
if (createHash("sha256").update(bytes).digest("hex") !== upstream.sha256) {
  throw new Error("Sparkle archive checksum does not match the pinned upstream release.");
}
// Never reuse mutable signing tools. Stage a fresh authenticated copy without
// unpacking upstream debug symbols or the sample app into every checkout.
const staging = await mkdtemp(path.join(cache, ".prepare-"));
const extracted = path.join(cache, "upstream");
const previous = path.join(staging, "previous");
let preservePrevious = false;
try {
  const fresh = path.join(staging, "upstream");
  await mkdir(fresh);
  execFileSync(
    "/usr/bin/tar",
    ["-xJf", "-", "-C", fresh, "./bin", "./Sparkle.framework", "./LICENSE"],
    {
      input: bytes,
      stdio: ["pipe", "inherit", "inherit"]
    }
  );
  if (downloaded) {
    const pending = path.join(staging, "Sparkle.tar.xz");
    await writeFile(pending, bytes);
    await rename(pending, archive);
  }
  // Move the previous tree aside only once extraction has succeeded.
  // As before, prepare and consume from a dedicated checkout when concurrent
  // signing or tests might otherwise read the shared extraction.
  try {
    await rename(extracted, previous);
    preservePrevious = true;
  } catch (error) {
    if (error.code !== "ENOENT") throw error;
  }
  try {
    await rename(fresh, extracted);
    preservePrevious = false;
  } catch (error) {
    if (preservePrevious) {
      try {
        await rename(previous, extracted);
        preservePrevious = false;
      } catch (restoreError) {
        throw new AggregateError(
          [error, restoreError],
          `Could not publish or restore Sparkle tools. Previous tools retained at ${previous}.`,
          { cause: restoreError }
        );
      }
    }
    throw error;
  }
} finally {
  if (!preservePrevious) await rm(staging, { recursive: true, force: true });
}
console.log(`Prepared verified upstream Sparkle ${upstream.version} at ${extracted}`);
