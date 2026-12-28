// Copyright 2026 Archont Soft Daniel Klimuntowski
// Licensed under the Elastic License 2.0 — see LICENSE in the repository root.
import { toNodeHandler, type NodeMcpRequestHandler } from "@modelcontextprotocol/node";
import { createMcpHandler, McpServer } from "@modelcontextprotocol/server";
import { z, type ZodRawShape } from "zod";
import { zodToJsonSchema } from "zod-to-json-schema";
import { VERSION } from "./server.js";
import { loadSkills } from "./skills.js";
import { registerTools, type ToolRegistrar } from "./tools/index.js";

/** A zod 3 shape as SDK v2 wants it: v2 reads JSON Schema from the schema itself, which zod 3 cannot provide. */
function toInputSchema(shape: ZodRawShape) {
  const schema = z.object(shape);
  const { $schema: _, ...jsonSchema } = zodToJsonSchema(schema, { strictUnions: true }) as Record<string, unknown>;
  const toJson = () => jsonSchema;
  return { "~standard": { ...schema["~standard"], jsonSchema: { input: toJson, output: toJson } } };
}

/** Lets the tools written for SDK v1 (`server.tool(...)`) register on an SDK v2 server, so both share one definition. */
function v1ToolRegistrar(server: McpServer): ToolRegistrar {
  const tool = (name: string, description: string, shape: ZodRawShape, handler: (args: any) => Promise<any>) =>
    server.registerTool(name, { description, inputSchema: toInputSchema(shape) }, (args: unknown) => handler(args));
  return { tool: tool as unknown as ToolRegistrar["tool"] };
}

/** MCP over SDK v2: protocol 2026-07-28 plus the older revisions, the same tools as over stdio, and the skills. */
export async function createV2Handler(): Promise<NodeMcpRequestHandler> {
  const skills = await loadSkills();
  const handler = createMcpHandler(
    () => {
      const server = new McpServer({ name: "anki-cloud", version: VERSION }, { extensions: [skills] });
      registerTools(v1ToolRegistrar(server));
      return server;
    },
    { onerror: (err) => console.error("mcp request failed", err) }
  );
  return toNodeHandler(handler);
}
