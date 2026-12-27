// SPDX-FileCopyrightText: 2026 Arshia Ghaf
// SPDX-License-Identifier: GPL-3.0-only

/** Error responses release the connection; explicitly unavailable hosts share their retry deadline. */
export async function readLookupResponse(
  response: Response,
  maxBytes: number,
  backoff: (retryAfter: string | null) => void
): Promise<Buffer> {
  if (response.ok) return readResponseBody(response, maxBytes);
  const retryAfter = response.headers.get("retry-after");
  if (response.status === 429 || (response.status === 503 && retryAfter !== null)) {
    backoff(retryAfter);
  }
  await response.body?.cancel();
  throw new Error("Lookup unavailable");
}

/** Bound both declared and streamed provider data before retaining it in memory. */
export async function readResponseBody(response: Response, maxBytes: number): Promise<Buffer> {
  const length = response.headers.get("content-length");
  if (length && /^\d+$/u.test(length) && Number(length) > maxBytes) {
    await response.body?.cancel();
    throw new Error("Response too large");
  }
  if (!response.body) throw new Error("Response body missing");
  const reader = response.body.getReader();
  const chunks: Buffer[] = [];
  let size = 0;
  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > maxBytes) throw new Error("Response too large");
      chunks.push(Buffer.from(value));
    }
    return chunks.length === 1 ? chunks[0]! : Buffer.concat(chunks, size);
  } catch (error) {
    await reader.cancel().catch(() => undefined);
    throw error;
  } finally {
    reader.releaseLock();
  }
}
