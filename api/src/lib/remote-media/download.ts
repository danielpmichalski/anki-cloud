// Copyright 2026 Archont Soft Daniel Klimuntowski
// Licensed under the Elastic License 2.0 — see LICENSE in the repository root.
import http, { type IncomingMessage } from "node:http";
import https from "node:https";
import { lookup } from "node:dns/promises";
import { isIP, type LookupFunction } from "node:net";
import { isInternalHostname, isPublicAddress } from "./address-policy";
import { checkCooldown, startCooldown } from "./cooldown";
import { DownloadError, fetchFailed } from "./errors";
import { readBody } from "./read-body";

export type Address = { address: string; family: number };

export type DownloadLimits = { maxBytes: number; timeoutMs: number; maxRedirects: number };

/** What the download touches outside this module; tests replace these to reach a local server. */
export type DownloadDeps = {
  resolve: (hostname: string) => Promise<Address[]>;
  isAllowedAddress: (address: string) => boolean;
  env: Record<string, string | undefined>;
};

export type Downloaded = {
  data: Uint8Array;
  /** URL of the response that carried the file, after redirects. */
  finalUrl: URL;
  contentType: string | null;
  contentDisposition: string | null;
};

const defaultDeps: DownloadDeps = {
  resolve: (hostname) => lookup(hostname, { all: true }),
  isAllowedAddress: isPublicAddress,
  env: process.env,
};

const USER_AGENT = "media-fetcher/1.0 (https://github.com/danielpmichalski/anki-cloud)";
const REDIRECTS = new Set([301, 302, 303, 307, 308]);
const PROXY_VARS = ["HTTP_PROXY", "HTTPS_PROXY", "ALL_PROXY", "http_proxy", "https_proxy", "all_proxy"];

const notAllowed = () => new DownloadError("url_not_allowed", "URL not allowed or host not found");

/**
 * GET a file from a user-supplied URL. Only http(s) to public addresses: every hop is resolved, checked
 * and then connected to exactly the checked address, so DNS cannot change its answer in between.
 */
export async function downloadFile(
  url: string,
  limits: DownloadLimits,
  overrides: Partial<DownloadDeps> = {}
): Promise<Downloaded> {
  const deps = { ...defaultDeps, ...overrides };
  // A proxy would resolve the name itself and bypass the address check.
  if (PROXY_VARS.some((name) => deps.env[name])) {
    throw new DownloadError("unavailable", "downloading from URLs is not available on this server");
  }

  const signal = AbortSignal.timeout(limits.timeoutMs);
  try {
    return await follow(parseUrl(url), limits, deps, signal);
  } catch (error) {
    if (signal.aborted) throw new DownloadError("timeout", "timed out downloading the file");
    throw error instanceof DownloadError ? error : fetchFailed();
  }
}

function parseUrl(input: string, base?: URL): URL {
  let url: URL;
  try {
    url = new URL(input, base);
  } catch {
    throw new DownloadError("url_not_allowed", "not a valid URL");
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") {
    throw new DownloadError("url_not_allowed", "only http and https URLs are supported");
  }
  if (url.username || url.password) {
    throw new DownloadError("url_not_allowed", "URLs with a user name or password are not supported");
  }
  return url;
}

async function follow(start: URL, limits: DownloadLimits, deps: DownloadDeps, signal: AbortSignal): Promise<Downloaded> {
  let url = start;
  for (let redirects = 0; redirects <= limits.maxRedirects; redirects++) {
    const addresses = await checkedAddresses(url, deps, signal);
    checkCooldown(url.host);
    const res = await request(url, addresses, signal);
    try {
      const status = res.statusCode ?? 0;
      if (REDIRECTS.has(status) && res.headers.location) {
        url = parseUrl(res.headers.location, url);
        continue;
      }
      if (status === 429 || status === 503) {
        const limited = startCooldown(url.host, res.headers["retry-after"]);
        if (limited) throw limited;
      }
      if (status !== 200) throw fetchFailed(`the server returned HTTP ${status}`);
      return {
        data: await readBody(res, limits.maxBytes),
        finalUrl: url,
        contentType: res.headers["content-type"] ?? null,
        contentDisposition: res.headers["content-disposition"] ?? null,
      };
    } finally {
      res.destroy();
    }
  }
  throw fetchFailed("too many redirects");
}

/** Resolve the host of `url`; refuses it if any of its addresses is not allowed. */
async function checkedAddresses(url: URL, deps: DownloadDeps, signal: AbortSignal): Promise<Address[]> {
  const host = bareHostname(url);
  const family = isIP(host);
  if (!family && isInternalHostname(host)) throw notAllowed();

  const addresses = family
    ? [{ address: host, family }]
    : await abortable(deps.resolve(host), signal).catch(() => {
        throw notAllowed();
      });
  if (!addresses.length || !addresses.every((a) => deps.isAllowedAddress(a.address))) throw notAllowed();
  return addresses;
}

const bareHostname = (url: URL) => url.hostname.replace(/^\[|\]$/g, "");

/** dns.lookup cannot be cancelled, so stop waiting for it instead. */
function abortable<T>(promise: Promise<T>, signal: AbortSignal): Promise<T> {
  return new Promise((resolve, reject) => {
    if (signal.aborted) return reject(signal.reason);
    signal.addEventListener("abort", () => reject(signal.reason), { once: true });
    promise.then(resolve, reject);
  });
}

/** One GET, no redirects, connected to one of `addresses` while TLS still verifies the host name. */
function request(url: URL, addresses: Address[], signal: AbortSignal): Promise<IncomingMessage> {
  const pinned = ((_host, options, callback) => {
    const [first] = addresses;
    if (options.all) (callback as (e: null, a: Address[]) => void)(null, addresses);
    else callback(null, first!.address, first!.family);
  }) as LookupFunction;

  return new Promise((resolve, reject) => {
    const req = (url.protocol === "https:" ? https : http).request(
      {
        hostname: bareHostname(url),
        port: url.port || undefined,
        path: url.pathname + url.search,
        headers: { "User-Agent": USER_AGENT, Accept: "*/*", "Accept-Encoding": "identity" },
        agent: false, // never reuse a connection made for another check
        lookup: pinned,
        signal,
      },
      resolve
    );
    req.on("error", reject);
    req.end();
  });
}
