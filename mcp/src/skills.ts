// Copyright 2026 Archont Soft Daniel Klimuntowski
// Licensed under the Elastic License 2.0 — see LICENSE in the repository root.
import { existsSync } from "node:fs";
import { SkillsExtension, type SkillCatalog, type SkillCatalogOptions } from "@modelcontextprotocol/server/ext/skills";
import { nodeSkillFiles } from "@modelcontextprotocol/server/ext/skills/node";

// The repo's skills/ folder is the only source. The Docker image copies it to mcp/skills, inside the
// one folder that hosted deployments take from this image.
const IMAGE_DIR = `${import.meta.dir}/../skills`;
const SKILLS_DIR = existsSync(IMAGE_DIR) ? IMAGE_DIR : `${import.meta.dir}/../../skills`;

// While /mcp/v2 is on trial, its skills carry a suffix so they can't be confused with installed copies.
// Drop it, and the renaming below, when v2 moves to /mcp.
export const TRIAL_SUFFIX = "-mcp-v2";

const toSource = (path: string) => path.replace(new RegExp(`^([^/]+)${TRIAL_SUFFIX}(?=/|$)`), "$1");

function renameSkill(skillMd: Uint8Array): Uint8Array {
  const text = new TextDecoder().decode(skillMd);
  return new TextEncoder().encode(text.replace(/^(name: *)(\S+)$/m, `$1$2${TRIAL_SUFFIX}`));
}

/** Loads every skill in skills/. Packaged .skill archives and dotfiles are for people, not for MCP clients. */
export function loadSkills(options?: SkillCatalogOptions): Promise<SkillCatalog> {
  const files = nodeSkillFiles(SKILLS_DIR);
  return SkillsExtension.load(
    {
      list: async (dir) =>
        (await files.list(toSource(dir)))
          .filter(({ name }) => !name.endsWith(".skill") && !name.startsWith("."))
          .map((entry) => (dir === "" ? { ...entry, name: entry.name + TRIAL_SUFFIX } : entry)),
      read: async (path) => {
        const content = await files.read(toSource(path));
        return /^[^/]+\/SKILL\.md$/.test(path) ? renameSkill(content) : content;
      },
    },
    // The skills are public and only change with a release.
    { cacheHint: { ttlMs: 5 * 60_000, cacheScope: "public" }, ...options }
  );
}
