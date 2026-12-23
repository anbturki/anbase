import { describe, expect, test } from "bun:test";
import type { Lookup } from "../src/resolve-address";
import {
  EgressBlockedError,
  resolveEgressAddress,
} from "../src/resolve-address";

describe("resolveEgressAddress", () => {
  test("throws EgressBlockedError when every resolved address is private", async () => {
    const lookup: Lookup = async () => [
      { address: "10.0.0.1", family: 4 },
      { address: "192.168.1.1", family: 4 },
    ];

    await expect(
      resolveEgressAddress("internal.example.com", "public_only", { lookup }),
    ).rejects.toThrow(EgressBlockedError);
  });

  test("throws EgressBlockedError when DNS returns zero results", async () => {
    const lookup: Lookup = async () => [];

    await expect(
      resolveEgressAddress("nowhere.example.com", "public_only", { lookup }),
    ).rejects.toThrow(EgressBlockedError);
  });

  test("returns the public address when resolution mixes private and public", async () => {
    const lookup: Lookup = async () => [
      { address: "10.0.0.1", family: 4 },
      { address: "203.0.113.50", family: 4 },
      { address: "8.8.8.8", family: 4 },
    ];

    const resolved = await resolveEgressAddress(
      "mixed.example.com",
      "public_only",
      { lookup },
    );
    expect(resolved.address).toBe("8.8.8.8");
    expect(resolved.addressClass).toBe("public");
  });

  test("skips DNS entirely when the hostname is already an IP literal", async () => {
    const lookupThatMustNotBeCalled: Lookup = async () => {
      throw new Error("lookup should not be called for an IP literal");
    };

    const resolved = await resolveEgressAddress("8.8.8.8", "public_only", {
      lookup: lookupThatMustNotBeCalled,
    });
    expect(resolved.address).toBe("8.8.8.8");
    expect(resolved.addressClass).toBe("public");
  });

  test("blocks an IP literal that is not allowed by policy, without calling lookup", async () => {
    const lookupThatMustNotBeCalled: Lookup = async () => {
      throw new Error("lookup should not be called for an IP literal");
    };

    await expect(
      resolveEgressAddress("169.254.169.254", "public_only", {
        lookup: lookupThatMustNotBeCalled,
      }),
    ).rejects.toThrow(EgressBlockedError);
  });

  test("the any policy allows a private address to resolve", async () => {
    const lookup: Lookup = async () => [{ address: "10.0.0.1", family: 4 }];

    const resolved = await resolveEgressAddress("internal.example.com", "any", {
      lookup,
    });
    expect(resolved.address).toBe("10.0.0.1");
    expect(resolved.addressClass).toBe("private");
  });

  test("skips a CNAME target a resolver lists among the addresses", async () => {
    const lookup: Lookup = async () => [
      { address: "github.com.", family: 4 },
      { address: "8.8.8.8", family: 4 },
    ];

    const resolved = await resolveEgressAddress(
      "www.github.com",
      "public_only",
      {
        lookup,
      },
    );
    expect(resolved.address).toBe("8.8.8.8");
  });

  test("blocks when every entry is a non-IP name", async () => {
    const lookup: Lookup = async () => [{ address: "github.com.", family: 4 }];

    await expect(
      resolveEgressAddress("www.github.com", "public_only", { lookup }),
    ).rejects.toThrow(EgressBlockedError);
  });

  test("all_allowed rejects a mixed answer that first_allowed accepts", async () => {
    const lookup: Lookup = async () => [
      { address: "8.8.8.8", family: 4 },
      { address: "127.0.0.1", family: 4 },
    ];

    const first = await resolveEgressAddress(
      "mixed.example.com",
      "public_only",
      {
        lookup,
      },
    );
    expect(first.address).toBe("8.8.8.8");
    await expect(
      resolveEgressAddress("mixed.example.com", "public_only", {
        lookup,
        mode: "all_allowed",
      }),
    ).rejects.toThrow(EgressBlockedError);
  });

  test("all_allowed passes when every answer is allowed", async () => {
    const lookup: Lookup = async () => [
      { address: "8.8.8.8", family: 4 },
      { address: "1.1.1.1", family: 4 },
    ];

    const resolved = await resolveEgressAddress(
      "dns.example.com",
      "public_only",
      {
        lookup,
        mode: "all_allowed",
      },
    );
    expect(resolved.address).toBe("8.8.8.8");
  });
});
