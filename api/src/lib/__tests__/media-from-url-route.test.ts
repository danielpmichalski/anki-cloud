// Copyright 2026 Archont Soft Daniel Klimuntowski
// Licensed under the Elastic License 2.0 — see LICENSE in the repository root.
import { afterEach, beforeAll, describe, expect, spyOn, test, type Mock } from "bun:test";
import { createHash } from "node:crypto";

// In-memory database with the real migrations applied; set before @anki-cloud/db is first imported.
process.env.DATABASE_URL = ":memory:";

let router: (typeof import("@/routes/media"))["mediaRouter"];
let remote: typeof import("@/lib/remote-media");
let sidecar: (typeof import("@/lib/sidecar"))["sidecar"];
const spies: Mock<any>[] = [];

const KEY = "ak_media_from_url_test";

beforeAll(async () => {
  const dbm = await import("@anki-cloud/db");
  const { migrate } = await import("drizzle-orm/bun-sqlite/migrator");
  migrate(dbm.db, { migrationsFolder: `${import.meta.dir}/../../../../db/src/migrations` });
  const now = new Date();
  await dbm.db.insert(dbm.user).values({ id: "url-user", name: "Url", email: "url@example.com", emailVerified: true, createdAt: now, updatedAt: now });
  await dbm.db.insert(dbm.userApiKey).values({ id: "url-key", userId: "url-user", keyHash: createHash("sha256").update(KEY).digest("hex"), label: "test", createdAt: now });
  router = (await import("@/routes/media")).mediaRouter;
  remote = await import("@/lib/remote-media");
  sidecar = (await import("@/lib/sidecar")).sidecar;
});

afterEach(() => {
  for (const spy of spies.splice(0)) spy.mockRestore();
});

const post = (body: unknown, key: string | null = KEY) =>
  router.request("/media/from-url", {
    method: "POST",
    headers: { "Content-Type": "application/json", ...(key ? { Authorization: `Bearer ${key}` } : {}) },
    body: JSON.stringify(body),
  });

const stubDownload = (impl: typeof remote.fetchRemoteMedia) => {
  const spy = spyOn(remote, "fetchRemoteMedia").mockImplementation(impl);
  spies.push(spy);
  return spy;
};

const stubStorage = () => {
  const spy = spyOn(sidecar, "addMedia").mockImplementation(async () =>
    Response.json({ name: "cat.png", added: true, mimeType: "image/png", size: 3 }, { status: 201 })
  );
  spies.push(spy);
  return spy;
};

describe("POST /media/from-url", () => {
  test("downloads, stores and returns the snippet", async () => {
    const data = new Uint8Array([1, 2, 3]);
    const download = stubDownload(async () => ({ name: "Cat.png", data }));
    const store = stubStorage();

    const res = await post({ url: "https://example.com/Cat.png", name: "Cat" });

    expect(res.status).toBe(201);
    expect(await res.json()).toEqual({ name: "cat.png", added: true, mimeType: "image/png", size: 3, html: '<img src="cat.png">' });
    expect(download).toHaveBeenCalledWith("https://example.com/Cat.png", "Cat");
    expect(store).toHaveBeenCalledWith("url@example.com", "Cat.png", data);
  });

  test("requires authentication", async () => {
    expect((await post({ url: "https://example.com/a.png" }, null)).status).toBe(401);
  });

  test.each([{}, { url: "" }, { url: "https://example.com/a.png", name: "" }])("rejects body %j", async (body) => {
    expect((await post(body)).status).toBe(400);
  });

  test("refuses an internal address without storing anything", async () => {
    const store = stubStorage();
    const res = await post({ url: "http://169.254.169.254/latest/meta-data/" });
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: expect.any(String) });
    expect(store).not.toHaveBeenCalled();
  });

  test.each([
    ["url_not_allowed", 400],
    ["too_large", 413],
    ["fetch_failed", 502],
    ["unavailable", 503],
    ["timeout", 504],
  ] as const)("maps %s to %i", async (reason, status) => {
    stubDownload(async () => {
      throw new remote.DownloadError(reason, "why");
    });
    const res = await post({ url: "https://example.com/a.png" });
    expect(res.status).toBe(status);
    expect(await res.json()).toEqual({ error: "why" });
  });

  // Last: it uses up this user's allowance.
  test("limits downloads per user", async () => {
    stubDownload(async () => {
      throw new remote.DownloadError("fetch_failed", "why");
    });
    let status = 0;
    for (let i = 0; i <= 300 && status !== 429; i++) status = (await post({ url: "https://example.com/a.png" })).status;
    expect(status).toBe(429);
  });
});
