import { describe, expect, test } from "bun:test";
import {
  BEARER_ERROR,
  bearerChallenge,
  canonicalResource,
  LOOPBACK_HOSTS,
  protectedResourceMetadata,
  protectedResourceMetadataPath,
  protectedResourceMetadataUrl,
} from "../src/index";

const ISSUER = "https://app.example.com/auth";

describe("protectedResourceMetadataUrl", () => {
  test("inserts the well-known suffix between the host and the path (RFC 9728 section 3.1)", () => {
    expect(protectedResourceMetadataUrl("https://api.example.com/mcp")).toBe(
      "https://api.example.com/.well-known/oauth-protected-resource/mcp",
    );
    expect(protectedResourceMetadataPath("https://api.example.com/a/mcp")).toBe(
      "/.well-known/oauth-protected-resource/a/mcp",
    );
  });

  test("a resource at the root has no path after the suffix", () => {
    expect(protectedResourceMetadataUrl("https://api.example.com")).toBe(
      "https://api.example.com/.well-known/oauth-protected-resource",
    );
    expect(protectedResourceMetadataUrl("https://api.example.com/")).toBe(
      "https://api.example.com/.well-known/oauth-protected-resource",
    );
  });
});

describe("canonicalResource", () => {
  test("lowercases scheme and host and drops a bare trailing slash", () => {
    expect(canonicalResource("HTTPS://API.Example.com/")).toBe(
      "https://api.example.com",
    );
    expect(canonicalResource("https://api.example.com/MCP")).toBe(
      "https://api.example.com/MCP",
    );
  });
});

describe("protectedResourceMetadata", () => {
  test("repeats the resource exactly and names its authorization servers", () => {
    expect(
      protectedResourceMetadata("https://api.example.com/mcp", [ISSUER], {
        scopesSupported: ["read", "write"],
        resourceName: "Demo",
      }),
    ).toEqual({
      resource: "https://api.example.com/mcp",
      authorization_servers: [ISSUER],
      bearer_methods_supported: ["header"],
      scopes_supported: ["read", "write"],
      resource_name: "Demo",
      resource_documentation: undefined,
    });
  });

  test("refuses a resource or issuer that is not a clean https URL", () => {
    const refused = [
      "api.example.com/mcp",
      "http://api.example.com/mcp",
      "https://api.example.com/mcp?x=1",
      "https://api.example.com/mcp#f",
      "https://user:pass@api.example.com/mcp",
    ];
    for (const resource of refused) {
      expect(() => protectedResourceMetadata(resource, [ISSUER])).toThrow(
        "resource must",
      );
    }
    expect(() =>
      protectedResourceMetadata("https://api.example.com", ["http://evil"]),
    ).toThrow("authorizationServers must");
    expect(() =>
      protectedResourceMetadata("https://api.example.com", []),
    ).toThrow("at least one issuer");
  });

  test("every loopback host allows http, spelled as URL.hostname spells it", () => {
    expect(LOOPBACK_HOSTS).toEqual(["localhost", "127.0.0.1", "[::1]"]);
    for (const host of LOOPBACK_HOSTS) {
      const resource = `http://${host}:3961/mcp`;
      expect(protectedResourceMetadata(resource, [ISSUER]).resource).toBe(
        resource,
      );
    }
  });

  test("http is accepted on a loopback host for local development", () => {
    expect(
      protectedResourceMetadata("http://localhost:3961/mcp", [
        "http://127.0.0.1:3960/auth",
      ]).resource,
    ).toBe("http://localhost:3961/mcp");
  });
});

describe("bearerChallenge", () => {
  const metadata =
    "https://api.example.com/.well-known/oauth-protected-resource/mcp";

  test("a request with no token gets resource_metadata and the scopes, no error", () => {
    expect(
      bearerChallenge({
        resourceMetadata: metadata,
        scopes: ["read", "write"],
      }),
    ).toBe(`Bearer scope="read write", resource_metadata="${metadata}"`);
  });

  test("a refused token carries the error and its description", () => {
    expect(
      bearerChallenge({
        resourceMetadata: metadata,
        error: BEARER_ERROR.insufficient_scope,
        errorDescription: "Needs write.",
        scopes: ["write"],
      }),
    ).toBe(
      `Bearer error="insufficient_scope", scope="write", resource_metadata="${metadata}", error_description="Needs write."`,
    );
  });

  test("a value that could break out of its quotes is refused", () => {
    expect(() =>
      bearerChallenge({ resourceMetadata: metadata, errorDescription: 'a" b' }),
    ).toThrow("error_description must be printable ASCII");
    expect(() =>
      bearerChallenge({ resourceMetadata: metadata, scopes: ["a b"] }),
    ).toThrow("scope must be scope tokens");
    expect(() =>
      bearerChallenge({
        resourceMetadata: metadata,
        errorDescription: "a\r\nb",
      }),
    ).toThrow("error_description must be printable ASCII");
  });
});
