// SPDX-FileCopyrightText: 2026 Arshia Ghaf
// SPDX-License-Identifier: GPL-3.0-only

import type { SelfUpdateRecord } from "../shared/domain";
import { version, type VersionValue } from "../shared/version";
import type { SparkleProbeResult } from "./signedSelfUpdater";

const releasePageURL = "https://github.com/arshiaghaf/baseline/releases/latest";

/** The native updater's authenticated information check is the only source. */
export class SelfUpdateClient {
  constructor(
    private readonly probe: () => Promise<SparkleProbeResult | undefined> = async () => undefined
  ) {}

  async lookup(
    currentVersion: VersionValue,
    checkedAt: string,
    signal?: AbortSignal
  ): Promise<SelfUpdateRecord> {
    signal?.throwIfAborted();
    const unavailable = { available: false, currentVersion, checkedAt, releaseURL: releasePageURL };
    let onAbort: (() => void) | undefined;
    try {
      const task = this.probe();
      // Probes are shared with other callers. Cancelling an inventory refresh
      // drops its wait, not another caller's still useful information check.
      const result = signal
        ? await Promise.race([
            task,
            new Promise<never>((_resolve, reject) => {
              onAbort = () => reject(signal.reason);
              signal.addEventListener("abort", onAbort, { once: true });
              if (signal.aborted) onAbort();
            })
          ])
        : await task;
      signal?.throwIfAborted();
      if (!result?.available) return unavailable;
      // Sparkle selects a valid newer build using CFBundleVersion and OS
      // compatibility. Its display version can equal the current marketing
      // version when only the build number changes.
      return { ...unavailable, available: true, latestVersion: version(result.version) };
    } catch {
      signal?.throwIfAborted();
      return unavailable;
    } finally {
      if (onAbort) signal?.removeEventListener("abort", onAbort);
    }
  }
}
