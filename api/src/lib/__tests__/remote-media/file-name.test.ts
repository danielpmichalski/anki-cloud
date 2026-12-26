// Copyright 2026 Archont Soft Daniel Klimuntowski
// Licensed under the Elastic License 2.0 — see LICENSE in the repository root.
import { describe, expect, test } from "bun:test";
import { resolveMediaFileName, type FileNameSources } from "@/lib/remote-media/file-name";

const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

const resolve = (overrides: Partial<FileNameSources> & { path?: string } = {}) =>
  resolveMediaFileName({
    contentDisposition: null,
    contentType: null,
    url: new URL(overrides.path ?? "/", "https://example.com"),
    data: new Uint8Array([1, 2, 3]),
    ...overrides,
  });

describe("which source wins", () => {
  const all = { requested: "mine.png", contentDisposition: 'attachment; filename="header.png"', path: "/url.png" };

  test("the requested name", () => expect(resolve(all)).toBe("mine.png"));
  test("then Content-Disposition", () => expect(resolve({ ...all, requested: undefined })).toBe("header.png"));
  test("then the URL, without query or trailing slash", () =>
    expect(resolve({ path: "/a/url.png/?size=2#x" })).toBe("url.png"));
  test("then a hash of the bytes, stable for the same content", () => {
    expect(resolve()).toMatch(/^media-[0-9a-f]{8}$/);
    expect(resolve()).toBe(resolve());
    expect(resolve({ data: new Uint8Array([4]) })).not.toBe(resolve());
  });
  test("a source that sanitises to nothing is skipped", () =>
    expect(resolve({ requested: " .. ", contentDisposition: 'inline; filename="///"', path: "/url.png" })).toBe("url.png"));
});

describe("Content-Disposition", () => {
  test.each([
    ['attachment; filename="my cat.png"', "my cat.png"],
    ["attachment; filename=cat.png; size=3", "cat.png"],
    ['inline; filename="a;b \\"c\\".png"', 'a;b "c".png'],
    ["attachment; filename=\"fallback.png\"; filename*=UTF-8''%C5%BC%C3%B3%C5%82w.png", "żółw.png"],
    ["ATTACHMENT; FILENAME=CAT.PNG", "CAT.PNG"],
  ])("%s", (header, expected) => expect(resolve({ contentDisposition: header })).toBe(expected));

  test("without a filename falls through to the URL", () =>
    expect(resolve({ contentDisposition: "attachment", path: "/u.png" })).toBe("u.png"));
});

describe("sanitising", () => {
  test("percent-decodes the URL segment", () => expect(resolve({ path: "/my%20cat.png" })).toBe("my cat.png"));
  test("keeps a malformed escape as is", () => expect(resolve({ path: "/100%.png" })).toBe("100%.png"));
  test.each([
    ["../../etc/cat.png", "cat.png"],
    ["c:\\dir\\cat.png", "cat.png"],
    [".hidden.png", "hidden.png"],
    ["a\u0000b\n.png", "ab.png"],
  ])("%j becomes %s", (requested, expected) => expect(resolve({ requested })).toBe(expected));
  test("decoded slashes cannot make a path", () => expect(resolve({ path: "/..%2F..%2Fcat.png" })).toBe("cat.png"));

  test("caps the length in bytes, keeping the extension and whole characters", () => {
    const name = resolve({ requested: `${"ż".repeat(200)}.png` });
    expect(Buffer.byteLength(name)).toBeLessThanOrEqual(100);
    expect(name).toMatch(/^ż+\.png$/);
  });
  test("caps a long name without an extension", () =>
    expect(resolve({ requested: "a".repeat(200) })).toHaveLength(100));
});

describe("missing extension", () => {
  test("comes from Content-Type, ignoring parameters and case", () =>
    expect(resolve({ requested: "cat", contentType: "Image/JPEG; q=1" })).toBe("cat.jpg"));
  test.each([null, "application/octet-stream", "text/plain"])("comes from the bytes when Content-Type is %s", (contentType) =>
    expect(resolve({ requested: "cat", contentType, data: PNG })).toBe("cat.png"));
  test("is added after a non-media extension", () =>
    expect(resolve({ path: "/image.php", contentType: "image/gif" })).toBe("image.php.gif"));
  test("is added to the hash fallback", () =>
    expect(resolve({ contentType: "audio/mpeg" })).toMatch(/^media-[0-9a-f]{8}\.mp3$/));
  test("an existing media extension is kept", () =>
    expect(resolve({ requested: "cat.JPEG", contentType: "image/png" })).toBe("cat.JPEG"));
  test("stays missing when nothing identifies the file", () => expect(resolve({ requested: "cat" })).toBe("cat"));
});
