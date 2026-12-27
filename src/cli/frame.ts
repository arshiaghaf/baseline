// SPDX-FileCopyrightText: 2026 Arshia Ghaf
// SPDX-License-Identifier: GPL-3.0-only

type FrameResult =
  { kind: "pending" | "oversized" } | { kind: "complete"; bytes: Buffer; trailing: boolean };

/** One newline-terminated local CLI message, with the delimiter included in the limit. */
export class CLIFrameReader {
  private storage?: Buffer;
  private length = 0;

  constructor(private readonly maxBytes: number) {}

  append(chunk: Buffer): FrameResult {
    if (this.length + chunk.length > this.maxBytes) return { kind: "oversized" };
    const newline = chunk.indexOf(10);
    const payload = newline === -1 ? chunk : chunk.subarray(0, newline);
    const trailing = newline !== -1 && newline + 1 !== chunk.length;
    if (newline !== -1 && !this.storage) return { kind: "complete", bytes: payload, trailing };

    const size = this.length + payload.length;
    if (!this.storage || size > this.storage.length) {
      // Geometric growth bounds copying across many fragmented socket reads.
      const capacity = Math.min(this.maxBytes, Math.max(size, (this.storage?.length ?? 512) * 2));
      const grown = Buffer.allocUnsafe(capacity);
      this.storage?.copy(grown, 0, 0, this.length);
      this.storage = grown;
    }
    payload.copy(this.storage, this.length);
    this.length = size;
    return newline === -1
      ? { kind: "pending" }
      : { kind: "complete", bytes: this.storage.subarray(0, size), trailing };
  }
}
