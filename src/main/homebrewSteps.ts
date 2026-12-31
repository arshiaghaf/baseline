// SPDX-FileCopyrightText: 2026 Arshia Ghaf
// SPDX-License-Identifier: GPL-3.0-only

import { randomUUID } from "node:crypto";
import {
  homebrewItemID,
  type AppRecord,
  type BaselineSnapshot,
  type HomebrewCaskIndex,
  type HomebrewFormulaIndex,
  type HomebrewStep
} from "../shared/domain";
import { homebrewCommandToken, installedCaskEntry } from "../shared/homebrewIdentity";
import { isAllowedFeedURL, isValidHomebrewToken } from "../shared/security";
import type { CommandResult } from "./commandRunner";
import { homebrewCaskItemProvesAppOwnership } from "./homebrewReconciliation";

type Pending = {
  step: HomebrewStep;
  token: string;
  kind: "cask" | "formula";
  receipt?: string;
  target?: string;
  appID?: string;
  appVersion?: string;
  appIdentifier?: string;
  fingerprint?: string;
  destinationKey?: string;
};
type Destination = { kind: "app"; app: AppRecord } | { kind: "website" | "listing"; url: string };

function website(raw?: string): Destination | undefined {
  if (!raw || !isAllowedFeedURL(raw)) return;
  const url = new URL(raw);
  if (
    url.username ||
    url.password ||
    url.port ||
    url.search ||
    url.hash ||
    /\.(pkg|dmg|zip|app|tar|gz|exe)$/iu.test(url.pathname)
  )
    return;
  return { kind: "website", url: url.href };
}

function key(destination?: Destination) {
  if (!destination) return;
  return destination.kind === "app"
    ? JSON.stringify([
        destination.app.id,
        destination.app.bundlePath,
        destination.app.providerFingerprint
      ])
    : destination.url;
}

// Only a live, unstarted operation can issue a step. Never persist destinations,
// accept renderer URLs, or interpret a command's diagnostic text as authority.
export class HomebrewSteps {
  constructor(private readonly formulaIndex: () => HomebrewFormulaIndex) {}
  private readonly pending = new Map<string, Pending>();
  get size() {
    return this.pending.size;
  }
  clear(itemID: string) {
    this.pending.delete(itemID);
  }
  dismiss(id: string) {
    for (const [itemID, entry] of this.pending) if (entry.step.id === id) this.clear(itemID);
  }

  plan(state: BaselineSnapshot, args: string[], result: CommandResult) {
    const plans = result.homebrewAction ?? result.deferredPackages;
    if (!plans || !["upgrade", "install", "uninstall"].includes(args[0]!)) return;
    const operation =
      args[0] === "upgrade" ? "update" : args[0] === "install" ? "install" : "uninstall";
    const kind = args[1] === "--cask" ? "cask" : "formula";
    for (const token of args.slice(1).filter(isValidHomebrewToken)) {
      const reason =
        plans === "unsupported-brew" ? plans : plans.find((plan) => plan.token === token)?.reason;
      if (!reason) continue;
      const items = state.homebrewItems.filter(
        (item) => item.kind === kind && homebrewCommandToken(item) === token
      );
      const item = items[0];
      if (operation !== "install" && (!item || items.length !== 1 || item.isSelf || item.pinned))
        continue;
      const itemID = operation === "install" ? homebrewItemID(kind, token) : item!.id;
      const app = state.apps.find((app) => app.id === item?.appID);
      const discovery = state.homebrewDiscoverItems.find(
        (i) => i.id === itemID && i.kind === kind && i.token === token
      );
      this.pending.set(itemID, {
        step: {
          id: randomUUID(),
          itemID,
          operation,
          name: item?.name ?? discovery?.displayName ?? token,
          reason
        },
        token,
        kind,
        receipt:
          item?.receiptVersion ?? (item?.packageInstalledVersion ?? item?.installedVersion)?.raw,
        target: item?.latestVersion?.raw ?? discovery?.version.raw,
        appID: item?.appID,
        appIdentifier: app?.bundleIdentifier,
        fingerprint: app?.providerFingerprint,
        appVersion: app?.localVersion.raw
      });
    }
  }

  private resolve(
    entry: Pending,
    state: BaselineSnapshot,
    index: HomebrewCaskIndex
  ): Destination | "changed" | "obsolete" | undefined {
    if (
      state.isRefreshing ||
      state.isHomebrewCommandLocked ||
      state.homebrewConfigurationBlocked ||
      state.homebrewCheckStatus !== "complete" ||
      state.refreshCheckFailed
    )
      return;
    const { step, kind, token } = entry;
    if (state.ignoredHomebrewItemIDs.includes(step.itemID)) return "obsolete";
    if (step.operation === "install") {
      if (
        state.homebrewItems.some(
          (item) => item.kind === kind && (item.id === step.itemID || item.token === token)
        )
      )
        return "obsolete";
      if (kind === "formula") {
        const source = this.formulaIndex().byToken[token];
        return source?.token === token && source.version.raw === entry.target
          ? listing(kind, token)
          : undefined;
      }
      const source = index.byToken[token];
      if (
        source?.token === token &&
        source.tap === "homebrew/cask" &&
        (source.fullToken === token || source.fullToken === "homebrew/cask/" + token)
      ) {
        if (entry.target && entry.target !== source.version.raw) return "obsolete";
        return website(source.homepageURL) ?? listing(kind, token);
      }
      return;
    }
    const items = state.homebrewItems.filter(
      (item) => item.kind === kind && homebrewCommandToken(item) === token
    );
    const item = items[0];
    if (
      !item ||
      items.length !== 1 ||
      item.id !== step.itemID ||
      item.isSelf ||
      item.pinned ||
      item.unverifiedPinObservation ||
      (item.receiptVersion ?? (item.packageInstalledVersion ?? item.installedVersion).raw) !==
        entry.receipt ||
      item.appID !== entry.appID
    )
      return "obsolete";
    if (kind === "formula")
      return item.isOutdated &&
        item.latestVersion?.raw === entry.target &&
        item.formulaIdentity?.tap === "homebrew/core"
        ? listing(kind, token)
        : undefined;
    const metadata = installedCaskEntry(item, index);
    if (item.appID) {
      const apps = state.apps.filter((app) => app.id === item.appID);
      const app = apps[0];
      if (
        !state.appDiscoveryComplete ||
        !app ||
        apps.length !== 1 ||
        !metadata ||
        state.ignoredIDs.includes(item.appID) ||
        entry.appIdentifier !== app.bundleIdentifier ||
        !homebrewCaskItemProvesAppOwnership(item, app, metadata, state.apps)
      )
        return;
      if (step.operation === "update") {
        if (app.localVersion.raw !== entry.appVersion) return "changed";
        if (!item.isOutdated || item.latestVersion?.raw !== entry.target) return "obsolete";
        if (app.providerFingerprint !== entry.fingerprint) return "obsolete";
        if (
          app.providerFingerprint &&
          app.canonicalBundlePath &&
          app.bundleIdentifier &&
          app.sparkleFeedURL &&
          isAllowedFeedURL(app.sparkleFeedURL)
        )
          return { kind: "app", app };
      }
    } else if (
      step.operation === "update" &&
      (!item.isOutdated || item.latestVersion?.raw !== entry.target)
    )
      return "obsolete";
    if (item.tap !== "homebrew/cask") return;
    const catalogue = index.byToken[item.token];
    const homepage =
      catalogue?.token === item.token &&
      catalogue.tap === "homebrew/cask" &&
      (catalogue.fullToken === item.token || catalogue.fullToken === "homebrew/cask/" + item.token)
        ? catalogue.homepageURL
        : undefined;
    return website(homepage ?? metadata?.homepageURL) ?? listing(kind, item.token);
  }

  project(state: BaselineSnapshot, index: HomebrewCaskIndex): HomebrewStep[] {
    const steps: HomebrewStep[] = [];
    for (const entry of this.pending.values()) {
      const destination = this.resolve(entry, state, index);
      if (destination === "obsolete") {
        this.clear(entry.step.itemID);
        continue;
      }
      const target = destination === "changed" ? undefined : destination;
      const current = key(target);
      if (current !== entry.destinationKey) {
        entry.step.id = randomUUID();
        entry.destinationKey = current;
      }
      steps.push({ ...entry.step, action: target?.kind, discrepancy: destination === "changed" });
    }
    return steps;
  }

  destination(id: string, action: string, state: BaselineSnapshot, index: HomebrewCaskIndex) {
    const entry = Array.from(this.pending.values()).find((entry) => entry.step.id === id);
    if (!entry) return;
    const destination = this.resolve(entry, state, index);
    if (
      destination &&
      typeof destination !== "string" &&
      destination.kind === action &&
      key(destination) === entry.destinationKey
    )
      return destination;
  }
}

function listing(kind: "cask" | "formula", token: string): Destination | undefined {
  if (!isValidHomebrewToken(token) || token.includes("/")) return;
  return { kind: "listing", url: "https://formulae.brew.sh/" + kind + "/" + token };
}
