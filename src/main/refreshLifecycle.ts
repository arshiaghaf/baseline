// SPDX-FileCopyrightText: 2026 Arshia Ghaf
// SPDX-License-Identifier: GPL-3.0-only

const wakeGraceMS = 5000;

/** Owns refresh generations, cleanup replay and the lightweight refresh timer. */
export class RefreshLifecycle<Options> {
  private refreshTask?: Promise<void>;
  private latestRefreshTask?: Promise<void>;
  private cleanupRefreshTask?: Promise<void>;
  private cleanupRefreshRequested = false;
  private sequence = 0;
  private controller?: AbortController;
  private autoRefreshTimer?: NodeJS.Timeout;
  private intervalMS = 0;
  private lastRefreshStartedAt = 0;
  private wakeTimer?: NodeJS.Timeout;

  constructor(
    private readonly compute: (
      lightweight: boolean,
      sequence: number,
      options: Options,
      signal: AbortSignal
    ) => Promise<void>,
    private readonly autoRefresh: (trigger: "interval" | "wake") => void
  ) {}

  isCurrent(sequence: number): boolean {
    return sequence === this.sequence;
  }

  get isRefreshActive(): boolean {
    return Boolean(this.refreshTask);
  }

  get needsWakeMetadata(): boolean {
    return Boolean(this.wakeTimer) && this.isOverdue();
  }

  get wasRefreshRequestedDuringCleanup(): boolean {
    return this.cleanupRefreshRequested;
  }

  async refresh(lightweight: boolean, options: Options, replaceOverdue = false): Promise<void> {
    if (this.cleanupRefreshTask) {
      this.cleanupRefreshRequested = true;
      await this.cleanupRefreshTask;
      if (lightweight) {
        // Only a cleanup scan that began after wake can cover the missed check.
        if (replaceOverdue && this.autoRefreshTimer && this.isOverdue()) {
          return this.refresh(true, options, true);
        }
        return;
      }
      // A mutation after cleanup's scan began still needs its own full scan.
      return this.refresh(false, options);
    }
    if (this.refreshTask && lightweight && !(replaceOverdue && this.isOverdue())) {
      return this.waitForRefreshCompletion(this.refreshTask);
    }
    const { sequence, controller } = this.nextGeneration();
    const task = this.compute(lightweight, sequence, options, controller.signal).finally(() => {
      if (this.refreshTask === task) {
        this.refreshTask = undefined;
        this.controller = undefined;
      }
    });
    this.refreshTask = task;
    this.latestRefreshTask = task;
    return this.waitForRefreshCompletion(task);
  }

  beginCleanup(): { refreshWasActive: boolean; finish: () => void } {
    const refreshWasActive = Boolean(this.refreshTask);
    this.cleanupRefreshRequested = false;
    let finish!: () => void;
    this.cleanupRefreshTask = new Promise<void>((resolve) => {
      finish = resolve;
    });
    return {
      refreshWasActive,
      finish: () => {
        this.cleanupRefreshTask = undefined;
        finish();
      }
    };
  }

  async runCleanupGeneration<T>(
    compute: (sequence: number, signal: AbortSignal) => Promise<T>
  ): Promise<T> {
    // Cleanup owns a generation so obsolete provider lookups cannot replace its inventory commit.
    const { sequence, controller } = this.nextGeneration();
    try {
      return await compute(sequence, controller.signal);
    } finally {
      if (this.controller === controller) {
        this.refreshTask = undefined;
        this.controller = undefined;
      }
    }
  }

  restartAutoRefreshLoop(enabled: boolean, intervalMinutes: number): void {
    this.cancelAutoRefresh();
    if (!enabled) return;
    this.intervalMS = intervalMinutes * 60 * 1000;
    this.lastRefreshStartedAt = Date.now();
    this.scheduleInterval();
  }

  catchUpAutoRefresh(): void {
    // macOS can pause elapsed timers through sleep. Compare wall time only at
    // wake/unlock and for delayed ticks, not for provider TTLs.
    if (!this.autoRefreshTimer || !this.isOverdue()) return;
    clearInterval(this.autoRefreshTimer);
    this.autoRefreshTimer = undefined;
    // Allow connectivity to return. A foreground scan in this gap wins;
    // otherwise use manual freshness rather than pre-sleep cached metadata.
    this.wakeTimer = setTimeout(() => {
      this.wakeTimer = undefined;
      this.scheduleInterval();
      if (this.isOverdue()) this.autoRefresh("wake");
    }, wakeGraceMS);
  }

  private isOverdue(): boolean {
    return Date.now() - this.lastRefreshStartedAt >= this.intervalMS;
  }

  private scheduleInterval(): void {
    let deadline = Date.now() + this.intervalMS;
    this.autoRefreshTimer = setInterval(() => {
      // A suspended timer can run before Electron delivers the power event.
      // Don't let a cached interval check make that wake look fresh.
      const now = Date.now();
      const delayed = now - deadline > wakeGraceMS;
      deadline = now + this.intervalMS;
      if (delayed) this.catchUpAutoRefresh();
      else this.autoRefresh("interval");
    }, this.intervalMS);
  }

  private cancelAutoRefresh(): void {
    clearInterval(this.autoRefreshTimer);
    clearTimeout(this.wakeTimer);
    this.autoRefreshTimer = undefined;
    this.wakeTimer = undefined;
  }

  stop(): void {
    this.cancelAutoRefresh();
    ++this.sequence;
    this.controller?.abort();
  }

  private nextGeneration(): { sequence: number; controller: AbortController } {
    this.lastRefreshStartedAt = Date.now();
    const sequence = ++this.sequence;
    this.controller?.abort();
    const controller = new AbortController();
    this.controller = controller;
    return { sequence, controller };
  }

  private async waitForRefreshCompletion(task: Promise<void>): Promise<void> {
    // Superseded callers observe the winning scan's commit, not just their aborted generation.
    for (;;) {
      try {
        await task;
      } catch (error) {
        if (this.latestRefreshTask === task) throw error;
      }
      if (this.cleanupRefreshTask) await this.cleanupRefreshTask;
      // The winning task may already have settled while an older scan drained.
      const next = this.latestRefreshTask;
      if (!next || next === task) return;
      task = next;
    }
  }
}
