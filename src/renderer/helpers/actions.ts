// SPDX-FileCopyrightText: 2026 Arshia Ghaf
// SPDX-License-Identifier: GPL-3.0-only

import type { CollapsibleSectionKind } from "../../shared/ipc";
import { baseline } from "../ipc";
import type { HomebrewManagedItem } from "../../shared/domain";

export function performHomebrewUpdateAllForItems(items: Pick<HomebrewManagedItem, "id">[]): void {
  void baseline.performHomebrewUpdateAll(items.map((item) => item.id));
}

export function toggleCollapsedSection(kind: CollapsibleSectionKind, sectionID: string): void {
  void baseline.toggleCollapsedSection(kind, sectionID);
}
