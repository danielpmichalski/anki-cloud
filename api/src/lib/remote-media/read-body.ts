// Copyright 2026 Archont Soft Daniel Klimuntowski
// Licensed under the Elastic License 2.0 — see LICENSE in the repository root.
import type { IncomingMessage } from "node:http";
import { brotliDecompressSync, gunzipSync, inflateSync } from "node:zlib";
import { DownloadError, fetchFailed } from "./errors";

const DECODERS: Record<string, typeof gunzipSync> = {
  gzip: gunzipSync,
  "x-gzip": gunzipSync,
  deflate: inflateSync,
  br: brotliDecompressSync,
};

const tooLarge = (maxBytes: number) =>
  new DownloadError("too_large", `file too large (max ${Math.floor(maxBytes / (1024 * 1024))} MB)`);

/** Read the body, giving up as soon as it is known to exceed `maxBytes` (before and after decompression). */
export async function readBody(res: IncomingMessage, maxBytes: number): Promise<Uint8Array> {
  if (Number(res.headers["content-length"]) > maxBytes) throw tooLarge(maxBytes);

  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of res) {
    size += (chunk as Buffer).length;
    if (size > maxBytes) throw tooLarge(maxBytes);
    chunks.push(chunk as Buffer);
  }
  return decode(Buffer.concat(chunks), res.headers["content-encoding"], maxBytes);
}

/** Some servers compress even when asked not to. */
function decode(body: Buffer, encoding: string | undefined, maxBytes: number): Uint8Array {
  if (!encoding || encoding === "identity") return new Uint8Array(body);
  const decoder = DECODERS[encoding.toLowerCase()];
  if (!decoder) throw fetchFailed("the server used an unsupported content encoding");
  try {
    return new Uint8Array(decoder(body, { maxOutputLength: maxBytes }));
  } catch (error) {
    throw (error as { code?: string }).code === "ERR_BUFFER_TOO_LARGE" ? tooLarge(maxBytes) : fetchFailed();
  }
}
