// SPDX-FileCopyrightText: 2026 Arshia Ghaf
// SPDX-License-Identifier: GPL-3.0-only

import { act, renderHook } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { useSearchDraft } from "../src/renderer/hooks/useSearchDraft";
import { baseline } from "../src/renderer/ipc";
import type { BaselineSnapshot } from "../src/shared/domain";

afterEach(() => vi.restoreAllMocks());

function state(
  snapshotRevision: number,
  searchText = "previous search",
  searchTextRequestID = "another-window:1"
): BaselineSnapshot {
  return { snapshotRevision, searchText, searchTextRequestID } as BaselineSnapshot;
}

async function failingSearch(echo: boolean) {
  let reject!: (error: Error) => void;
  const submit = vi
    .spyOn(baseline, "setSearchText")
    .mockImplementationOnce(() => new Promise((_, fail) => (reject = fail)))
    .mockImplementation(async (_value, requestID) =>
      requestID ? { requestID, snapshotRevision: 8 } : undefined
    );
  const view = renderHook(({ snapshot }) => useSearchDraft(snapshot), {
    initialProps: { snapshot: state(1) }
  });
  act(() => view.result.current.change("my private draft"));
  const requestID = submit.mock.calls[0]![1];
  const refresh = (revision: number) =>
    view.rerender({
      snapshot: echo ? state(revision, "my private draft", requestID) : state(revision)
    });
  if (echo) refresh(2);
  await act(async () => reject(new Error("synthetic request failure")));
  return { ...view, submit, requestID, refresh };
}

it("P1 keeps the failed draft when no search echo was observed", async () => {
  const { result, refresh } = await failingSearch(false);
  refresh(4);
  expect(result.current.text).toBe("my private draft");
  expect(result.current.error).toBe(true);
});

it("P2 keeps the retry state when its search echo preceded the failure", async () => {
  const { result, refresh } = await failingSearch(true);
  refresh(4);
  expect(result.current.text).toBe("my private draft");
  expect(result.current.error).toBe(true);
});

it("P3 repeated refreshes do not auto-retry; explicit retry sends the retained draft under a new ID", async () => {
  const { result, submit, requestID, refresh, rerender } = await failingSearch(false);
  refresh(4);
  refresh(5);
  expect(submit).toHaveBeenCalledTimes(1);
  expect(result.current.error).toBe(true);
  await act(async () => result.current.retry());
  expect(submit).toHaveBeenCalledTimes(2);
  const [retryText, retryID] = submit.mock.calls[1]!;
  expect(retryText).toBe("my private draft");
  expect(retryID).not.toBe(requestID);
  rerender({ snapshot: state(8, retryText, retryID) });
  expect(result.current.text).toBe(retryText);
  expect(result.current.error).toBe(false);
});

it("P4 a genuinely changed cross-window query still supersedes failed local intent", async () => {
  const { result, submit, refresh, rerender } = await failingSearch(false);
  refresh(4);
  rerender({ snapshot: state(7, "external query", "another-window:2") });
  expect(result.current.text).toBe("external query");
  expect(result.current.error).toBe(false);
  expect(submit).toHaveBeenCalledTimes(1);
});
