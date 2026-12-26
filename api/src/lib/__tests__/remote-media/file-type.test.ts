// Copyright 2026 Archont Soft Daniel Klimuntowski
// Licensed under the Elastic License 2.0 — see LICENSE in the repository root.
import { describe, expect, test } from "bun:test";
import { extensionForBytes } from "@/lib/remote-media/file-type";

const bytes = (s: string) => new Uint8Array(Buffer.from(s, "latin1"));

// MEDIA-LIMITS: samples follow the sniffing tests in anki-cloud-sync/sync-storage-server/src/media.rs.
describe("extensionForBytes", () => {
  test.each([
    ["png", "\x89PNG\r\n\x1a\n"],
    ["jpg", "\xff\xd8\xff\xe0"],
    ["gif", "GIF89a...."],
    ["webp", "RIFF\0\0\0\0WEBPVP8 "],
    ["wav", "RIFF\0\0\0\0WAVEfmt "],
    ["ogg", "OggS\0\x02"],
    ["mp3", "ID3\x04\0"],
    ["mp3", "\xff\xfb\x90\0"],
    ["m4a", "\0\0\0\x20ftypM4A \0\0"],
    ["3gp", "\0\0\0\x14ftyp3gp4"],
    ["amr", "#!AMR\n"],
    ["svg", '<?xml version="1.0"?><svg xmlns="http://www.w3.org/2000/svg"/>'],
  ])("recognises %s", (extension, sample) => expect(extensionForBytes(bytes(sample))).toBe(extension));

  test.each(["", "<html></html>", "\0\0\0\x20ftypisom", "MZ"])("does not recognise %j", (sample) =>
    expect(extensionForBytes(bytes(sample))).toBeNull()
  );
});
