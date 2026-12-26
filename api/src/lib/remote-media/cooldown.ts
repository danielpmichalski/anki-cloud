// Copyright 2026 Archont Soft Daniel Klimuntowski
// Licensed under the Elastic License 2.0 — see LICENSE in the repository root.
import { DownloadError } from "./errors";

/**
 * Honours Retry-After: a host that asked us to wait gets no more requests until then. Shared by all users, since
 * the remote server limits this server's address, not the user. In memory, so a restart forgets it.
 */

const MAX_WAIT_SECONDS = 3600;
const MAX_HOSTS = 1000;
const until = new Map<string, number>();

const rateLimited = (seconds: number) =>
  new DownloadError("rate_limited", `the server is limiting downloads, try again in ${seconds} seconds`, seconds);

/** Throws while `host` is cooling down. */
export function checkCooldown(host: string): void {
  const seconds = Math.ceil(((until.get(host) ?? 0) - Date.now()) / 1000);
  if (seconds > 0) throw rateLimited(seconds);
  until.delete(host);
}

/** Remember the wait asked for by a Retry-After value (seconds or HTTP date); undefined if there is none. */
export function startCooldown(host: string, retryAfter: string | undefined): DownloadError | undefined {
  if (!retryAfter) return;
  const value = retryAfter.trim();
  const asked = /^\d+$/.test(value) ? Number(value) : Math.ceil((Date.parse(value) - Date.now()) / 1000);
  if (!(asked > 0)) return;
  const seconds = Math.min(asked, MAX_WAIT_SECONDS);
  if (until.size >= MAX_HOSTS) until.delete(until.keys().next().value!);
  until.set(host, Date.now() + seconds * 1000);
  return rateLimited(seconds);
}
