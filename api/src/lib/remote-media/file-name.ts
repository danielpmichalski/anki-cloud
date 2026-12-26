// Copyright 2026 Archont Soft Daniel Klimuntowski
// Licensed under the Elastic License 2.0 — see LICENSE in the repository root.
import { createHash } from "node:crypto";
import { extensionForBytes, extensionForContentType, hasMediaExtension } from "./file-type";

export type FileNameSources = {
  /** Name the caller asked for. */
  requested?: string | undefined;
  contentDisposition: string | null;
  contentType: string | null;
  url: URL;
  data: Uint8Array;
};

const MAX_NAME_BYTES = 100;

/**
 * Pick a name for a downloaded file: the requested one, else the one in Content-Disposition, else the
 * last segment of the URL, else media-<hash of the bytes>. A name without a media extension gets one
 * from Content-Type, or from the bytes. The sync server may still rename the file when storing it.
 */
export function resolveMediaFileName(sources: FileNameSources): string {
  const name =
    sanitize(sources.requested) ??
    sanitize(fromContentDisposition(sources.contentDisposition)) ??
    sanitize(fromUrl(sources.url)) ??
    `media-${createHash("sha256").update(sources.data).digest("hex").slice(0, 8)}`;

  if (hasMediaExtension(name)) return truncate(name);
  const extension = extensionForContentType(sources.contentType) ?? extensionForBytes(sources.data);
  return truncate(extension ? `${name}.${extension}` : name);
}

/** filename*= (RFC 5987, UTF-8) wins over filename=. */
function fromContentDisposition(header: string | null): string | undefined {
  if (!header) return undefined;
  const extended = /;\s*filename\*\s*=\s*utf-8'[^']*'([^;]+)/i.exec(header)?.[1];
  if (extended) return percentDecode(extended.trim());
  const plain = /;\s*filename\s*=\s*(?:"((?:\\.|[^"\\])*)"|([^;]+))/i.exec(header);
  return plain?.[1]?.replace(/\\(.)/g, "$1") ?? plain?.[2]?.trim();
}

function fromUrl(url: URL): string | undefined {
  const segment = url.pathname.split("/").filter(Boolean).pop();
  return segment === undefined ? undefined : percentDecode(segment);
}

function percentDecode(value: string): string {
  try {
    return decodeURIComponent(value);
  } catch {
    return value; // a stray % is just a character
  }
}

/** Reduce to a bare file name; null when nothing usable is left. */
function sanitize(candidate: string | undefined): string | null {
  const name = candidate
    ?.split(/[/\\]/)
    .pop()
    ?.replace(/[\x00-\x1f\x7f]/g, "")
    .trim()
    .replace(/^\.+/, "");
  return name || null;
}

/** Cap the UTF-8 length, keeping the extension and whole characters. */
function truncate(name: string): string {
  const bytes = (s: string) => Buffer.byteLength(s, "utf8");
  if (bytes(name) <= MAX_NAME_BYTES) return name;

  const dot = name.lastIndexOf(".");
  const extension = dot > 0 && bytes(name.slice(dot)) <= 10 ? name.slice(dot) : "";
  let stem = "";
  for (const char of name.slice(0, name.length - extension.length)) {
    if (bytes(stem + char + extension) > MAX_NAME_BYTES) break;
    stem += char;
  }
  return stem + extension;
}
