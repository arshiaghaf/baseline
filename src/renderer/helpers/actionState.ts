// SPDX-FileCopyrightText: 2026 Arshia Ghaf
// SPDX-License-Identifier: GPL-3.0-only

import { useMemo } from "react";
import type {
  AppRecord,
  BaselineSnapshot,
  HomebrewManagedItem,
  UpdateRecord
} from "../../shared/domain";
import { homebrewItemForAppUpdate } from "../../shared/homebrewAppLinking";
import type { ActionState } from "../types";
import { uninstallableHomebrewItemForApp } from "./sections";

export type AppControlState = {
  update?: UpdateRecord;
  isIgnored: boolean;
  uninstallableItem?: HomebrewManagedItem;
  isUninstalling: boolean;
  actionState: ActionState;
  waitingForAdmin: boolean;
  isUpdating: boolean;
  homebrewUninstallBlocked: boolean;
  isHomebrewUpdatePinned: boolean;
};

export function useAppControlState(app: AppRecord, snapshot: BaselineSnapshot): AppControlState {
  const { updates, homebrewItems } = snapshot;
  // Progress deltas retain the inventory arrays. Resolve targets once, but always
  // read the current progress, locks and prompt ownership below.
  const { update, selectedItem, uninstallableItem } = useMemo(() => {
    const update = updates.find((candidate) => candidate.appID === app.id);
    return {
      update,
      selectedItem: homebrewItemForAppUpdate(update, homebrewItems),
      uninstallableItem: uninstallableHomebrewItemForApp(app, { homebrewItems })
    };
  }, [app, updates, homebrewItems]);
  const isHomebrewUpdatePinned = Boolean(selectedItem?.pinned);
  const isIgnored = snapshot.ignoredIDs.includes(app.id);
  const waitingForAdmin =
    isWaitingForAdmin(snapshot, { appID: app.id, itemID: selectedItem?.id }) ||
    isWaitingForAdmin(snapshot, { itemID: uninstallableItem?.id });
  const isUninstalling = uninstallableItem
    ? snapshot.homebrewUninstallingItemIDs.includes(uninstallableItem.id)
    : false;
  const { state: actionState, isUpdating } = appUpdateActionState(
    app,
    snapshot,
    selectedItem,
    waitingForAdmin
  );
  const homebrewCommandActive = isHomebrewCommandActive(snapshot);
  const homebrewUninstallBlocked = Boolean(
    uninstallableItem &&
    (snapshot.homebrewConfigurationBlocked || homebrewCommandActive) &&
    !isUninstalling
  );
  return {
    update,
    isIgnored,
    uninstallableItem,
    isUninstalling,
    actionState,
    waitingForAdmin,
    isUpdating,
    homebrewUninstallBlocked,
    isHomebrewUpdatePinned
  };
}

export type HomebrewControlState = {
  isUpdating: boolean;
  isUninstalling: boolean;
  isIgnored: boolean;
  updateState: ActionState;
  waitingForAdmin: boolean;
  homebrewUninstallBlocked: boolean;
};

export function homebrewControlState(
  item: HomebrewManagedItem,
  snapshot: BaselineSnapshot
): HomebrewControlState {
  const isUpdating = snapshot.homebrewUpdatingItemIDs.includes(item.id);
  const queued = snapshot.homebrewQueuedItemIDs.includes(item.id);
  const isUninstalling = snapshot.homebrewUninstallingItemIDs.includes(item.id);
  const isIgnored = snapshot.ignoredHomebrewItemIDs.includes(item.id);
  const failed = snapshot.homebrewBatchFailedItemIDs.includes(item.id);
  const done = snapshot.homebrewUpdatedPendingRefreshItemIDs.includes(item.id);
  const progress = snapshot.homebrewBatchProgressByItemID[item.id];
  const waitingForAdmin = isWaitingForAdmin(snapshot, { itemID: item.id });
  const homebrewUninstallBlocked =
    (snapshot.homebrewConfigurationBlocked || isHomebrewCommandActive(snapshot)) && !isUninstalling;
  return {
    isUpdating,
    isUninstalling,
    isIgnored,
    waitingForAdmin,
    updateState: actionStateFromFlags({
      failed,
      queued,
      updating: isUpdating,
      progress,
      waitingForAdmin,
      done
    }),
    homebrewUninstallBlocked
  };
}

export function actionStateFromFlags({
  failed,
  queued = false,
  updating,
  progress,
  waitingForAdmin = false,
  done
}: {
  failed: boolean;
  queued?: boolean;
  updating: boolean;
  progress?: number;
  waitingForAdmin?: boolean;
  done: boolean;
}): ActionState {
  if (failed) {
    return { type: "failed" };
  }
  if (done) {
    return { type: "done" };
  }
  if (queued) {
    return { type: "queued" };
  }
  if (updating) {
    return {
      type: "updating",
      ...(progress === undefined ? {} : { progress }),
      ...(waitingForAdmin ? { waitingForAdmin: true } : {})
    };
  }
  return { type: "ready" };
}

export function isHomebrewCommandActive(snapshot: BaselineSnapshot): boolean {
  return (
    snapshot.isHomebrewCommandLocked ||
    snapshot.isRunningHomebrewMaintenance ||
    snapshot.homebrewUpdatingItemIDs.length > 0 ||
    snapshot.homebrewUninstallingItemIDs.length > 0 ||
    snapshot.homebrewDiscoverInstallingItemIDs.length > 0
  );
}

export function actionStateLabel(state: Exclude<ActionState, { type: "ready" }>): string {
  if (state.type === "updating") {
    return state.waitingForAdmin ? "Waiting for admin password" : "Updating";
  }
  if (state.type === "queued") {
    return "Queued";
  }
  if (state.type === "done") {
    return "Updated";
  }
  return "Update failed";
}

function appUpdateActionState(
  app: AppRecord,
  snapshot: BaselineSnapshot,
  matchedHomebrewItem: HomebrewManagedItem | undefined,
  waitingForAdmin: boolean
): { state: ActionState; isUpdating: boolean } {
  const isUpdating =
    snapshot.appUpdatingIDs.includes(app.id) ||
    Boolean(
      matchedHomebrewItem && snapshot.homebrewUpdatingItemIDs.includes(matchedHomebrewItem.id)
    );
  const queued = Boolean(
    matchedHomebrewItem && snapshot.homebrewQueuedItemIDs.includes(matchedHomebrewItem.id)
  );
  const progress =
    snapshot.homebrewFallbackProgressByAppID[app.id] ??
    (matchedHomebrewItem
      ? snapshot.homebrewBatchProgressByItemID[matchedHomebrewItem.id]
      : undefined);
  const failed =
    snapshot.homebrewFallbackFailedAppIDs.includes(app.id) ||
    Boolean(
      matchedHomebrewItem && snapshot.homebrewBatchFailedItemIDs.includes(matchedHomebrewItem.id)
    );
  const done =
    snapshot.appUpdatedPendingRefreshIDs.includes(app.id) ||
    Boolean(
      matchedHomebrewItem &&
      snapshot.homebrewUpdatedPendingRefreshItemIDs.includes(matchedHomebrewItem.id)
    );

  return {
    isUpdating,
    state: actionStateFromFlags({
      failed,
      queued,
      updating: isUpdating,
      progress,
      waitingForAdmin,
      done
    })
  };
}

export function isWaitingForAdmin(
  snapshot: BaselineSnapshot,
  target: { itemID?: string; appID?: string }
): boolean {
  const operation = snapshot.homebrewOperation;
  return Boolean(
    operation?.phase === "waiting" &&
    operation.waitingPromptID &&
    ((target.itemID && operation.itemIDs.includes(target.itemID)) ||
      (target.appID && operation.appIDs.includes(target.appID)))
  );
}

export function homebrewBatchActionState(
  items: Pick<HomebrewManagedItem, "id">[],
  snapshot: BaselineSnapshot
): ActionState {
  return items.length > 0 &&
    items.every((item) => snapshot.homebrewUpdatedPendingRefreshItemIDs.includes(item.id))
    ? { type: "done" }
    : { type: "ready" };
}
