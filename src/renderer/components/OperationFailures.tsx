// SPDX-FileCopyrightText: 2026 Arshia Ghaf
// SPDX-License-Identifier: GPL-3.0-only

import { PermissionHelp } from "./PermissionHelp";
import { baseline } from "../ipc";
import { createContext, useContext, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import type { BaselineSnapshot, HomebrewStep } from "../../shared/domain";
import { operationFailureDescription, type OperationFailure } from "../../shared/operationFailures";
import { operationIssueReport } from "../../shared/operationReport";
import { trapFocusWithin } from "../helpers/focus";

export type OperationReportRequest = {
  failureID: string;
  attemptID: string;
  returnFocusElement: HTMLElement;
  report: ReturnType<typeof operationIssueReport>;
};

export const OperationReportContext = createContext<
  ((request: OperationReportRequest) => void) | undefined
>(undefined);

export function OperationFailures({ snapshot }: { snapshot: BaselineSnapshot }) {
  if (!snapshot.operationFailures?.length && !snapshot.homebrewSteps?.length) return null;
  return (
    <section
      className="operation-failures"
      aria-label={snapshot.operationFailures?.length ? "Operation failures" : "Next steps"}
    >
      {snapshot.homebrewSteps?.map((step) => (
        <NextStep
          key={step.id}
          step={step}
          busy={snapshot.isRefreshing || snapshot.isHomebrewCommandLocked}
        />
      ))}
      {snapshot.operationFailures?.map((failure) => {
        const name =
          snapshot.apps.find((app) => app.id === failure.entityID)?.displayName ??
          snapshot.homebrewItems.find((item) => item.id === failure.entityID)?.name ??
          snapshot.homebrewDiscoverItems.find((item) => item.id === failure.entityID)
            ?.displayName ??
          (failure.entityID === "homebrew:maintenance" ? "Homebrew maintenance" : "This item");
        const details = snapshot.operationFailureDetails?.[failure.id];
        return (
          <OperationFailureRow
            key={`${failure.id}:${details?.attemptID ?? failure.occurredAt}`}
            failure={failure}
            name={name}
            attemptID={details?.attemptID ?? failure.occurredAt}
            outputTail={details?.outputTail}
          />
        );
      })}
    </section>
  );
}

export function NextStep({ step, busy }: { step: HomebrewStep; busy: boolean }) {
  const [message, setMessage] = useState("");
  const [opening, setOpening] = useState(false);
  const action = step.action;
  const label =
    action === "app"
      ? "Open App"
      : action === "website"
        ? "Visit Developer Website"
        : "View on Homebrew";
  const guidance = step.discrepancy
    ? "The app version changed. Homebrew still lists the previous package version."
    : step.operation === "uninstall"
      ? "Follow the developer’s removal instructions. Homebrew may still list the package."
      : step.operation === "install"
        ? "Installing from the developer’s website won’t add this app to Homebrew."
        : action === "app"
          ? "Check for updates in the app. Homebrew tracks its package separately."
          : "Check the developer’s update instructions. Homebrew tracks its package separately.";
  return (
    <article className="operation-failure homebrew-step">
      <strong>{step.name}</strong>
      <p>
        {!step.discrepancy &&
          (step.reason === "administrator"
            ? "This installer needs administrator access. "
            : step.reason === "unsupported-brew"
              ? "Homebrew is read-only. Baseline needs Homebrew 7.0.7 or newer to make changes. "
              : "Baseline couldn’t verify that Homebrew can safely finish this change. ")}
        {guidance} {!step.discrepancy && "Baseline never asks for your Mac password."}
      </p>
      <div className="operation-failure-actions">
        {action && (
          <button
            type="button"
            aria-label={label + " for " + step.name}
            disabled={busy || opening}
            onClick={() => {
              setOpening(true);
              void baseline
                .respondToHomebrewStep(step.id, action)
                .then(
                  (opened) =>
                    setMessage(
                      opened
                        ? "Check again when you’re done."
                        : "This action is no longer available. Check again."
                    ),
                  () => setMessage("Couldn’t open this destination. Check again.")
                )
                .finally(() => setOpening(false));
            }}
          >
            {label}
          </button>
        )}
        <button
          type="button"
          aria-label={"Check Again for " + step.name}
          disabled={busy || opening}
          onClick={() =>
            void baseline.refresh(true, true).catch(() => setMessage("Couldn’t check for changes."))
          }
        >
          Check Again
        </button>
        <button
          type="button"
          aria-label={"Dismiss next step for " + step.name}
          onClick={() => void baseline.respondToHomebrewStep(step.id, "dismiss")}
        >
          Dismiss
        </button>
      </div>
      <span role="status">{message}</span>
    </article>
  );
}

export function OperationFailureRow({
  failure,
  name,
  attemptID,
  outputTail
}: {
  failure: OperationFailure;
  name: string;
  attemptID: string;
  outputTail?: string;
}) {
  const requestReport = useContext(OperationReportContext);
  const [report, setReport] = useState<ReturnType<typeof operationIssueReport>>();
  const [copyMessage, setCopyMessage] = useState("");
  return (
    <details className="operation-failure">
      <summary>
        {name}: {failure.operation} did not complete{" "}
        <span className="failure-disclosure-label">Show details</span>
      </summary>
      <div className="operation-failure-content">
        <p>{operationFailureDescription(failure)}</p>
        {failure.reason === "permission" && <PermissionHelp recovery />}
        <time dateTime={failure.occurredAt}>{new Date(failure.occurredAt).toLocaleString()}</time>
        <pre className="operation-output" tabIndex={0} aria-label="Command output">
          {outputTail || "No command output is available for this attempt."}
        </pre>
        <p>
          Output is shortened and redacted on a best-effort basis. Check for private information
          before sharing.
        </p>
        <div className="operation-failure-actions">
          <button
            type="button"
            onClick={() => {
              void baseline.copyOperationFailure(failure.id, attemptID).then(
                (copied) => setCopyMessage(copied ? "Copied" : "Details are no longer available"),
                () => setCopyMessage("Could not copy details")
              );
            }}
          >
            Copy
          </button>
          <button
            type="button"
            onClick={(event) => {
              const nextReport = operationIssueReport(failure, outputTail);
              if (requestReport)
                requestReport({
                  failureID: failure.id,
                  attemptID,
                  report: nextReport,
                  returnFocusElement: event.currentTarget
                });
              else setReport(nextReport);
            }}
          >
            Report issue
          </button>
          <button
            type="button"
            onClick={() => void baseline.dismissOperationFailure(failure.id)}
            aria-label={`Dismiss failure for ${name}`}
          >
            Dismiss
          </button>
          <span role="status">{copyMessage}</span>
        </div>
      </div>
      {report && <OperationReportPreview report={report} onClose={() => setReport(undefined)} />}
    </details>
  );
}

export function OperationReportPreview({
  report,
  onClose,
  restoreFocus = true
}: {
  restoreFocus?: boolean;
  report: ReturnType<typeof operationIssueReport>;
  onClose: () => void;
}) {
  const dialogRef = useRef<HTMLElement>(null);
  const cancelRef = useRef<HTMLButtonElement>(null);
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  const [openError, setOpenError] = useState(false);
  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null;
    cancelRef.current?.focus();
    const handleKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        event.stopImmediatePropagation();
        closeRef.current();
      } else if (event.key === "Tab") trapFocusWithin(event, dialogRef.current);
    };
    window.addEventListener("keydown", handleKey, true);
    return () => {
      window.removeEventListener("keydown", handleKey, true);
      if (
        restoreFocus &&
        previous?.isConnected &&
        !previous.closest("[inert], [aria-hidden='true']")
      )
        previous.focus();
    };
  }, [restoreFocus]);
  return createPortal(
    <div
      className="confirmation-backdrop"
      onMouseDown={(event) => {
        if (event.currentTarget === event.target) onClose();
      }}
    >
      <section
        ref={dialogRef}
        className="confirmation-card operation-report-preview"
        role="dialog"
        aria-modal="true"
        aria-labelledby="operation-report-title"
        aria-describedby="operation-report-warning"
      >
        <h2 id="operation-report-title">Report issue</h2>
        <p id="operation-report-warning">
          Check this text for private information. Redaction is best effort. Nothing is sent until
          you choose Open on GitHub. GitHub opens a bug report form for you to review and submit.
        </p>
        <pre className="operation-output" tabIndex={0} aria-label="Report text">
          {report.text}
        </pre>
        {openError && (
          <p role="alert">Could not open GitHub. You can cancel and copy the details instead.</p>
        )}
        <div className="confirmation-actions">
          <button type="button" className="ghost-button" ref={cancelRef} onClick={onClose}>
            Cancel
          </button>
          <button
            type="button"
            className="primary-button"
            onClick={() => {
              void baseline.openExternal(report.url).then(
                (opened) => {
                  if (opened) onClose();
                  else setOpenError(true);
                },
                () => setOpenError(true)
              );
            }}
          >
            Open on GitHub
          </button>
        </div>
      </section>
    </div>,
    document.body
  );
}
