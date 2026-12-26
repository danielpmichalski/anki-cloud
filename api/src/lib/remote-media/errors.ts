// Copyright 2026 Archont Soft Daniel Klimuntowski
// Licensed under the Elastic License 2.0 — see LICENSE in the repository root.

export type DownloadFailure = "url_not_allowed" | "too_large" | "timeout" | "fetch_failed" | "rate_limited" | "unavailable";

/** A download refused or failed. The message is shown to the caller, so it must not leak infrastructure details. */
export class DownloadError extends Error {
  override readonly name = "DownloadError";
  constructor(readonly reason: DownloadFailure, message: string, readonly retryAfterSeconds?: number) {
    super(message);
  }
}

export const fetchFailed = (detail = "could not download the file") => new DownloadError("fetch_failed", detail);
