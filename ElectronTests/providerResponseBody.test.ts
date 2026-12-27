// SPDX-FileCopyrightText: 2026 Arshia Ghaf
// SPDX-License-Identifier: GPL-3.0-only

import { afterEach, describe, expect, it, vi } from "vitest";
import { AppStoreLookupClient } from "../src/main/appStoreLookupClient";
import { SparkleAppcastClient } from "../src/main/sparkleAppcastClient";
import { byteLimits } from "../src/shared/security";
import { version } from "../src/shared/version";

const providers = [
  {
    name: "App Store",
    limit: byteLimits.appStoreLookupMaxBytes,
    lookup: () => new AppStoreLookupClient().lookupOutcome("com.example.app", version("1"))
  },
  {
    name: "Sparkle",
    limit: byteLimits.sparkleAppcastMaxBytes,
    lookup: () =>
      new SparkleAppcastClient().lookupOutcome("https://example.com/appcast.xml", version("1"))
  }
];

afterEach(() => vi.unstubAllGlobals());

describe.each(providers)("$name source response", ({ limit, lookup }) => {
  it.each(["http error", "declared oversized", "streamed oversized"])(
    "cancels a %s response without reading the remaining body",
    async (scenario) => {
      const cancel = vi.fn();
      const pull = vi.fn((controller: ReadableStreamDefaultController<Uint8Array>) => {
        // A finite body so the regression also terminates with an unbounded reader.
        if (pull.mock.calls.length > 1) controller.close();
        else controller.enqueue(new Uint8Array(limit + 1));
      });
      const body = new ReadableStream<Uint8Array>({ pull, cancel }, { highWaterMark: 0 });
      const response = new Response(body, {
        status: scenario === "http error" ? 503 : 200,
        headers: scenario === "declared oversized" ? { "content-length": String(limit + 1) } : {}
      });
      vi.stubGlobal(
        "fetch",
        vi.fn(async () => response)
      );
      expect(await lookup()).toEqual({ type: "transientFailure" });
      expect(pull).toHaveBeenCalledTimes(scenario === "streamed oversized" ? 1 : 0);
      expect(cancel).toHaveBeenCalledTimes(1);
    }
  );
});
