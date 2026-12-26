// Copyright 2026 Archont Soft Daniel Klimuntowski
// Licensed under the Elastic License 2.0 — see LICENSE in the repository root.
import { downloadFile, type DownloadDeps, type DownloadLimits } from "./download";
import { resolveMediaFileName } from "./file-name";

export { DownloadError, type DownloadFailure } from "./errors";

// MEDIA-LIMITS: maxBytes is the largest per-type cap (audio) in anki-cloud-sync/sync-storage-server/src/media.rs;
// the smaller per-type caps are enforced there.
export const DOWNLOAD_LIMITS: DownloadLimits = { maxBytes: 10 * 1024 * 1024, timeoutMs: 15_000, maxRedirects: 3 };

/** Download a media file and decide what to call it. Storing it is the caller's job. */
export async function fetchRemoteMedia(
  url: string,
  requestedName: string | undefined,
  deps: Partial<DownloadDeps> = {},
  limits: DownloadLimits = DOWNLOAD_LIMITS
): Promise<{ name: string; data: Uint8Array }> {
  const file = await downloadFile(url, limits, deps);
  const name = resolveMediaFileName({
    requested: requestedName,
    contentDisposition: file.contentDisposition,
    contentType: file.contentType,
    url: file.finalUrl,
    data: file.data,
  });
  return { name, data: file.data };
}
