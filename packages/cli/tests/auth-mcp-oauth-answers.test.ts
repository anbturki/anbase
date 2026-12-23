import { describe, expect, test } from "bun:test";
import { parseAnswers } from "../src/answers";
import { modulesByIds } from "../src/discovery";
import { resolveMcpOAuth } from "../src/modules/auth/mcp-oauth-plan";

const ON = { mcpOAuth: true } as const;

describe("MCP OAuth answers", () => {
  test("off by default; on, the defaults are better-auth's own", () => {
    expect(resolveMcpOAuth({})).toBeNull();
    expect(resolveMcpOAuth(ON)).toEqual({
      resourcePath: "/mcp",
      scopes: ["read", "write"],
      refreshTokens: true,
      accessTokenSeconds: 3600,
      refreshTokenDays: 30,
      refreshReuseSeconds: 0,
      registration: "dcr",
      clientManagement: "off",
      registrationMax: 5,
      registrationWindowSeconds: 60,
      redirectOrigins: [],
      signInPath: "/sign-in",
      clientMetadataDocuments: false,
      cors: null,
    });
  });

  test("scopes the authorization server owns are refused", () => {
    expect(() =>
      resolveMcpOAuth({ ...ON, mcpScopes: "read,offline_access" }),
    ).toThrow("mcpScopes cannot list offline_access");
    expect(() => resolveMcpOAuth({ ...ON, mcpScopes: "openid" })).toThrow(
      "mcpScopes cannot list openid",
    );
  });

  test("--answer validates origins, paths, choices and limits", () => {
    const modules = modulesByIds(["auth"]);
    expect(() =>
      parseAnswers(["auth.mcpRedirectOrigins=https://a.example/path"], modules),
    ).toThrow("comma-separated list of origins");
    expect(() =>
      parseAnswers(["auth.mcpRedirectOrigins=http://evil.example"], modules),
    ).toThrow("http on localhost, 127.0.0.1 or [::1]");
    expect(
      parseAnswers(
        ["auth.mcpRedirectOrigins=http://[::1],https://claude.ai"],
        modules,
      ),
    ).toEqual({
      auth: { mcpRedirectOrigins: "http://[::1],https://claude.ai" },
    });
    for (const origin of [
      "https://claude.ai:443",
      "http://localhost:80",
      "https://claude.ai.",
    ]) {
      expect(() =>
        parseAnswers([`auth.mcpRedirectOrigins=${origin}`], modules),
      ).toThrow("no default port (:443, :80) or trailing dot");
    }
    expect(() =>
      parseAnswers(["auth.mcpClientManagement=everyone"], modules),
    ).toThrow("off, owner");
    expect(() => parseAnswers(["auth.mcpResourcePath=mcp"], modules)).toThrow(
      "lowercase path",
    );
    expect(() =>
      parseAnswers(["auth.mcpClientRegistration=cimd"], modules),
    ).toThrow("dcr, none");
    expect(() =>
      parseAnswers(["auth.mcpAccessTokenSeconds=10"], modules),
    ).toThrow("integer from 60 to 86400");
  });
});
