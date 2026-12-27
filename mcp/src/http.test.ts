// Copyright 2026 Archont Soft Daniel Klimuntowski
// Licensed under the Elastic License 2.0 — see LICENSE in the repository root.
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { readdirSync } from "node:fs";
import type { Server } from "node:http";
import type { AddressInfo } from "node:net";
import { loadSkills, TRIAL_SUFFIX } from "./skills.js";

const PUBLIC_URL = "https://mcp.example.com";
const MODERN = "2026-07-28";

// Stands in for the REST API: accepts any key but "bad", and answers with the key it was called with.
const api = Bun.serve({
  port: 0,
  fetch(req) {
    const key = req.headers.get("authorization")?.replace("Bearer ", "");
    if (key === "bad") return Response.json({ error: "nope" }, { status: 401 });
    if (new URL(req.url).pathname === "/v1/decks/missing") return Response.json({ error: "deck not found" }, { status: 404 });
    return Response.json({ id: "1", name: `deck of ${key}` });
  },
});

let server: Server;
let base: string;

beforeAll(async () => {
  // The modules read these when they load, so they are imported afterwards.
  process.env["API_URL"] = `http://localhost:${api.port}`;
  process.env["MCP_PUBLIC_URL"] = PUBLIC_URL;
  process.env["OAUTH_ISSUER"] = "https://example.com";
  const { startHttpServer } = await import("./http.js");
  server = await startHttpServer(0);
  if (!server.listening) await new Promise((resolve) => server.once("listening", resolve));
  base = `http://localhost:${(server.address() as AddressInfo).port}`;
});

afterAll(() => {
  server.close();
  void api.stop(true);
});

function post(path: string, method: string, params: Record<string, unknown>, headers: Record<string, string>) {
  return fetch(base + path, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Accept: "application/json, text/event-stream",
      Authorization: "Bearer ak_test",
      ...headers,
    },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
  });
}

async function rpc(res: Response): Promise<any> {
  const body = await res.text();
  return JSON.parse(body.startsWith("{") ? body : /^data: (.*)$/m.exec(body)![1]!);
}

/** A request the way pre-2026 clients send it. */
const legacy = async (path: string, method: string, params = {}) =>
  rpc(await post(path, method, params, { "MCP-Protocol-Version": "2025-03-26" }));

/** A request the way protocol 2026-07-28 clients send it. */
async function modern(method: string, params: Record<string, unknown> = {}, headers: Record<string, string> = {}) {
  const _meta = {
    "io.modelcontextprotocol/protocolVersion": MODERN,
    "io.modelcontextprotocol/clientInfo": { name: "test", version: "1" },
    "io.modelcontextprotocol/clientCapabilities": {},
  };
  const name = (params["name"] ?? params["uri"]) as string | undefined;
  return rpc(
    await post("/mcp/v2", method, { ...params, _meta }, {
      "MCP-Protocol-Version": MODERN,
      "Mcp-Method": method,
      ...(name ? { "Mcp-Name": name } : {}),
      ...headers,
    })
  );
}

const withoutDialect = (tools: any[]) =>
  tools.map(({ name, description, inputSchema: { $schema: _, ...inputSchema } }) => ({ name, description, inputSchema }));

describe("tools", () => {
  test("v2 offers the same tools as v1, to old and new clients", async () => {
    const v1 = withoutDialect((await legacy("/mcp", "tools/list")).result.tools);
    expect(v1.length).toBeGreaterThan(0);
    expect(withoutDialect((await legacy("/mcp/v2", "tools/list")).result.tools)).toEqual(v1);
    expect(withoutDialect((await modern("tools/list")).result.tools)).toEqual(v1);
  });

  test("v2 calls the REST API with the caller's own key", async () => {
    const keys = ["ak_a", "ak_b", "ak_c"];
    const answers = await Promise.all(
      keys.map((key) =>
        modern("tools/call", { name: "get_deck", arguments: { id: "1" } }, { Authorization: `Bearer ${key}` })
      )
    );
    expect(answers.map((a) => JSON.parse(a.result.content[0].text).name)).toEqual(keys.map((k) => `deck of ${k}`));
  });

  test("v2 reports invalid arguments and REST API errors", async () => {
    const invalid = await modern("tools/call", { name: "get_due_cards", arguments: { deckId: "1", limit: 21 } });
    expect(JSON.stringify(invalid)).toContain("less than or equal to 20");
    const failed = await modern("tools/call", { name: "get_deck", arguments: { id: "missing" } });
    expect(failed.result).toMatchObject({ isError: true, content: [{ text: "deck not found" }] });
  });
});

describe("skills on v2", () => {
  const folders = readdirSync(`${import.meta.dir}/../../skills`).filter((name) => !name.startsWith("."));
  const served = folders.map((folder) => folder + TRIAL_SUFFIX).sort();

  test("every skill in the repo is valid", async () => {
    await loadSkills({ strict: true });
  });

  test("the server declares and lists all of them, without packaged archives", async () => {
    const { capabilities, supportedVersions } = (await modern("server/discover")).result;
    expect(supportedVersions).toContain(MODERN);
    expect(capabilities.resources).toBeDefined();
    expect(capabilities.extensions).toHaveProperty(["io.modelcontextprotocol/skills"]);

    const { skills } = (await modern("skills/list")).result;
    expect(skills.map((s: any) => s.uri).sort()).toEqual(served.map((name) => `skill://${name}/SKILL.md`));
    expect(skills.map((s: any) => s.frontmatter.name).sort()).toEqual(served);
    expect(skills.flatMap((s: any) => s.resources).filter((r: any) => r.uri.endsWith(".skill"))).toEqual([]);
  });

  test("the served files match their digests", async () => {
    for (const listed of (await modern("skills/list")).result.skills) {
      const { skill } = (await modern("skills/get", { uri: listed.uri })).result;
      expect(skill).toEqual(listed);
      for (const { uri, digest, size } of skill.resources) {
        const [file] = (await modern("resources/read", { uri })).result.contents;
        const bytes = Buffer.from(file.text ?? file.blob, file.text === undefined ? "base64" : "utf8");
        expect(bytes.length).toBe(size);
        if (uri === skill.uri) expect(file.text).toContain(`\nname: ${skill.frontmatter.name}\n`);
        expect(`sha256:${new Bun.CryptoHasher("sha256").update(bytes).digest("hex")}`).toBe(digest);
      }
    }
  });
});

describe("endpoints", () => {
  test("clients that still use initialize work on v2", async () => {
    for (const protocolVersion of ["2025-03-26", "2025-06-18", "2025-11-25"]) {
      const params = { protocolVersion, capabilities: {}, clientInfo: { name: "test", version: "1" } };
      expect((await legacy("/mcp/v2", "initialize", params)).result.protocolVersion).toBe(protocolVersion);
    }
  });

  test("each endpoint sends clients to its own OAuth resource", async () => {
    const metadata = `${PUBLIC_URL}/.well-known/oauth-protected-resource`;
    for (const [path, url] of [["/mcp", metadata], ["/mcp/v2", `${metadata}/mcp/v2`]] as const) {
      for (const Authorization of ["", "Bearer bad"]) {
        const res = await post(path, "tools/list", {}, { Authorization });
        expect(res.status).toBe(401);
        expect(res.headers.get("www-authenticate")).toStartWith(`Bearer resource_metadata="${url}"`);
      }
      const { resource } = (await (await fetch(url.replace(PUBLIC_URL, base))).json()) as { resource: string };
      expect(resource).toBe(PUBLIC_URL + path);
    }
  });

  test("GET is refused, as there are no sessions", async () => {
    for (const path of ["/mcp", "/mcp/v2"]) {
      expect((await fetch(base + path, { headers: { Authorization: "Bearer ak_test" } })).status).toBe(405);
    }
  });
});
