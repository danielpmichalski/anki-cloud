// Copyright 2026 Archont Soft Daniel Klimuntowski
// Licensed under the Elastic License 2.0 — see LICENSE in the repository root.
import { describe, expect, test } from "bun:test";
import { isInternalHostname, isPublicAddress } from "@/lib/remote-media/address-policy";

describe("isPublicAddress", () => {
  test.each(["1.1.1.1", "8.8.8.8", "172.32.0.1", "100.128.0.1", "2606:4700::1111", "2a00:1450:4001::200e"])(
    "allows %s",
    (address) => expect(isPublicAddress(address)).toBe(true)
  );

  test.each([
    "0.0.0.0", "10.0.0.1", "100.64.0.1", "100.100.100.200", "127.0.0.1", "127.8.8.8", "169.254.169.254",
    "172.16.0.1", "172.31.255.255", "192.168.1.1", "198.18.0.1", "168.63.129.16", "224.0.0.1", "255.255.255.255",
    "::", "::1", "fc00::1", "fd00:ec2::254", "fe80::1", "ff02::1", "::ffff:127.0.0.1", "::ffff:8.8.8.8",
    "64:ff9b::a00:1", "2001:db8::1", "2001::1", "2002:7f00:1::", "3fff::1",
  ])("refuses %s", (address) => expect(isPublicAddress(address)).toBe(false));

  test("refuses anything that is not an address", () => {
    expect(isPublicAddress("example.com")).toBe(false);
  });
});

describe("isInternalHostname", () => {
  test.each(["localhost", "LOCALHOST.", "sync-server", "a.localhost", "nas.local", "metadata.google.internal", "x.home.arpa"])(
    "%s is internal",
    (host) => expect(isInternalHostname(host)).toBe(true)
  );

  test.each(["example.com", "example.com.", "local.example.com", "8.8.8.8", "::1"])("%s is not", (host) =>
    expect(isInternalHostname(host)).toBe(false)
  );
});
