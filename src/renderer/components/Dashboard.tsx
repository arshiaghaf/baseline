// SPDX-FileCopyrightText: 2026 Arshia Ghaf
// SPDX-License-Identifier: GPL-3.0-only

import { useMenuPanelHeight } from "../hooks/useMenuPanelHeight";
import { useSearchDraft } from "../hooks/useSearchDraft";
import { baseline } from "../ipc";
import React, { useEffect, useMemo, useRef, useState } from "react";
import { AppWindowMac, Beer, CheckCircle2, EyeOff, Search, Server, Settings } from "lucide-react";
import type { BaselineSnapshot, MenuTab } from "../../shared/domain";
import { deriveSections, type DerivedSections, combinedAvailableCount } from "../helpers/sections";
import type { ActionConfirmation } from "../types";
import { focusableElementsIn, suppressCompactPopoverControlFocus } from "../helpers/focus";
import { ToolbarSearch, SearchPalette } from "./Search";
import { sidebarIconStrokeWidth } from "../constants";
import {
  OperationFailures,
  OperationReportContext,
  OperationReportPreview,
  type OperationReportRequest
} from "./OperationFailures";
import { SelectedTabContent } from "./DashboardContent";
import { RefreshFeedback, RefreshControl, UpdateCheckStatus } from "./RefreshFeedback";
import { selectedTabTitle } from "../helpers/labels";
import { ActionConfirmationContext, ActionConfirmationOverlay } from "./ActionConfirmation";
import { SelfUpdateButton } from "./SelfUpdateButton";
import { dismissReleaseNotesPreviews } from "./ReleaseNotesPreview";

// Desktop search renders in a separate palette. Editing it must not rebuild
// the full inventory behind it. Keep all other fields live, including progress.
const DesktopTab = React.memo(
  function DesktopTab({
    snapshot,
    derived
  }: {
    snapshot: BaselineSnapshot;
    derived: DerivedSections;
  }) {
    return (
      <SelectedTabContent
        snapshot={snapshot}
        derived={derived}
        compact={false}
        searchActive={false}
      />
    );
  },
  (prev, next) => {
    if (prev.derived !== next.derived) return false;
    if (prev.snapshot === next.snapshot) return true;
    const keys = new Set([...Object.keys(prev.snapshot), ...Object.keys(next.snapshot)]);
    for (const key of keys as Set<keyof BaselineSnapshot>) {
      if (
        key === "searchText" ||
        key === "searchTextRequestID" ||
        key === "homebrewDiscoverItems" ||
        key === "snapshotRevision"
      )
        continue;
      if (prev.snapshot[key] !== next.snapshot[key]) return false;
    }
    return true;
  }
);

export function Dashboard({
  snapshot: backendSnapshot,
  compact,
  searchActive: controlledSearchActive,
  onOpenSettings
}: {
  snapshot: BaselineSnapshot;
  compact: boolean;
  searchActive?: boolean;
  onOpenSettings: () => void;
}) {
  const searchDraft = useSearchDraft(backendSnapshot);
  const snapshot = {
    ...backendSnapshot,
    searchText: searchDraft.text,
    homebrewDiscoverItems:
      searchDraft.text === backendSnapshot.searchText ? backendSnapshot.homebrewDiscoverItems : []
  };
  const selectedTab = snapshot.selectedTab;
  const [uncontrolledSearchActive, setUncontrolledSearchActive] = useState(
    compact && Boolean(snapshot.searchText)
  );
  const searchActive = controlledSearchActive ?? uncontrolledSearchActive;
  const setSearchActive = (active: boolean) => {
    if (!active) searchDraft.finishComposition();
    setUncontrolledSearchActive(active);
  };
  const previousSearchTextRef = useRef(backendSnapshot.searchText);
  const sectionInputs = useMemo(
    () => ({
      apps: snapshot.apps,
      updates: snapshot.updates,
      ignoredIDs: snapshot.ignoredIDs,
      recentlyUpdated: snapshot.recentlyUpdated,
      homebrewItems: snapshot.homebrewItems,
      ignoredHomebrewItemIDs: snapshot.ignoredHomebrewItemIDs,
      homebrewRecentlyUpdated: snapshot.homebrewRecentlyUpdated
    }),
    [
      snapshot.apps,
      snapshot.updates,
      snapshot.ignoredIDs,
      snapshot.recentlyUpdated,
      snapshot.homebrewItems,
      snapshot.ignoredHomebrewItemIDs,
      snapshot.homebrewRecentlyUpdated
    ]
  );
  const sidebarDerived = useMemo(
    () => deriveSections({ ...sectionInputs, searchText: "" }, compact ? "menuPanel" : "desktop"),
    [sectionInputs, compact]
  );
  const searchDerived = useMemo(
    () =>
      searchActive && snapshot.searchText.trim()
        ? deriveSections({ ...sectionInputs, searchText: snapshot.searchText })
        : sidebarDerived,
    [sectionInputs, snapshot.searchText, searchActive, sidebarDerived]
  );
  const derived = compact && searchActive ? searchDerived : sidebarDerived;
  const [actionConfirmation, setActionConfirmation] = useState<ActionConfirmation>();
  const [reportRequest, setReportRequest] = useState<OperationReportRequest>();
  const activeReport =
    reportRequest &&
    snapshot.operationFailures?.some(
      (failure) =>
        failure.id === reportRequest.failureID &&
        (snapshot.operationFailureDetails?.[failure.id]?.attemptID ?? failure.occurredAt) ===
          reportRequest.attemptID
    )
      ? reportRequest
      : undefined;
  const blockingModal = Boolean(actionConfirmation || activeReport);
  const reportReturnFocusRef = useRef<HTMLElement | null>(null);
  useEffect(() => {
    if (reportRequest && !activeReport) setReportRequest(undefined);
    if (activeReport || !reportReturnFocusRef.current) return;
    const previous = reportReturnFocusRef.current;
    reportReturnFocusRef.current = null;
    if (
      previous.isConnected &&
      !previous.matches(":disabled") &&
      !previous.closest("[inert], [aria-hidden='true']")
    )
      previous.focus();
    else
      (
        searchButtonRef.current ??
        (actionSurfaceRef.current ? focusableElementsIn(actionSurfaceRef.current)[0] : undefined)
      )?.focus();
  }, [activeReport, reportRequest]);
  useEffect(() => {
    dismissReleaseNotesPreviews();
  }, [selectedTab, searchActive, actionConfirmation, activeReport]);
  const actionSurfaceRef = useRef<HTMLDivElement>(null);
  const keyboardFocusRef = useRef(false);
  const lastKeyboardControlRef = useRef<HTMLElement | null>(null);
  const compactShellRef = useRef<HTMLElement>(null);
  useMenuPanelHeight(compact, compactShellRef);
  const searchButtonRef = useRef<HTMLButtonElement>(null);
  const searchPaletteReturnFocusRef = useRef<HTMLElement | null>(null);
  const confirmationReturnFocusRef = useRef<HTMLElement | null>(null);
  const confirmationOpenRef = useRef(false);
  const shouldRestoreSearchPaletteFocusRef = useRef(false);

  const openSearchPalette = () => {
    if (blockingModal) return;
    const activeElement = document.activeElement;
    searchPaletteReturnFocusRef.current =
      activeElement instanceof HTMLElement && activeElement !== document.body
        ? activeElement
        : searchButtonRef.current;
    setSearchActive(true);
  };
  const closeSearchPalette = () => {
    shouldRestoreSearchPaletteFocusRef.current = true;
    setSearchActive(false);
  };
  const toggleSearchPalette = () => {
    if (searchActive) {
      closeSearchPalette();
      return;
    }
    openSearchPalette();
  };

  useEffect(() => {
    if (!compact || controlledSearchActive !== undefined) {
      return;
    }
    const previousSearchText = previousSearchTextRef.current;
    previousSearchTextRef.current = backendSnapshot.searchText;
    // A delayed echo from a locally typed query must not undo the user's
    // explicit close. A new query from the other window may still reveal search.
    if (
      !previousSearchText.trim() &&
      backendSnapshot.searchText.trim() &&
      !searchDraft.isOwnRequestID(backendSnapshot.searchTextRequestID)
    ) {
      setSearchActive(true);
    }
  }, [
    compact,
    controlledSearchActive,
    backendSnapshot.searchText,
    backendSnapshot.searchTextRequestID
  ]);

  useEffect(() => {
    if (compact) {
      return undefined;
    }

    const handleKeyDown = (event: KeyboardEvent) => {
      const key = event.key.toLowerCase();
      if (event.metaKey && (key === "f" || key === "k")) {
        event.preventDefault();
        if (blockingModal) return;
        if (!searchActive) {
          const activeElement = document.activeElement;
          searchPaletteReturnFocusRef.current =
            activeElement instanceof HTMLElement && activeElement !== document.body
              ? activeElement
              : searchButtonRef.current;
        }
        setSearchActive(true);
      }
    };

    document.addEventListener("keydown", handleKeyDown);
    return () => document.removeEventListener("keydown", handleKeyDown);
  }, [compact, searchActive, blockingModal]);

  useEffect(() => {
    const previous = lastKeyboardControlRef.current;
    const surface = actionSurfaceRef.current;
    if (!previous || !surface || surface.hasAttribute("inert")) return;
    if (
      previous.isConnected &&
      previous.tabIndex >= 0 &&
      !previous.matches(":disabled") &&
      !previous.closest("[hidden], [inert], [aria-hidden='true']")
    )
      return;
    const active = document.activeElement;
    if (active !== document.body && active !== previous) return;
    // Recover after confirmation cleanup and the inert update above. Snapshots
    // can remove a row or leave its focused control mounted but disabled.
    const scope = surface.querySelector<HTMLElement>("[aria-modal='true']") ?? surface;
    focusableElementsIn(scope)[0]?.focus();
  }, [snapshot, actionConfirmation, searchActive]);

  useEffect(() => {
    if (compact || searchActive || !shouldRestoreSearchPaletteFocusRef.current) {
      return;
    }

    shouldRestoreSearchPaletteFocusRef.current = false;
    const focusTarget = searchPaletteReturnFocusRef.current ?? searchButtonRef.current;
    searchPaletteReturnFocusRef.current = null;
    if (
      focusTarget?.isConnected &&
      focusTarget.tabIndex >= 0 &&
      !focusTarget.matches(":disabled, [aria-disabled='true']") &&
      !focusTarget.closest("[hidden], [inert], [aria-hidden='true']")
    ) {
      focusTarget.focus();
    }
    if (document.activeElement !== focusTarget) searchButtonRef.current?.focus();
  }, [compact, searchActive]);

  const confirmAction = () => {
    if (!actionConfirmation) {
      return;
    }
    const confirmation = actionConfirmation;
    confirmationOpenRef.current = false;
    setActionConfirmation(undefined);
    if (confirmation.type === "install") {
      void baseline.installHomebrewItem(confirmation.item);
      return;
    }
    setSearchActive(false);
    void baseline.uninstallHomebrewItem(confirmation.item.id);
  };
  const requestActionConfirmation = React.useCallback(
    (confirmation: ActionConfirmation) => {
      if (blockingModal) return;
      confirmationOpenRef.current = true;
      const activeElement = document.activeElement;
      confirmationReturnFocusRef.current =
        activeElement instanceof HTMLElement && activeElement !== document.body
          ? activeElement
          : null;
      setActionConfirmation(confirmation);
    },
    [blockingModal]
  );

  let shell: React.ReactNode;
  if (compact) {
    shell = (
      <main
        ref={compactShellRef}
        className="app-shell compact"
        onMouseDownCapture={(event) =>
          suppressCompactPopoverControlFocus(event.target, compactShellRef.current, event)
        }
      >
        <header className="popover-titlebar">
          <div className="popover-title">
            <h1>Baseline</h1>
          </div>
          <div className="topbar-actions">
            <ToolbarSearch
              searchDraft={searchDraft}
              open={searchActive}
              onToggle={() => setSearchActive(!searchActive)}
              onClose={() => {
                if (!confirmationOpenRef.current) setSearchActive(false);
              }}
            />
            <UpdateCheckStatus snapshot={snapshot} />
            <RefreshControl snapshot={snapshot} />
            <button
              className="toolbar-button"
              onClick={() => {
                setSearchActive(false);
                onOpenSettings();
              }}
              title="Settings"
            >
              <Settings size={16} />
            </button>
          </div>
        </header>
        <div className="compact-feedback">
          <div className="compact-feedback-body">
            <RefreshFeedback snapshot={snapshot} />
            <OperationFailures snapshot={snapshot} />
          </div>
        </div>
        <section
          className="content single"
          onClick={(event) => {
            // Search results belong to the open tray search, alongside its toolbar field.
            if (searchActive && snapshot.searchText.trim()) event.stopPropagation();
          }}
        >
          <div className="compact-panel-body">
            <SelectedTabContent
              snapshot={snapshot}
              derived={derived}
              compact={compact}
              searchActive={searchActive}
            />
          </div>
        </section>
      </main>
    );
  } else {
    const title = selectedTabTitle(selectedTab);
    shell = (
      <main className="app-shell">
        <Sidebar
          snapshot={snapshot}
          derived={sidebarDerived}
          route="main"
          searchButtonRef={searchButtonRef}
          onSelectSearch={() => {
            window.location.hash = "/main";
            toggleSearchPalette();
          }}
          onDismissSearch={() => setSearchActive(false)}
          onNavigate={() => setSearchActive(false)}
        />
        <section className="workspace">
          <header className="topbar dashboard-topbar">
            <div className="dashboard-topbar-inner">
              <div>
                <h1>{title}</h1>
              </div>
              <div className="topbar-actions">
                {snapshot.selfUpdate?.available && snapshot.selfUpdate.releaseURL ? (
                  <SelfUpdateToolbarButton />
                ) : null}
                <UpdateCheckStatus snapshot={snapshot} />
                <RefreshControl snapshot={snapshot} />
              </div>
            </div>
          </header>

          <section className="content">
            <RefreshFeedback snapshot={snapshot} />
            <OperationFailures snapshot={snapshot} />
            <DesktopTab snapshot={backendSnapshot} derived={sidebarDerived} />
          </section>
        </section>
      </main>
    );
  }

  return (
    <OperationReportContext.Provider
      value={(request) => {
        if (blockingModal || (!compact && searchActive)) return;
        reportReturnFocusRef.current = request.returnFocusElement;
        setReportRequest(request);
      }}
    >
      <ActionConfirmationContext.Provider value={requestActionConfirmation}>
        <div
          ref={actionSurfaceRef}
          onKeyDownCapture={() => {
            keyboardFocusRef.current = true;
          }}
          onMouseDownCapture={() => {
            keyboardFocusRef.current = false;
            lastKeyboardControlRef.current = null;
          }}
          onFocusCapture={(event) => {
            if (keyboardFocusRef.current && event.target instanceof HTMLElement)
              lastKeyboardControlRef.current = event.target;
          }}
          className={blockingModal ? "action-surface action-surface-disabled" : "action-surface"}
          aria-hidden={blockingModal ? true : undefined}
          inert={blockingModal}
        >
          <div
            inert={!compact && searchActive}
            className="app-content-surface"
            aria-hidden={!compact && searchActive ? true : undefined}
          >
            {shell}
          </div>
          {!compact && searchActive && !blockingModal && (
            <SearchPalette
              searchDraft={searchDraft}
              snapshot={snapshot}
              derived={searchDerived}
              onClose={closeSearchPalette}
            />
          )}
        </div>
        {activeReport && (
          <OperationReportPreview
            report={activeReport.report}
            restoreFocus={false}
            onClose={() =>
              setReportRequest((current) => (current === activeReport ? undefined : current))
            }
          />
        )}
        {actionConfirmation && (
          <ActionConfirmationOverlay
            confirmation={actionConfirmation}
            onCancel={() => {
              confirmationOpenRef.current = false;
              setActionConfirmation(undefined);
            }}
            onConfirm={confirmAction}
            returnFocusElement={confirmationReturnFocusRef.current}
          />
        )}
      </ActionConfirmationContext.Provider>
    </OperationReportContext.Provider>
  );
}

export function Sidebar({
  snapshot,
  derived,
  route,
  searchButtonRef,
  onSelectSearch,
  onDismissSearch,
  onNavigate
}: {
  snapshot: BaselineSnapshot;
  derived: DerivedSections;
  route: "main" | "settings";
  searchButtonRef?: React.RefObject<HTMLButtonElement | null>;
  onSelectSearch?: () => void;
  onDismissSearch?: () => void;
  onNavigate?: () => void;
}) {
  const selectTab = (tab: MenuTab) => {
    onNavigate?.();
    window.location.hash = "/main";
    void baseline.setSelectedTab(tab);
  };
  const dismissSearchFromSidebarMouseDown = (event: React.MouseEvent<HTMLElement>) => {
    const target = event.target;
    if (target instanceof Element && target.closest("[data-search-toggle='true']")) {
      return;
    }
    onDismissSearch?.();
  };

  return (
    <aside className="sidebar" onMouseDownCapture={dismissSearchFromSidebarMouseDown}>
      <nav className="source-list">
        <button data-search-toggle="true" onClick={onSelectSearch} ref={searchButtonRef}>
          <Search size={16} strokeWidth={sidebarIconStrokeWidth} />
          <span>Search</span>
        </button>
      </nav>
      <nav className="source-list">
        <button
          className={route === "main" && snapshot.selectedTab === "all" ? "selected" : ""}
          onClick={() => selectTab("all")}
        >
          <Server size={16} strokeWidth={sidebarIconStrokeWidth} />
          <span>All</span>
          <SidebarBadge count={combinedAvailableCount(derived)} />
        </button>
        <button
          className={route === "main" && snapshot.selectedTab === "apps" ? "selected" : ""}
          onClick={() => selectTab("apps")}
        >
          <AppWindowMac size={16} strokeWidth={sidebarIconStrokeWidth} />
          <span>Apps</span>
          <SidebarBadge count={derived.availableApps.length} />
        </button>
        <button
          className={route === "main" && snapshot.selectedTab === "homebrew" ? "selected" : ""}
          onClick={() => selectTab("homebrew")}
        >
          <Beer size={16} strokeWidth={sidebarIconStrokeWidth} />
          <span>Homebrew</span>
          <SidebarBadge count={derived.allHomebrewOutdated.length} />
        </button>
      </nav>
      <nav className="source-list">
        <button
          className={route === "main" && snapshot.selectedTab === "installed" ? "selected" : ""}
          onClick={() => selectTab("installed")}
        >
          <CheckCircle2 size={16} strokeWidth={sidebarIconStrokeWidth} />
          <span>Installed</span>
        </button>
        <button
          className={route === "main" && snapshot.selectedTab === "ignored" ? "selected" : ""}
          onClick={() => selectTab("ignored")}
        >
          <EyeOff size={16} strokeWidth={sidebarIconStrokeWidth} />
          <span>Ignored</span>
        </button>
      </nav>
      <div className="sidebar-footer">
        <button
          className={route === "settings" ? "selected" : ""}
          onClick={() => {
            onNavigate?.();
            void baseline.showSettings();
          }}
        >
          <Settings size={16} strokeWidth={sidebarIconStrokeWidth} />
          <span>Settings</span>
        </button>
      </div>
    </aside>
  );
}

export function SidebarBadge({ count }: { count: number }) {
  return count > 0 ? <strong>{count}</strong> : null;
}

export function SelfUpdateToolbarButton() {
  return <SelfUpdateButton toolbar />;
}
