// SPDX-FileCopyrightText: 2026 Arshia Ghaf
// SPDX-License-Identifier: GPL-3.0-only

import { Buffer } from "node:buffer";
import { createPublicKey, verify } from "node:crypto";
import { lstatSync, readFileSync, renameSync } from "node:fs";
import path from "node:path";
import process from "node:process";
import { URL } from "node:url";
import { TextDecoder } from "node:util";
import { XMLParser, XMLValidator } from "fast-xml-parser";
import { buildNumberForAppVersion } from "./release-build-number.mjs";

const [version, stage, destination] = process.argv.slice(2);
const verifyOnly = destination === "--verify-only";
if (!version || !stage || !destination || process.argv.length !== 5) {
  throw new Error(
    "Usage: node scripts/finalize-signed-update.mjs <version> <stage> <destination|--verify-only>"
  );
}

const build = buildNumberForAppVersion(version);
const zip = `Baseline-${version}-arm64.zip`;
const notes = `Baseline-${version}-arm64.md`;
const prefix = `https://github.com/arshiaghaf/baseline/releases/download/v${version}/`;

function refuseOverwrite() {
  if (lstatSync(destination, { throwIfNoEntry: false })) {
    throw new Error(`Refusing to overwrite existing signed update preparation: ${destination}`);
  }
}

if (!verifyOnly) refuseOverwrite();
if (!lstatSync(stage).isDirectory()) throw new Error("Invalid staging directory");
for (const asset of ["appcast.xml", zip, notes]) {
  const file = lstatSync(path.join(stage, asset), { throwIfNoEntry: false });
  if (!file?.isFile() || file.size === 0) {
    throw new Error(`Missing or empty signed update asset: ${asset}`);
  }
}

// Use only the tracked publisher key, never the staged feed or an environment override.
const publisher = JSON.parse(
  readFileSync(new URL("../native/self-updater/publisher.json", import.meta.url), "utf8")
);
const key = createPublicKey({
  format: "jwk",
  key: {
    kty: "OKP",
    crv: "Ed25519",
    x: Buffer.from(publisher.publicKey, "base64").toString("base64url")
  }
});

function authenticate(name, bytes, length, signature) {
  if (length !== String(bytes.length)) throw new Error(`Invalid signed length for ${name}`);
  if (
    !/^[A-Za-z0-9+/]{86}==$/.test(signature) ||
    !verify(null, bytes, key, Buffer.from(signature, "base64"))
  ) {
    throw new Error(`Invalid Ed25519 signature for ${name}`);
  }
}

// Authenticate the original byte prefix through the start of Sparkle's trailer.
// No XML reserialization, unsigned suffix or extra data between the two is allowed.
const feed = readFileSync(path.join(stage, "appcast.xml"));
const boundary = feed.indexOf("<!-- sparkle-signatures:");
const trailer =
  boundary < 0
    ? null
    : /^<!-- sparkle-signatures:\nedSignature: (\S+)\nlength: (\d+)\n-->\n?$/.exec(
        feed.subarray(boundary).toString("utf8")
      );
if (!trailer) throw new Error("Invalid Sparkle signature trailer");
const body = feed.subarray(0, boundary);
authenticate("appcast.xml", body, trailer[2], trailer[1]);

const xml = new TextDecoder("utf-8", { fatal: true }).decode(body);
if (XMLValidator.validate(xml) !== true || xml.includes("<!DOCTYPE")) {
  throw new Error("Invalid signed appcast XML");
}
const { rss } = new XMLParser({ ignoreAttributes: false, parseTagValue: false }).parse(xml);
const item = rss?.channel?.item;
const link = item?.["sparkle:releaseNotesLink"];
const enclosure = item?.enclosure;
if (
  rss?.["@_xmlns:sparkle"] !== "http://www.andymatuschak.org/xml-namespaces/sparkle" ||
  item?.["sparkle:version"] !== build ||
  item["sparkle:shortVersionString"] !== version ||
  item["sparkle:hardwareRequirements"] !== "arm64" ||
  !/^15\.0(?:\.0)?$/.test(item["sparkle:minimumSystemVersion"]) ||
  link?.["#text"] !== prefix + notes ||
  enclosure?.["@_url"] !== prefix + zip
) {
  throw new Error("Signed appcast does not match this arm64 release and its download URLs");
}
authenticate(
  notes,
  readFileSync(path.join(stage, notes)),
  link["@_sparkle:length"],
  link["@_sparkle:edSignature"]
);
authenticate(
  zip,
  readFileSync(path.join(stage, zip)),
  enclosure["@_length"],
  enclosure["@_sparkle:edSignature"]
);

// Concurrent successful preparations are nonempty directories, so rename also
// fails atomically if another invocation wins after this final check.
if (!verifyOnly) {
  refuseOverwrite();
  renameSync(stage, destination);
}
