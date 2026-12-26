// Copyright 2026 Archont Soft Daniel Klimuntowski
// Licensed under the Elastic License 2.0 — see LICENSE in the repository root.

// MEDIA-LIMITS: the types below mirror the allowlist and sniffing in anki-cloud-sync/sync-storage-server/src/media.rs.
// This only chooses a file extension; the sync server still decides whether the file is accepted.

const EXTENSION_BY_MIME: Record<string, string> = {
  "image/png": "png",
  "image/jpeg": "jpg",
  "image/gif": "gif",
  "image/webp": "webp",
  "image/svg+xml": "svg",
  "audio/mpeg": "mp3",
  "audio/mp3": "mp3",
  "audio/ogg": "ogg",
  "audio/wav": "wav",
  "audio/x-wav": "wav",
  "audio/wave": "wav",
  "audio/mp4": "m4a",
  "audio/m4a": "m4a",
  "audio/x-m4a": "m4a",
  "audio/3gpp": "3gp",
  "audio/amr": "amr",
};

const MEDIA_EXTENSIONS = new Set([...Object.values(EXTENSION_BY_MIME), "jpeg", "oga"]);

export function hasMediaExtension(name: string): boolean {
  const dot = name.lastIndexOf(".");
  return dot > 0 && MEDIA_EXTENSIONS.has(name.slice(dot + 1).toLowerCase());
}

export function extensionForContentType(contentType: string | null): string | null {
  const mime = contentType?.split(";")[0]?.trim().toLowerCase();
  return (mime && EXTENSION_BY_MIME[mime]) || null;
}

/**
 * Guess the extension from the first bytes, for servers that send no useful Content-Type.
 *
 * The `file-type` library was considered and rejected: it saves little (these signatures rarely change), does not
 * detect SVG, needs an override to name Ogg files `.ogg`, is async only, and would parse untrusted downloads in
 * many more formats than the few we want.
 */
export function extensionForBytes(data: Uint8Array): string | null {
  const head = Buffer.from(data.subarray(0, 2048)).toString("latin1");
  const at = (offset: number, magic: string) => head.startsWith(magic, offset);

  if (at(0, "\x89PNG\r\n\x1a\n")) return "png";
  if (at(0, "\xff\xd8\xff")) return "jpg";
  if (at(0, "GIF87a") || at(0, "GIF89a")) return "gif";
  if (at(0, "RIFF") && at(8, "WEBP")) return "webp";
  if (at(0, "RIFF") && at(8, "WAVE")) return "wav";
  if (at(0, "OggS")) return "ogg";
  if (at(0, "#!AMR")) return "amr";
  if (at(4, "ftyp3gp")) return "3gp";
  if (at(4, "ftypM4A")) return "m4a";
  if (at(0, "ID3") || (data[0] === 0xff && [0xfb, 0xf3, 0xf2].includes(data[1] ?? 0))) return "mp3";
  if (head.includes("<svg")) return "svg";
  return null;
}
