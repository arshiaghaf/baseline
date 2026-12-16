// SPDX-FileCopyrightText: 2026 Arshia Ghaf
// SPDX-License-Identifier: GPL-3.0-only

import { Welcome } from "./components/Welcome";
import { PermissionGuide } from "./components/PermissionGuide";
import { baseline } from "./ipc";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import type { BaselineSnapshot } from "../shared/domain";
import { applySnapshotProgress } from "../shared/domain";
import "./styles.css";
import type { Route } from "./types";
import { SettingsView } from "./components/SettingsView";
import { Dashboard } from "./components/Dashboard";

export function App() {
  const [snapshot, setSnapshot] = useState<BaselineSnapshot>();
  const [loadFailed, setLoadFailed] = useState(false);
  const retry = useRef<() => void>(() => {});
  const [route, setRoute] = useState<Route>(currentRoute());
  const isPermissionGuide = route === "permission-guide";
  const [welcomeOpen, setWelcomeOpen] = useState<boolean>();
  const focusAfterWelcome = useRef(false);

  useEffect(() => {
    if (isPermissionGuide) return;
    let current: BaselineSnapshot | undefined;
    let retryTimer: number | undefined;
    let retryDelay = 1000;
    let disposed = false;
    let resyncing = false;
    let missingRevision = 0;
    const caughtUp = () => current && (current.snapshotRevision ?? 0) >= missingRevision;
    const receiveSnapshot = (next: BaselineSnapshot) => {
      if (
        disposed ||
        (next.snapshotRevision !== undefined &&
          current?.snapshotRevision !== undefined &&
          next.snapshotRevision < current.snapshotRevision)
      )
        return;
      current = next;
      if (caughtUp()) {
        window.clearTimeout(retryTimer);
        retryTimer = undefined;
        retryDelay = 1000;
      }
      setLoadFailed(false);
      setSnapshot(next);
      // Keep the surface mounted until the preference write resolves, even when
      // the store publishes its optimistic snapshot before persistence finishes.
      setWelcomeOpen((current) => current ?? next.welcomeDismissed === false);
    };
    const resync = () => {
      if (resyncing || disposed || retryTimer !== undefined) return;
      resyncing = true;
      const requestedRevision = missingRevision;
      setLoadFailed(false);
      void baseline
        .getSnapshot()
        .then(receiveSnapshot)
        .catch(() => {
          if (!disposed && !current) setLoadFailed(true);
        })
        .finally(() => {
          resyncing = false;
          if (disposed || caughtUp()) return;
          if (missingRevision > requestedRevision) {
            resync();
          } else if (current) {
            // A missed delta may be the last event. Recover without unmounting
            // the dashboard or interrupting a confirmation dialog.
            retryTimer = window.setTimeout(() => {
              retryTimer = undefined;
              resync();
            }, retryDelay);
            retryDelay = Math.min(retryDelay * 2, 30000);
          }
        });
    };
    retry.current = resync;
    const unsubscribeSnapshot = baseline.onSnapshotChanged(receiveSnapshot);
    const unsubscribeProgress = baseline.onSnapshotProgress((event) => {
      const result = current && applySnapshotProgress(current, event);
      if (!result || result.needsResync) {
        missingRevision = Math.max(missingRevision, event.revision);
        resync();
        return;
      }
      if (result.snapshot !== current) receiveSnapshot(result.snapshot);
    });
    resync();
    return () => {
      disposed = true;
      window.clearTimeout(retryTimer);
      unsubscribeSnapshot();
      unsubscribeProgress();
    };
  }, [isPermissionGuide]);

  useEffect(() => {
    const onHashChange = () => setRoute(currentRoute());
    window.addEventListener("hashchange", onHashChange);
    return () => window.removeEventListener("hashchange", onHashChange);
  }, []);

  useLayoutEffect(() => {
    if (welcomeOpen || !focusAfterWelcome.current) return;
    focusAfterWelcome.current = false;
    const title = document.querySelector<HTMLElement>(".topbar h1");
    title?.setAttribute("tabindex", "-1");
    title?.focus();
  }, [welcomeOpen]);

  if (isPermissionGuide) return <PermissionGuide />;

  if (!snapshot) {
    return (
      <main className="snapshot-loading">
        {loadFailed ? (
          <>
            <span role="alert">Couldn’t load Baseline.</span>
            <button className="ghost-button" onClick={() => retry.current()}>
              Try again
            </button>
          </>
        ) : (
          <span role="status">Loading Baseline…</span>
        )}
      </main>
    );
  }

  if (route === "settings") {
    return <SettingsView snapshot={snapshot} />;
  }

  if (route === "main" && welcomeOpen) {
    return (
      <Welcome
        onClose={() => {
          focusAfterWelcome.current = true;
          setWelcomeOpen(false);
        }}
      />
    );
  }

  return (
    <Dashboard
      snapshot={snapshot}
      compact={route === "menubar"}
      onOpenSettings={() => {
        void baseline.showSettings();
      }}
    />
  );
}

function currentRoute(): Route {
  const raw = window.location.hash.replace(/^#\/?/u, "");
  if (raw === "menubar" || raw === "settings" || raw === "permission-guide") {
    return raw;
  }
  return "main";
}

const root = document.getElementById("root");

if (root) {
  createRoot(root).render(<App />);
}

export { Dashboard } from "./components/Dashboard";

export { OperationFailures } from "./components/OperationFailures";

export { AppRow, DiscoverRow, HomebrewRow } from "./components/ItemViews";

export { HomebrewSection } from "./components/DashboardContent";

export { UpdateActionButton } from "./components/CommonControls";

export { SettingsView } from "./components/SettingsView";

export { ActionConfirmationContext } from "./components/ActionConfirmation";

export { actionStateFromFlags } from "./helpers/actionState";

export { uninstallableHomebrewItemForApp } from "./helpers/sections";

export type { ActionConfirmation, ActionState } from "./types";
