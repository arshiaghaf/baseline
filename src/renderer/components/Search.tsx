// SPDX-FileCopyrightText: 2026 Arshia Ghaf
// SPDX-License-Identifier: GPL-3.0-only

import type { SearchDraft } from "../hooks/useSearchDraft";
import React, { useEffect, useEffectEvent, useId, useRef } from "react";
import { Search, X } from "lucide-react";
import { toolbarIconStrokeWidth } from "../constants";
import type { DashboardViewData } from "../types";
import { hasOpenNestedMenu, trapFocusWithin } from "../helpers/focus";
import { NextStep } from "./OperationFailures";
import { DiscoverRow, AppRow, HomebrewRow } from "./ItemViews";

export function ToolbarSearch({
  open,
  onToggle,
  onClose,
  searchDraft
}: {
  open: boolean;
  onToggle: () => void;
  onClose: () => void;
  searchDraft: SearchDraft;
}) {
  const fieldID = useId();
  const rootRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const toggleRef = useRef<HTMLButtonElement>(null);
  const dismissSearch = useEffectEvent(() => onClose());

  useEffect(() => {
    if (open) {
      inputRef.current?.focus();
      inputRef.current?.select();
    }
  }, [open]);

  useEffect(() => {
    if (!open) {
      return undefined;
    }

    let dismissTimer: number | undefined;
    const handleClick = (event: MouseEvent) => {
      const target = event.target;
      if (target instanceof Node && !rootRef.current?.contains(target)) {
        window.clearTimeout(dismissTimer);
        dismissTimer = window.setTimeout(() => dismissSearch(), 0);
      }
    };

    document.addEventListener("click", handleClick);
    return () => {
      document.removeEventListener("click", handleClick);
      // Do not let a deferred outside click dismiss a subsequent opening.
      window.clearTimeout(dismissTimer);
    };
  }, [open]);

  const clearSearch = () => {
    searchDraft.change("");
    inputRef.current?.focus();
  };

  return (
    <div
      ref={rootRef}
      className={open ? "toolbar-search open" : "toolbar-search"}
      onClick={(event) => event.stopPropagation()}
      onKeyDown={(event) => {
        if (
          !open ||
          event.key !== "Escape" ||
          event.nativeEvent.isComposing ||
          event.defaultPrevented ||
          event.currentTarget.closest("[inert]") ||
          hasOpenNestedMenu(event.currentTarget.closest(".app-shell"))
        )
          return;
        event.preventDefault();
        event.stopPropagation();
        onClose();
        toggleRef.current?.focus();
      }}
    >
      <div id={fieldID} className="toolbar-search-field" inert={!open} aria-hidden={!open}>
        <input
          ref={inputRef}
          value={searchDraft.text}
          onChange={(event) => searchDraft.change(event.currentTarget.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter" && searchDraft.error && !event.nativeEvent.isComposing)
              searchDraft.retry();
          }}
          onCompositionStart={searchDraft.compositionStart}
          onCompositionEnd={(event) => searchDraft.compositionEnd(event.currentTarget.value)}
          placeholder="Search"
          tabIndex={open ? 0 : -1}
          aria-label="Search"
        />
        {searchDraft.error && (
          <span role="alert">Could not update search. Press Enter to try again.</span>
        )}
        {searchDraft.text ? (
          <button
            className="search-clear-button"
            onClick={clearSearch}
            onMouseDown={(event) => event.preventDefault()}
            title="Clear Search"
            aria-label="Clear Search"
            tabIndex={open ? 0 : -1}
          >
            <X size={12} />
          </button>
        ) : null}
      </div>
      <button
        ref={toggleRef}
        className="toolbar-button"
        onClick={onToggle}
        aria-expanded={open}
        aria-controls={fieldID}
        title={open ? "Close Search" : "Search"}
      >
        <Search size={16} strokeWidth={toolbarIconStrokeWidth} />
      </button>
    </div>
  );
}

export function SearchPalette({
  snapshot,
  derived,
  onClose,
  searchDraft
}: DashboardViewData & { searchDraft: SearchDraft; onClose: () => void }) {
  const dialogRef = useRef<HTMLElement>(null);
  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.isComposing) return;
      if (event.key === "Escape") {
        if (hasOpenNestedMenu(dialogRef.current)) {
          return;
        }
        event.preventDefault();
        onClose();
        return;
      }
      if (event.key === "Tab") {
        trapFocusWithin(event, dialogRef.current, true);
      }
    };

    window.addEventListener("keydown", handleKeyDown, true);
    return () => window.removeEventListener("keydown", handleKeyDown, true);
  }, [onClose]);

  return (
    <div className="search-palette-layer">
      <div className="search-palette-backdrop" aria-hidden="true" onMouseDown={() => onClose()} />
      <div
        className="search-palette-workspace"
        onMouseDown={(event) => {
          if (event.target === event.currentTarget) {
            onClose();
          }
        }}
      >
        <section
          ref={dialogRef}
          className="search-palette"
          role="dialog"
          aria-modal="true"
          aria-label="Search"
          tabIndex={-1}
        >
          <SearchField searchDraft={searchDraft} autoFocus />
          {snapshot.homebrewSteps?.length ? (
            <section className="operation-failures" aria-label="Next steps">
              {snapshot.homebrewSteps.map((step) => (
                <NextStep
                  key={step.id}
                  step={step}
                  busy={snapshot.isRefreshing || snapshot.isHomebrewCommandLocked}
                />
              ))}
            </section>
          ) : null}
          {snapshot.searchText.trim() ? (
            <SearchPaletteResults snapshot={snapshot} derived={derived} />
          ) : (
            <p className="search-palette-empty">Search Homebrew for apps, packages, and tools.</p>
          )}
        </section>
      </div>
    </div>
  );
}

export function SearchField({
  autoFocus = false,
  searchDraft
}: {
  autoFocus?: boolean;
  searchDraft: SearchDraft;
}) {
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!autoFocus) {
      return;
    }
    const input = inputRef.current;
    if (!input) {
      return;
    }
    input.focus();
    const caretPosition = input.value.length;
    input.setSelectionRange(caretPosition, caretPosition);
  }, [autoFocus]);

  const clearSearch = () => {
    searchDraft.change("");
    inputRef.current?.focus();
  };

  return (
    <div className="search-box search-palette-field">
      <Search size={15} strokeWidth={toolbarIconStrokeWidth} />
      <input
        ref={inputRef}
        value={searchDraft.text}
        onChange={(event) => searchDraft.change(event.currentTarget.value)}
        onKeyDown={(event) => {
          if (event.key === "Enter" && searchDraft.error && !event.nativeEvent.isComposing)
            searchDraft.retry();
        }}
        onCompositionStart={searchDraft.compositionStart}
        onCompositionEnd={(event) => searchDraft.compositionEnd(event.currentTarget.value)}
        placeholder="Search"
      />
      {searchDraft.error && (
        <span role="alert">Could not update search. Press Enter to try again.</span>
      )}
      {searchDraft.text ? (
        <button
          className="search-clear-button"
          onClick={clearSearch}
          onMouseDown={(event) => event.preventDefault()}
          title="Clear Search"
          aria-label="Clear Search"
        >
          <X size={12} />
        </button>
      ) : null}
    </div>
  );
}

export function SearchPaletteResults({ snapshot, derived }: DashboardViewData) {
  const hasResults =
    snapshot.homebrewDiscoverItems.length > 0 ||
    derived.availableApps.length > 0 ||
    derived.allHomebrewOutdated.length > 0 ||
    derived.installedApps.length > 0 ||
    derived.homebrewInstalled.length > 0 ||
    derived.ignoredApps.length > 0 ||
    derived.homebrewIgnored.length > 0;

  if (!hasResults) {
    return <p className="search-palette-empty">No matches found.</p>;
  }

  return (
    <div className="search-palette-results">
      {snapshot.homebrewDiscoverItems.length > 0 && (
        <SearchPaletteSection title="Discover">
          {snapshot.homebrewDiscoverItems.map((item) => (
            <DiscoverRow key={item.id} item={item} snapshot={snapshot} />
          ))}
        </SearchPaletteSection>
      )}
      {derived.availableApps.length > 0 && (
        <SearchPaletteSection title="App Updates">
          {derived.availableApps.map((app) => (
            <AppRow key={app.id} app={app} snapshot={snapshot} recentlyUpdated={false} />
          ))}
        </SearchPaletteSection>
      )}
      {derived.allHomebrewOutdated.length > 0 && (
        <SearchPaletteSection title="Homebrew Updates">
          {derived.allHomebrewOutdated.map((item) => (
            <HomebrewRow key={item.id} item={item} snapshot={snapshot} />
          ))}
        </SearchPaletteSection>
      )}
      {derived.installedApps.length > 0 && (
        <SearchPaletteSection title="Installed Apps">
          {derived.installedApps.map((app) => (
            <AppRow key={app.id} app={app} snapshot={snapshot} recentlyUpdated={false} />
          ))}
        </SearchPaletteSection>
      )}
      {derived.homebrewInstalled.length > 0 && (
        <SearchPaletteSection title="Installed Homebrew">
          {derived.homebrewInstalled.map((item) => (
            <HomebrewRow key={item.id} item={item} snapshot={snapshot} />
          ))}
        </SearchPaletteSection>
      )}
      {derived.ignoredApps.length > 0 && (
        <SearchPaletteSection title="Ignored Apps">
          {derived.ignoredApps.map((app) => (
            <AppRow key={app.id} app={app} snapshot={snapshot} recentlyUpdated={false} />
          ))}
        </SearchPaletteSection>
      )}
      {derived.homebrewIgnored.length > 0 && (
        <SearchPaletteSection title="Ignored Homebrew">
          {derived.homebrewIgnored.map((item) => (
            <HomebrewRow key={item.id} item={item} snapshot={snapshot} />
          ))}
        </SearchPaletteSection>
      )}
    </div>
  );
}

export function SearchPaletteSection({
  title,
  children
}: {
  title: string;
  children: React.ReactNode;
}) {
  return (
    <section className="search-palette-section">
      <h2>{title}</h2>
      <div className="rows">{children}</div>
    </section>
  );
}
