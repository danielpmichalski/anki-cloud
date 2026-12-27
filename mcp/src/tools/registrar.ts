// Copyright 2026 Archont Soft Daniel Klimuntowski
// Licensed under the Elastic License 2.0 — see LICENSE in the repository root.
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";

/** What the tool files need from a server. SDK v1 servers have it; v2.ts adapts SDK v2 servers to it. */
export type ToolRegistrar = Pick<McpServer, "tool">;
