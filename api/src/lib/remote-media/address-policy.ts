// Copyright 2026 Archont Soft Daniel Klimuntowski
// Licensed under the Elastic License 2.0 — see LICENSE in the repository root.
import { parse } from "ipaddr.js";
import { isIP } from "node:net";
import { BLOCKED_ADDRESSES } from "./blocked-addresses";

/** Which hosts and addresses a server-side fetch may reach (SSRF protection): the public internet only. */

export function isPublicAddress(address: string): boolean {
  if (!isIP(address) || BLOCKED_ADDRESSES.includes(address)) return false;
  // "unicast" is what is left after every special-purpose range: private, loopback, link-local, mapped, tunnels.
  return parse(address).range() === "unicast";
}

const INTERNAL_SUFFIXES = [".localhost", ".local", ".internal", ".home.arpa"];

/** Names that only mean something inside a network: localhost, single labels (docker services) and local domains. */
export function isInternalHostname(hostname: string): boolean {
  const host = hostname.toLowerCase().replace(/\.+$/, "");
  if (isIP(host)) return false; // literals are judged by isPublicAddress
  return !host.includes(".") || INTERNAL_SUFFIXES.some((suffix) => host.endsWith(suffix));
}
