// SPDX-FileCopyrightText: 2026 Arshia Ghaf
// SPDX-License-Identifier: GPL-3.0-only

import type { AppRecord, HomebrewManagedItem, UpdateRecord } from "./domain";

export function homebrewItemHasAppRepresentation(
  item: Pick<HomebrewManagedItem, "kind" | "appID">,
  apps: readonly AppRecord[] | ReadonlySet<string>
): boolean {
  if (!isCask(item.kind) || !item.appID) return false;
  return "has" in apps ? apps.has(item.appID) : apps.some((app) => app.id === item.appID);
}

export function isCask(kind: string): boolean {
  return kind.toLowerCase() === "cask";
}

/** Index once for batch lookups, preserving the first match of a single token lookup. */
export function indexHomebrewCasksByToken(
  items: readonly HomebrewManagedItem[]
): ReadonlyMap<string, HomebrewManagedItem> {
  const byToken = new Map<string, HomebrewManagedItem>();
  for (const item of items) {
    if (item.kind !== "cask") continue;
    const token = item.token.toLowerCase();
    if (!byToken.has(token)) byToken.set(token, item);
  }
  return byToken;
}

/** Resolve the installed cask selected by the app update, never a sibling app link. */
export function homebrewItemForAppUpdate(
  update: UpdateRecord | undefined,
  items: readonly HomebrewManagedItem[] | ReadonlyMap<string, HomebrewManagedItem>
): HomebrewManagedItem | undefined {
  if (update?.source !== "homebrew" || !update.homebrewToken) return undefined;
  const token = update.homebrewToken.toLowerCase();
  if ("get" in items) return items.get(token);
  return items.find((item) => item.kind === "cask" && item.token.toLowerCase() === token);
}
