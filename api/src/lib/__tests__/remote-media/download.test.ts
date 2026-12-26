// Copyright 2026 Archont Soft Daniel Klimuntowski
// Licensed under the Elastic License 2.0 — see LICENSE in the repository root.
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { gzipSync } from "node:zlib";
import net from "node:net";
import { downloadFile, type DownloadDeps } from "@/lib/remote-media/download";
import { fetchRemoteMedia } from "@/lib/remote-media";

// The server runs on loopback, which the real address policy refuses, so these tests resolve a fake
// public-looking name to it and allow that one address.
const LIMITS = { maxBytes: 1000, timeoutMs: 1000, maxRedirects: 2 };
const local: Partial<DownloadDeps> = {
  resolve: async () => [{ address: "127.0.0.1", family: 4 }],
  isAllowedAddress: (a) => a === "127.0.0.1",
  env: {},
};

let server: ReturnType<typeof Bun.serve>;
let truncating: net.Server;
let base: string;
// Headers are copied while the request is live; Bun drops them once it has been answered.
let requests: Headers[] = [];

const redirect = (location: string) => new Response(null, { status: 302, headers: { location } });
const stream = (chunks: number) =>
  new ReadableStream({
    start(controller) {
      for (let i = 0; i < chunks; i++) controller.enqueue(new Uint8Array(400));
      controller.close();
    },
  });

beforeAll(async () => {
  server = Bun.serve({
    port: 0,
    hostname: "127.0.0.1",
    async fetch(req) {
      requests.push(new Headers(req.headers));
      const { pathname, searchParams } = new URL(req.url);
      switch (pathname) {
        case "/cat":
          return new Response("meow", {
            headers: { "content-type": "image/png", "content-disposition": 'inline; filename="tom"' },
          });
        case "/limited":
          return new Response(null, { status: 429, headers: { "retry-after": searchParams.get("after")! } });
        case "/hop":
          return redirect(`/hop?n=${Number(searchParams.get("n") ?? 0) + 1}`);
        case "/twice":
          return redirect("/once");
        case "/once":
          return redirect("/cat");
        case "/to":
          return redirect(searchParams.get("url")!);
        case "/big":
          return new Response(new Uint8Array(1001));
        case "/big-chunked":
          return new Response(stream(4));
        case "/gzip":
          return new Response(gzipSync("hello"), { headers: { "content-encoding": "gzip" } });
        case "/bomb":
          return new Response(gzipSync(Buffer.alloc(100_000)), { headers: { "content-encoding": "gzip" } });
        case "/weird":
          return new Response("x", { headers: { "content-encoding": "compress" } });
        case "/slow":
          await Bun.sleep(3000);
          return new Response("late");
        default:
          return new Response("nope", { status: 404 });
      }
    },
  });
  base = `http://files.example.com:${server.port}`;

  truncating = net.createServer((socket) =>
    socket.once("data", () => socket.end("HTTP/1.1 200 OK\r\nContent-Length: 100\r\nConnection: close\r\n\r\nshort"))
  );
  await new Promise<void>((done) => truncating.listen(0, "127.0.0.1", done));
});

afterAll(() => {
  server.stop(true);
  truncating.close();
});

const get = (path: string, deps = local, limits = LIMITS) => downloadFile(base + path, limits, deps);
const text = (data: Uint8Array) => new TextDecoder().decode(data);

describe("downloadFile", () => {
  test("returns the bytes and the headers that name the file", async () => {
    const file = await get("/cat");
    expect(text(file.data)).toBe("meow");
    expect(file.contentType).toBe("image/png");
    expect(file.contentDisposition).toBe('inline; filename="tom"');
    expect(file.finalUrl.href).toBe(`${base}/cat`);
  });

  test("sends the real host name and a generic User-Agent", async () => {
    requests = [];
    await get("/cat");
    expect(requests[0]!.get("host")).toBe(`files.example.com:${server.port}`);
    expect(requests[0]!.get("user-agent")).toBe("media-fetcher/1.0 (https://github.com/danielpmichalski/anki-cloud)");
  });

  test("follows redirects up to the limit", async () => {
    expect((await get("/twice")).finalUrl.pathname).toBe("/cat");
  });

  test("gives up after too many redirects", async () => {
    requests = [];
    await expect(get("/hop")).rejects.toMatchObject({ reason: "fetch_failed", message: "too many redirects" });
    expect(requests).toHaveLength(LIMITS.maxRedirects + 1);
  });

  test.each([
    ["seconds", "600", 600],
    ["an HTTP date", new Date(Date.now() + 120_000).toUTCString(), 120],
    ["a very long wait, capped", "999999", 3600],
  ])("honours Retry-After given as %s", async (label, after, expected) => {
    // A host of its own, as the cooldown outlives the test.
    const origin = `http://${label.replace(/\W+/g, "-")}.example.com:${server.port}`;
    const error = await downloadFile(`${origin}/limited?after=${encodeURIComponent(after)}`, LIMITS, local).catch((e) => e);
    expect(error.reason).toBe("rate_limited");
    expect(Math.abs(error.retryAfterSeconds - expected)).toBeLessThanOrEqual(2);
    expect(error.message).toContain(`try again in ${error.retryAfterSeconds} seconds`);

    requests = [];
    await expect(downloadFile(`${origin}/cat`, LIMITS, local)).rejects.toMatchObject({ reason: "rate_limited" });
    expect(requests).toHaveLength(0);
  });

  test("decompresses", async () => {
    expect(text((await get("/gzip")).data)).toBe("hello");
  });

  test.each(["/big", "/big-chunked", "/bomb"])("refuses %s as too large", async (path) => {
    await expect(get(path)).rejects.toMatchObject({ reason: "too_large" });
  });

  test.each(["/weird", "/missing"])("fails on %s", async (path) => {
    await expect(get(path)).rejects.toMatchObject({ reason: "fetch_failed" });
  });

  test("fails on a body shorter than announced", async () => {
    const { port } = truncating.address() as net.AddressInfo;
    await expect(downloadFile(`http://files.example.com:${port}/`, LIMITS, local)).rejects.toMatchObject({
      reason: "fetch_failed",
    });
  });

  test("times out", async () => {
    await expect(get("/slow", local, { ...LIMITS, timeoutMs: 100 })).rejects.toMatchObject({ reason: "timeout" });
  });

  test("times out while resolving", async () => {
    const deps = { ...local, resolve: () => new Promise<never>(() => {}) };
    await expect(get("/cat", deps, { ...LIMITS, timeoutMs: 100 })).rejects.toMatchObject({ reason: "timeout" });
  });
});

describe("what downloadFile refuses to reach", () => {
  const refused = async (url: string, deps: Partial<DownloadDeps> = local) => {
    requests = [];
    await expect(downloadFile(url, LIMITS, deps)).rejects.toMatchObject({ reason: "url_not_allowed" });
    return requests.length;
  };

  test.each(["not a url", "file:///etc/passwd", "ftp://example.com/a.png", "data:image/png;base64,AAAA", "http://u:p@example.com/"])(
    "%s",
    async (url) => expect(await refused(url)).toBe(0)
  );

  // Real address policy and no network: none of these may get as far as a connection.
  test.each([
    "http://127.0.0.1/", "http://2130706433/", "http://0x7f.1/", "http://[::1]/", "http://[::ffff:127.0.0.1]/",
    "http://169.254.169.254/latest/meta-data/", "http://localhost/", "http://sync-server:8080/",
  ])("%s", async (url) => expect(await refused(url, { env: {} })).toBe(0));

  test("a public name that resolves to a private address, even among public ones", async () => {
    const resolve = async () => [{ address: "1.1.1.1", family: 4 }, { address: "10.0.0.5", family: 4 }];
    await refused("http://files.example.com/", { resolve, env: {} });
  });

  test("a name that does not resolve, with the same message as a private one", async () => {
    const resolve = async () => Promise.reject(new Error("ENOTFOUND"));
    await expect(downloadFile("http://files.example.com/", LIMITS, { resolve, env: {} })).rejects.toThrow(
      "URL not allowed or host not found"
    );
  });

  test("a redirect to a forbidden address", async () => {
    expect(await refused(`${base}/to?url=http://10.0.0.1/`)).toBe(1);
  });

  test("a redirect to another scheme", async () => {
    expect(await refused(`${base}/to?url=file:///etc/passwd`)).toBe(1);
  });

  test("anything when a proxy is configured, as the proxy would resolve names itself", async () => {
    requests = [];
    await expect(get("/cat", { ...local, env: { HTTPS_PROXY: "http://proxy:3128" } })).rejects.toMatchObject({
      reason: "unavailable",
    });
    expect(requests).toHaveLength(0);
  });
});

describe("fetchRemoteMedia", () => {
  test("names the file from the response", async () => {
    const file = await fetchRemoteMedia(`${base}/once`, undefined, local, LIMITS);
    expect(file.name).toBe("tom.png");
    expect(text(file.data)).toBe("meow");
  });

  test("prefers the requested name", async () => {
    expect((await fetchRemoteMedia(`${base}/cat`, "felix.png", local, LIMITS)).name).toBe("felix.png");
  });
});
