// @vitest-environment node
// SPDX-FileCopyrightText: 2026 Arshia Ghaf
// SPDX-License-Identifier: GPL-3.0-only

import { spawnSync } from "node:child_process";
import { generateKeyPairSync, sign } from "node:crypto";
import {
  symlinkSync,
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync
} from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, expect, it } from "vitest";
import { buildNumberForAppVersion } from "../src/shared/buildNumber";

const pair = generateKeyPairSync("ed25519");
const script = "scripts/finalize-signed-update.mjs";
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
  mkdirSync(path.join(root, "scripts"));
  mkdirSync(path.join(root, "native/self-updater"), { recursive: true });
  symlinkSync(path.resolve("node_modules"), path.join(root, "node_modules"), "dir");
  for (const name of [script, "scripts/release-build-number.mjs"])
    copyFileSync(name, path.join(root, name));
  writeFileSync(
    path.join(root, "native/self-updater/publisher.json"),
    JSON.stringify({
      publicKey: pair.publicKey
        .export({ format: "der", type: "spki" })
        .subarray(-32)
        .toString("base64")
    })
  );
});
afterEach(() => rmSync(root, { recursive: true, force: true }));

function finalize() {
  return spawnSync(process.execPath, [script, version, stage, destination], {
    cwd: root,
    encoding: "utf8"
  });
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

  const feed = signedFixture();
  expect(finalize().status).toBe(0);
  expect(existsSync(stage)).toBe(false);
  expect(readFileSync(path.join(destination, "appcast.xml"), "utf8")).toBe(feed);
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

function signature(data: string) {
  return sign(null, Buffer.from(data), pair.privateKey).toString("base64");
}

function signedFixture(change: (xml: string) => string = (xml) => xml) {
  const prefix = `https://github.com/arshiaghaf/baseline/releases/download/v${version}/`;
  const [zip, notes] = [`Baseline-${version}-arm64.zip`, `Baseline-${version}-arm64.md`];
  for (const asset of [zip, notes]) writeFileSync(path.join(stage, asset), asset);
  const body = change(`<?xml version="1.0" standalone="yes"?>
<rss xmlns:sparkle="http://www.andymatuschak.org/xml-namespaces/sparkle" version="2.0">
<channel><title>Résumé</title><item>
<sparkle:version>${buildNumberForAppVersion(version)}</sparkle:version>
<sparkle:shortVersionString>${version}</sparkle:shortVersionString>
<sparkle:minimumSystemVersion>15.0</sparkle:minimumSystemVersion>
<sparkle:hardwareRequirements>arm64</sparkle:hardwareRequirements>
<sparkle:releaseNotesLink sparkle:edSignature="${signature(notes)}" sparkle:length="${notes.length}">${prefix}${notes}</sparkle:releaseNotesLink>
<enclosure url="${prefix}${zip}" length="${zip.length}" type="application/octet-stream" sparkle:edSignature="${signature(zip)}"/>
</item></channel></rss>`);
  const feed = `${body}<!-- sparkle-signatures:
edSignature: ${signature(body)}
length: ${Buffer.byteLength(body)}
-->
`;
  writeFileSync(path.join(stage, "appcast.xml"), feed);
  return feed;
}

it.each(assets)("rejects same-length changes to %s", (asset) => {
  signedFixture();
  const file = path.join(stage, asset);
  const bytes = readFileSync(file);
  bytes[0] = 0;
  writeFileSync(file, bytes);
  expect(finalize().stderr).toContain("Invalid Ed25519 signature");
  expect(existsSync(destination)).toBe(false);
});

it("rejects unsigned XML appended after the signature", () => {
  const feed = signedFixture();
  writeFileSync(path.join(stage, "appcast.xml"), feed + "<rss/>");
  expect(finalize().stderr).toContain("Invalid Sparkle signature trailer");
  expect(existsSync(destination)).toBe(false);
});

it.each([
  ["1000000", "1000001"],
  ["15.0", "16.0"],
  [">arm64<", ">x86_64<"],
  [".md<", ".txt<"],
  ['.zip"', '.zip.bak"'],
  ['sparkle:length="', 'sparkle:length="1'],
  [' length="', ' length="1'],
  ["</item>", "</item><item/>"]
])("rejects signed but inconsistent metadata: %s", (from, to) => {
  signedFixture((xml) => xml.replace(from, to));
  expect(finalize().status).toBe(1);
  expect(existsSync(destination)).toBe(false);
  expect(existsSync(stage)).toBe(true);
});

it("rejects a correctly formed feed signed by a different publisher", () => {
  signedFixture();
  const other = generateKeyPairSync("ed25519");
  writeFileSync(
    path.join(root, "native/self-updater/publisher.json"),
    JSON.stringify({
      publicKey: other.publicKey
        .export({ format: "der", type: "spki" })
        .subarray(-32)
        .toString("base64")
    })
  );
  expect(finalize().stderr).toContain("Invalid Ed25519 signature for appcast.xml");
  expect(existsSync(destination)).toBe(false);
});

it("rejects uncovered bytes inserted before the signature trailer", () => {
  const feed = signedFixture();
  writeFileSync(
    path.join(stage, "appcast.xml"),
    feed.replace("<!-- sparkle-signatures:", " <!-- sparkle-signatures:")
  );
  expect(finalize().stderr).toContain("Invalid signed length for appcast.xml");
  expect(existsSync(destination)).toBe(false);
});

it("revalidates a prepared set without moving or rewriting it", () => {
  const feed = signedFixture();
  const check = () =>
    spawnSync(process.execPath, [script, version, stage, "--verify-only"], {
      cwd: root,
      encoding: "utf8"
    });
  expect(check().status).toBe(0);
  expect(readFileSync(path.join(stage, "appcast.xml"), "utf8")).toBe(feed);
  expect(existsSync(destination)).toBe(false);
  writeFileSync(path.join(stage, "appcast.xml"), feed + "changed");
  expect(check().status).toBe(1);
  expect(existsSync(stage)).toBe(true);
});
