# @anbase/auth

Authentication conventions: trusted-origin parsing, session guards, an
organization membership guard, API keys (a checksummed key format, a
verifier port and strict bearer-token parsing), an OAuth access-token guard
for MCP servers and APIs, an RFC 6749 OAuth2 token
client, a signed-state helper, and auth-specific error classes. This package has no coupling to any specific auth library - it works
underneath better-auth, next-auth, or a hand-rolled session system equally.

Part of [anbase](../../README.md). Zero business logic: see the boundary check
at `tools/boundary/`.

## Sessions and trusted origins

```ts
import { isActiveSession, parseTrustedOrigins } from "@anbase/auth";

isActiveSession(session); // session is SessionLike | null
parseTrustedOrigins(process.env.TRUSTED_ORIGINS); // string[]
```

## OAuth2 token client

A generic RFC 6749 client against a plain `OAuth2ProviderConfig` - no
provider-specific code, no vendor SDK.

```ts
import {
  exchangeCodeForTokens,
  refreshAccessToken,
  revokeAtProvider,
  OAuth2Error,
  type OAuth2ProviderConfig,
} from "@anbase/auth";

const provider: OAuth2ProviderConfig = {
  tokenUrl: "https://provider.example/oauth/token",
  clientId: "...",
  clientSecret: "...",
  revokeUrl: "https://provider.example/oauth/revoke", // optional
};

const tokens = await exchangeCodeForTokens(provider, {
  code,
  redirectUri,
  codeVerifier, // optional, for PKCE
});

await refreshAccessToken(provider, tokens.refreshToken);
await revokeAtProvider(provider, tokens.accessToken);
```

All three throw `OAuth2Error` on a non-ok HTTP response or a token response
missing `access_token`. The error carries the HTTP status only - never the raw
response body, which can echo back request context such as the client secret.
`revokeAtProvider` throws immediately if `config.revokeUrl` is not set, rather
than silently no-op'ing - not every provider supports revocation, and calling
it without one configured is a caller bug worth surfacing.

## Signed state

A generic HMAC + TTL signed payload, for carrying data through a redirect
round trip (the OAuth2 `state` parameter, or any similar callback) without a
server-side session to hold it.

```ts
import { signPayload, verifyPayload } from "@anbase/auth";

const signed = signPayload(secret, { userId, redirectUri }, 10 * 60 * 1000);

// later, on the callback:
const payload = verifyPayload<{ userId: string; redirectUri: string }>(
  secret,
  signed,
);
if (payload === null) {
  // malformed, tampered, or expired - indistinguishable on purpose
}
```

`verifyPayload` never throws; it returns `null` for a malformed payload, a bad
signature, or an expired payload alike, so a caller can't use the failure mode
as an oracle.

## Errors

`SessionExpiredError` and `InvalidCredentialsError` extend
[`@anbase/errors`](../errors/README.md)'s `UnauthenticatedError` (status 401).
`ForbiddenError` is re-exported from this package for convenience; it is
otherwise unchanged from `@anbase/errors`.

```ts
import {
  ForbiddenError,
  InvalidCredentialsError,
  SessionExpiredError,
} from "@anbase/auth";
```

## Organization membership

`createMembershipGuard({ roles, lookup })` checks a user's membership on
every call through a `MembershipLookupPort` you supply. `roles` are ordered
highest first. A non-member gets `NotFoundError` (404), so an organization's
existence is not revealed; a member below `minimumRole` gets
`ForbiddenError` (403).

```ts
import { createMembershipGuard } from "@anbase/auth";

const guard = createMembershipGuard({
  roles: ["owner", "admin", "member"],
  lookup: { findRole: async ({ organizationId, userId }) => findRole(organizationId, userId) },
});

await guard.require({ organizationId, userId, minimumRole: "admin" });
```

## API keys

`createApiKeyFormat({ prefix })` generates `prefix + 32 base62 characters +
a 6-character CRC32 checksum` and recognises a mistyped key without a
lookup. `createApiKeyVerifier({ format, store })` implements
`ApiKeyVerifierPort`: it refuses malformed, unknown, disabled, expired and
never-expiring keys, keys whose owner is gone (the store's
`ownerExists(owner)`: a deleted user or organization, or a `member`-owned
key's user who left the organization) and missing scopes, and writes a key's last use at most
once per `lastUsedThrottleMs` (default five minutes). `bearerToken(request)`
reads a strict RFC 6750 `Authorization: Bearer` header. All three use
WebCrypto only.

```ts
import { bearerToken, createApiKeyFormat, createApiKeyVerifier } from "@anbase/auth";

const format = createApiKeyFormat({ prefix: "acme_" });
const verifier = createApiKeyVerifier({ format, store });
const token = bearerToken(request);
const result = token === null ? null : await verifier.verify(token, { scopes: ["read"] });
```

## OAuth access tokens on an MCP server or API

`createProtectedResourceGuard` checks a bearer access token issued for this
resource: an `AccessTokenVerifierPort` adapter proves it authentic (for
better-auth tokens, `verifyJwsAccessToken` from `better-auth/oauth2`), then the
guard checks issuer, audience (RFC 8707), `exp`/`nbf` and scopes, and answers
a refusal with the RFC 6750 / RFC 9728 `WWW-Authenticate` challenge OAuth MCP
clients follow to sign in. It also builds the RFC 9728 protected resource
metadata and its well-known path.

```ts
import { createProtectedResourceGuard } from "@anbase/auth";

const guard = createProtectedResourceGuard({
  resource: "https://api.example.com/mcp",
  authorizationServers: ["https://app.example.com/auth"],
  verifier, // AccessTokenVerifierPort
  requiredScopes: ["read"],
});

app.get(guard.metadataPath, () => guard.metadata);
const result = await guard.authenticate(request, { scopes: ["write"] });
if (!result.ok) {
  // result.status (401 or 403) and result.wwwAuthenticate go on the response
}
```

The full adapter, the option table and the gotchas are in the `anbase-auth`
skill's "Protecting an MCP server or API with OAuth access tokens".
