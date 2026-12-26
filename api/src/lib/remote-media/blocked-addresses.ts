// Copyright 2026 Archont Soft Daniel Klimuntowski
// Licensed under the Elastic License 2.0 — see LICENSE in the repository root.

/**
 * Addresses to refuse although IANA's ranges call them public. Matched as exact strings, so an IPv6 entry
 * must be written in its compressed lower-case form.
 */
export const BLOCKED_ADDRESSES: readonly string[] = [
  "168.63.129.16", // Azure platform endpoint, reachable only from inside its cloud
];
