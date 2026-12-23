import { assertScopeTokens } from "./bearer-challenge";

/** RFC 9728 section 3: the well-known suffix for protected resource metadata. */
export const PROTECTED_RESOURCE_METADATA_PATH =
  "/.well-known/oauth-protected-resource";

/** The guard reads the Authorization header only: MCP forbids tokens in the query string. */
export const SUPPORTED_BEARER_METHODS = ["header"] as const;

const HTTPS = "https:";
const HTTP = "http:";
/** Loopback hosts as `URL.hostname` spells them: where plain http is allowed for local development. */
export const LOOPBACK_HOSTS: readonly string[] = [
  "localhost",
  "127.0.0.1",
  "[::1]",
];
const ROOT_PATH = "/";

/** RFC 9728 section 2, the fields this package writes. */
export interface ProtectedResourceMetadata {
  readonly resource: string;
  readonly authorization_servers: readonly string[];
  readonly bearer_methods_supported: typeof SUPPORTED_BEARER_METHODS;
  readonly scopes_supported?: readonly string[];
  readonly resource_name?: string;
  readonly resource_documentation?: string;
}

export interface ProtectedResourceMetadataOptions {
  readonly scopesSupported?: readonly string[];
  readonly resourceName?: string;
  readonly resourceDocumentation?: string;
}

function isLoopback(url: URL): boolean {
  return LOOPBACK_HOSTS.includes(url.hostname);
}

/**
 * Checks a resource identifier (RFC 8707 section 2, RFC 9728 section 1.2):
 * absolute, https (http on a loopback host only), no credentials, query or
 * fragment. Returns it unchanged, since metadata must repeat it exactly.
 */
export function checkedResourceUrl(name: string, value: string): string {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw new Error(`${name} must be an absolute URL, not "${value}".`);
  }
  const secure = url.protocol === HTTPS;
  const localHttp = url.protocol === HTTP && isLoopback(url);
  if (!secure && !localHttp) {
    throw new Error(
      `${name} must use https (http only on localhost), not "${value}".`,
    );
  }
  const hasExtras = value.includes("?") || value.includes("#");
  if (url.username !== "" || url.password !== "" || hasExtras) {
    throw new Error(
      `${name} must not carry credentials, a query or a fragment, not "${value}".`,
    );
  }
  return value;
}

/** Scheme and host lowercased, no trailing slash on a bare origin: how audiences compare. */
export function canonicalResource(value: string): string {
  const url = new URL(value);
  const path = url.pathname === ROOT_PATH ? "" : url.pathname;
  return `${url.origin}${path}`;
}

/** RFC 9728 section 3.1: the well-known URI goes between the host and the resource's path. */
export function protectedResourceMetadataUrl(resource: string): string {
  const url = new URL(resource);
  const path = url.pathname === ROOT_PATH ? "" : url.pathname;
  return `${url.origin}${PROTECTED_RESOURCE_METADATA_PATH}${path}`;
}

/** The path the metadata is served at on the resource's origin. */
export function protectedResourceMetadataPath(resource: string): string {
  return new URL(protectedResourceMetadataUrl(resource)).pathname;
}

/** The RFC 9728 document for `resource`, protected by `authorizationServers` (issuer identifiers). */
export function protectedResourceMetadata(
  resource: string,
  authorizationServers: readonly string[],
  options: ProtectedResourceMetadataOptions = {},
): ProtectedResourceMetadata {
  if (!authorizationServers.length) {
    throw new Error("authorizationServers must name at least one issuer.");
  }
  const scopes = options.scopesSupported ?? [];
  return {
    resource: checkedResourceUrl("resource", resource),
    authorization_servers: authorizationServers.map((issuer) =>
      checkedResourceUrl("authorizationServers", issuer),
    ),
    bearer_methods_supported: SUPPORTED_BEARER_METHODS,
    scopes_supported: scopes.length
      ? assertScopeTokens("scopesSupported", scopes)
      : undefined,
    resource_name: options.resourceName,
    resource_documentation: options.resourceDocumentation,
  };
}
