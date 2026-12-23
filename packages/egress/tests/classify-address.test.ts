import { describe, expect, test } from "bun:test";
import { classifyAddress, InvalidAddressError } from "../src/classify-address";

describe("classifyAddress: IPv4", () => {
  test("classifies loopback", () => {
    expect(classifyAddress("127.0.0.1")).toBe("loopback");
  });

  test("classifies each RFC 1918 private block", () => {
    expect(classifyAddress("10.1.2.3")).toBe("private");
    expect(classifyAddress("172.16.0.1")).toBe("private");
    expect(classifyAddress("172.31.255.255")).toBe("private");
    expect(classifyAddress("192.168.1.1")).toBe("private");
  });

  test("classifies link-local, including the cloud metadata address", () => {
    expect(classifyAddress("169.254.1.1")).toBe("link_local");
    expect(classifyAddress("169.254.169.254")).toBe("link_local");
  });

  test("classifies the RFC 6598 shared address space", () => {
    expect(classifyAddress("100.64.0.1")).toBe("shared_address_space");
    expect(classifyAddress("100.127.255.255")).toBe("shared_address_space");
  });

  test("classifies multicast", () => {
    expect(classifyAddress("224.0.0.1")).toBe("multicast");
    expect(classifyAddress("239.255.255.255")).toBe("multicast");
  });

  test("classifies non-routable ranges as reserved", () => {
    expect(classifyAddress("0.0.0.0")).toBe("reserved");
    expect(classifyAddress("192.0.2.1")).toBe("reserved");
    expect(classifyAddress("198.51.100.1")).toBe("reserved");
    expect(classifyAddress("203.0.113.1")).toBe("reserved");
    expect(classifyAddress("255.255.255.255")).toBe("reserved");
  });

  test("classifies a globally routable address as public", () => {
    expect(classifyAddress("8.8.8.8")).toBe("public");
    expect(classifyAddress("1.1.1.1")).toBe("public");
  });
});

describe("classifyAddress: IPv6", () => {
  test("classifies loopback", () => {
    expect(classifyAddress("::1")).toBe("loopback");
  });

  test("classifies unique-local", () => {
    expect(classifyAddress("fc00::1")).toBe("unique_local");
    expect(classifyAddress("fd12:3456:789a::1")).toBe("unique_local");
  });

  test("classifies link-local", () => {
    expect(classifyAddress("fe80::1")).toBe("link_local");
  });

  test("classifies multicast", () => {
    expect(classifyAddress("ff02::1")).toBe("multicast");
  });

  test("classifies the unspecified and documentation ranges as reserved", () => {
    expect(classifyAddress("::")).toBe("reserved");
    expect(classifyAddress("2001:db8::1")).toBe("reserved");
  });

  test("classifies a globally routable address as public", () => {
    expect(classifyAddress("2606:4700:4700::1111")).toBe("public");
  });

  test("recurses into an IPv4-mapped address carrying a private IPv4", () => {
    expect(classifyAddress("::ffff:10.0.0.1")).toBe("private");
    expect(classifyAddress("::ffff:a00:1")).toBe("private");
  });

  test("recurses into an IPv4-mapped address carrying the cloud metadata address", () => {
    expect(classifyAddress("::ffff:169.254.169.254")).toBe("link_local");
  });

  test("recurses into a NAT64-embedded address carrying a shared-address-space IPv4", () => {
    expect(classifyAddress("64:ff9b::6440:1")).toBe("shared_address_space");
  });

  test("recurses into an IPv4-mapped address carrying a public IPv4", () => {
    expect(classifyAddress("::ffff:8.8.8.8")).toBe("public");
  });
});

describe("classifyAddress: invalid input", () => {
  test("throws for a string that is neither a valid IPv4 nor IPv6 address", () => {
    expect(() => classifyAddress("not-an-ip")).toThrow(InvalidAddressError);
    expect(() => classifyAddress("example.com")).toThrow(InvalidAddressError);
  });
});
