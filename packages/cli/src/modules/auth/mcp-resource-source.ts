import { mountRoutes } from "../routes-barrel";
import { AUTH_CONFIG_FILE } from "./files";
import { AUTH_MCP_FILE } from "./mcp-oauth-source";

export const MCP_GUARD_FILE = {
  file: "mcp-guard",
  exported: "mcpGuard",
} as const;

export const MCP_RESOURCE_ROUTE_FILE = {
  file: "mcp-resource",
  exported: "mcpResourceRoutes",
} as const;

/**
 * apps/backend/src/lib/mcp-guard.ts: checks the access token on the MCP
 * endpoint. The signature is checked against the key set better-auth serves,
 * read in process; @anbase/auth's guard then checks issuer, audience,
 * lifetime and scopes and builds the challenge.
 */
export const MCP_GUARD_SOURCE = `import {
  type AccessTokenVerifierPort,
  createProtectedResourceGuard,
  DEFAULT_PROTECTED_RESOURCE_GUARD,
} from "@anbase/auth";
import { verifyJwsAccessToken } from "better-auth/oauth2";
import { ${AUTH_CONFIG_FILE.exported} } from "./${AUTH_CONFIG_FILE.file}";
import { MCP_ISSUER, MCP_RESOURCE, MCP_SCOPES } from "./${AUTH_MCP_FILE.file}";

// Seconds of clock difference allowed on exp and nbf, by jose's signature
// check and by the guard alike, so the two can never disagree.
const CLOCK_TOLERANCE_SECONDS =
  DEFAULT_PROTECTED_RESOURCE_GUARD.clockToleranceSeconds;

class KeySetUnavailable extends Error {}

const KEY_SET_CACHE = {};

async function keySet() {
  try {
    return await ${AUTH_CONFIG_FILE.exported}.api.getJwks();
  } catch (cause) {
    throw new KeySetUnavailable("The signing key set could not be read.", {
      cause,
    });
  }
}

// A bad signature, issuer, audience or expiry is a refused token (null); a
// key set that cannot be read is an outage, so it is thrown, not answered 401.
const verifier: AccessTokenVerifierPort = {
  async verify(token) {
    try {
      return await verifyJwsAccessToken(token, {
        jwksFetch: keySet,
        jwksCacheKey: KEY_SET_CACHE,
        verifyOptions: {
          issuer: MCP_ISSUER,
          audience: MCP_RESOURCE,
          clockTolerance: CLOCK_TOLERANCE_SECONDS,
        },
      });
    } catch (error) {
      if (error instanceof KeySetUnavailable) throw error;
      return null;
    }
  },
};

/**
 * Call \`${MCP_GUARD_FILE.exported}.authenticate(request, { scopes })\` in the MCP endpoint; on
 * \`ok: false\` answer \`status\` with \`wwwAuthenticate\` as the WWW-Authenticate header.
 */
export const ${MCP_GUARD_FILE.exported} = createProtectedResourceGuard({
  resource: MCP_RESOURCE,
  authorizationServers: [MCP_ISSUER],
  verifier,
  scopesSupported: MCP_SCOPES,
  clockToleranceSeconds: CLOCK_TOLERANCE_SECONDS,
});
`;

/** apps/backend/src/routes/mcp-resource.ts: the RFC 9728 metadata MCP clients read first. */
export const MCP_RESOURCE_ROUTE_SOURCE = `import { Elysia } from "elysia";
import { ${MCP_GUARD_FILE.exported} } from "../lib/${MCP_GUARD_FILE.file}";

export const ${MCP_RESOURCE_ROUTE_FILE.exported} = new Elysia().get(
  ${MCP_GUARD_FILE.exported}.metadataPath,
  () => ${MCP_GUARD_FILE.exported}.metadata,
);
`;

/** Mounts the MCP resource routes on the routes barrel; null when the barrel no longer has the generated shape. */
export function mountMcpResourceRoutes(source: string): string | null {
  return mountRoutes(source, MCP_RESOURCE_ROUTE_FILE);
}
