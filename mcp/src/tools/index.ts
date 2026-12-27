// Copyright 2026 Archont Soft Daniel Klimuntowski
// Licensed under the Elastic License 2.0 — see LICENSE in the repository root.
import { registerDeckTools } from "./decks.js";
import { registerMediaTools } from "./media.js";
import { registerNoteTools } from "./notes.js";
import type { ToolRegistrar } from "./registrar.js";
import { registerReviewTools } from "./review.js";

export type { ToolRegistrar };

export function registerTools(server: ToolRegistrar): void {
  registerDeckTools(server);
  registerNoteTools(server);
  registerReviewTools(server);
  registerMediaTools(server);
}
