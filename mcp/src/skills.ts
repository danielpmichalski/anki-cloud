// Copyright 2026 Archont Soft Daniel Klimuntowski
// Licensed under the Elastic License 2.0 — see LICENSE in the repository root.
import { existsSync } from "node:fs";
import { SkillsExtension, type SkillCatalog, type SkillCatalogOptions } from "@modelcontextprotocol/server/ext/skills";
import { nodeSkillFiles } from "@modelcontextprotocol/server/ext/skills/node";

// The repo's skills/ folder is the only source. The Docker image copies it to mcp/skills, inside the
// one folder that hosted deployments take from this image.
const IMAGE_DIR = `${import.meta.dir}/../skills`;
const SKILLS_DIR = existsSync(IMAGE_DIR) ? IMAGE_DIR : `${import.meta.dir}/../../skills`;

/** Loads every skill in skills/. Packaged .skill archives and dotfiles are for people, not for MCP clients. */
export function loadSkills(options?: SkillCatalogOptions): Promise<SkillCatalog> {
  const files = nodeSkillFiles(SKILLS_DIR);
  return SkillsExtension.load(
    {
      list: async (dir) =>
        (await files.list(dir)).filter(({ name }) => !name.endsWith(".skill") && !name.startsWith(".")),
      read: (path) => files.read(path),
    },
    // The skills are public and only change with a release.
    { cacheHint: { ttlMs: 5 * 60_000, cacheScope: "public" }, ...options }
  );
}
