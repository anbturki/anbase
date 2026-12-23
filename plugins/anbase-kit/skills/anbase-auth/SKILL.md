---
name: anbase-auth
description: 'Authentication conventions with zero coupling to any specific auth library - no better-auth, no next-auth, no Clerk. Use for parsing a comma-separated TRUSTED_ORIGINS env var, guarding a session object''s expiry (isActiveSession), an RFC 6749 OAuth2 authorization-code/PKCE token exchange, refresh, and revoke client against a plain provider config (exchangeCodeForTokens, refreshAccessToken, revokeAtProvider), a generic HMAC+TTL signed-state helper for carrying data through a redirect round trip (signPayload/verifyPayload - the OAuth2 `state` param or any similar callback), auth-specific error classes (SessionExpiredError, InvalidCredentialsError, ForbiddenError), an organization membership guard that answers 404 to non-members and 403 below a role (createMembershipGuard), and API keys - a GitHub-style checksummed key format (createApiKeyFormat), a framework-neutral ApiKeyVerifierPort with a throttled last-used write (createApiKeyVerifier), and strict `Authorization: Bearer` parsing (bearerToken). Also the resource-server side of OAuth for an MCP server or API: createProtectedResourceGuard checks an access token''s issuer, audience (RFC 8707), lifetime and scopes behind an AccessTokenVerifierPort (better-auth''s verifyJwsAccessToken is the usual adapter) and answers refusals with the RFC 6750 / RFC 9728 WWW-Authenticate challenge (resource_metadata, scope, insufficient_scope) that Claude and other OAuth MCP clients follow to sign in, plus the RFC 9728 protected resource metadata document and its well-known path. Also covers OAuth for MCP clients (Claude, Claude Desktop, claude.ai) in an anbase project (`anbase upgrade auth --answer auth.mcpOAuth=true`: published discovery, dynamic client registration, PKCE authorization, consent, and a token guard for the MCP endpoint), turning on organizations and API keys in an anbase project (`anbase upgrade auth --answer auth.organizations=true` / `auth.apiKeys=true`), invite-only or closed sign-up and admins (`auth.signUp`, `auth.admin`), passkey sign-in with browser autofill (`auth.passkey`), and the project-owned auth extension files for your own better-auth plugins, hooks and role permissions. Reach for this whenever a project is building or wiring an OAuth2 integration, a custom login/callback flow, session expiry checks, CORS/trusted-origin validation, organizations/teams-of-users/workspaces-of-members, role checks, or API keys/personal access tokens/bearer-token auth for an API or MCP server - it works underneath whatever auth library the project actually uses, it does not replace one.'
---

# @anbase/auth

Authentication conventions: trusted-origin parsing, session guards, an RFC
6749 OAuth2 token client, a signed-state helper, and auth-specific error
classes. **This package has no coupling to any specific auth library** - it
works underneath better-auth, next-auth, Clerk, or a hand-rolled session
system equally. Don't assume the consuming project uses any particular auth
library just because this package is in play; it's a set of
library-agnostic conventions, not an auth library itself.

See the `anbase` skill for how to install it and how to propose changes.

## What it exports (`src/index.ts`)

- `session.ts` - `SessionLike` type, `isActiveSession(session, now?)`
- `trusted-origins.ts` - `parseTrustedOrigins(value)`
- `oauth2.ts` - `OAuth2ProviderConfig`, `OAuth2Tokens`, `OAuth2Error`,
  `exchangeCodeForTokens`, `refreshAccessToken`, `revokeAtProvider`
- `signed-state.ts` - `signPayload`, `verifyPayload`
- `errors.ts` - `SessionExpiredError`, `InvalidCredentialsError` (both
  extend `@anbase/errors`' `UnauthenticatedError`, status 401);
  `ForbiddenError` is re-exported unchanged from `@anbase/errors`
- `membership-guard.ts` - `createMembershipGuard({ roles, lookup,
  roleSeparator? })`, `MembershipLookupPort`, `MembershipGuard`,
  `Membership`, `MembershipRequirement`, `DEFAULT_MEMBERSHIP_GUARD`
- `api-key-format.ts` - `createApiKeyFormat({ prefix, entropyLength? })`,
  `ApiKeyFormat`, `DEFAULT_API_KEY_FORMAT`, `API_KEY_PREFIX_PATTERN`
- `api-key-verifier.ts` - `ApiKeyVerifierPort`, `createApiKeyVerifier`,
  `ApiKeyStorePort`, `StoredApiKey`, `ApiKeyPrincipal`, `ApiKeyOwner`,
  `API_KEY_OWNER_KINDS`/`API_KEY_OWNER_KIND`, `API_KEY_VERIFY_CODES`/
  `API_KEY_VERIFY_CODE`, `ApiKeyVerifyResult`, `hashApiKey`,
  `DEFAULT_API_KEY_VERIFIER`
- `bearer-token.ts` - `bearerToken(request | headers)`
- `protected-resource-guard.ts` - `createProtectedResourceGuard(config)`,
  `ProtectedResourceGuard`, `AuthenticateOptions`; its config and results in
  `protected-resource-guard-config.ts`: `ProtectedResourceGuardConfig`,
  `AccessTokenVerifierPort`, `AccessTokenPrincipal`, `AccessTokenGuardResult`,
  `DEFAULT_PROTECTED_RESOURCE_GUARD`
- `protected-resource-metadata.ts` - `protectedResourceMetadata`,
  `protectedResourceMetadataUrl`, `protectedResourceMetadataPath`,
  `canonicalResource`, `PROTECTED_RESOURCE_METADATA_PATH`,
  `SUPPORTED_BEARER_METHODS`, `ProtectedResourceMetadata`, `LOOPBACK_HOSTS`
- `access-token-refusals.ts` - `ACCESS_TOKEN_REFUSALS`/`ACCESS_TOKEN_REFUSAL`,
  `REFUSAL_ANSWERS`, `DEFAULT_REFUSAL_DESCRIPTIONS`, `RefusalDescriptions`
- `bearer-challenge.ts` - `bearerChallenge`, `BEARER_ERRORS`/`BEARER_ERROR`,
  `WWW_AUTHENTICATE_HEADER`; `access-token-checks.ts` - `ScopeMatcher`,
  `exactScopeMatch`; `AccessTokenClaims`

Most files are small stateless helpers. The ports - `MembershipLookupPort`
(where a member's role is stored), `ApiKeyStorePort` (where keys are
stored) and `AccessTokenVerifierPort` (how an OAuth access token is proven
authentic) - are what a project, or the code `anbase` generates, supplies; the
package never talks to a database or an auth library itself. The API key and
bearer helpers use WebCrypto only, so they run on Bun, Node and Workers.

## Usage

Sessions and trusted origins:

```ts
import { isActiveSession, parseTrustedOrigins } from "@anbase/auth";

isActiveSession(session); // session is SessionLike | null
parseTrustedOrigins(process.env.TRUSTED_ORIGINS); // string[]
```

OAuth2 token client - a generic RFC 6749 client against a plain
`OAuth2ProviderConfig`, no provider-specific code, no vendor SDK:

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
missing `access_token`. The error carries the HTTP status only - never the
raw response body, since that can echo back request context such as the
client secret. `revokeAtProvider` throws immediately if `config.revokeUrl`
is not set, rather than silently no-op'ing.

Signed state - a generic HMAC + TTL signed payload, for carrying data
through a redirect round trip (the OAuth2 `state` parameter, or any similar
callback) without a server-side session to hold it:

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

`verifyPayload` never throws; it returns `null` for a malformed payload, a
bad signature, or an expired payload alike, so a caller can't use the
failure mode as an oracle.

Errors:

```ts
import {
  ForbiddenError,
  InvalidCredentialsError,
  SessionExpiredError,
} from "@anbase/auth";

throw new SessionExpiredError(); // 401, default message
throw new InvalidCredentialsError("bad password"); // 401, custom message
```

Organization membership - re-read on every call, never cached in the
session, so a removed member loses access on their next request:

```ts
import { createMembershipGuard } from "@anbase/auth";

const guard = createMembershipGuard({
  roles: ["owner", "admin", "member"], // highest first: rank is position
  lookup: {
    // your store: null when the user is not a member
    findRole: async ({ organizationId, userId }) =>
      (await members.find(organizationId, userId))?.role ?? null,
  },
});

const membership = await guard.require({
  organizationId,
  userId: session.user.id,
  minimumRole: "admin", // optional: unset admits any member with a known role
});
membership.role; // "owner" | "admin" | "member" - the highest stored role
```

`require` throws `NotFoundError` (404) for a non-member - the organization's
existence is not revealed - and `ForbiddenError` (403) for a member below
`minimumRole` or whose stored roles are all unknown. A stored role may list
several roles comma-joined (`"member,admin"`), as better-auth stores them;
the highest known one counts. `roleSeparator` changes the `","`, and
`errors: { notFound?, forbidden? }` replaces either error with a factory of
your own (default `NotFoundError` and `ForbiddenError`).

API keys - a key is `prefix + 32 random base62 characters + a 6-character
CRC32 checksum`, GitHub token style, so a truncated or mistyped key is
refused before any database lookup:

```ts
import {
  bearerToken,
  createApiKeyFormat,
  createApiKeyVerifier,
} from "@anbase/auth";

const format = createApiKeyFormat({ prefix: "acme_" });
const key = format.generate(); // "acme_" + 32 random + 6 checksum characters
format.isWellFormed(key); // true; false for any typo or truncation

const verifier = createApiKeyVerifier({
  format,
  store: {
    findByHash: async (hash) => keys.findByHash(hash), // StoredApiKey | null
    ownerExists: async (owner) => owners.exists(owner), // user, organization or membership still there
    touch: async (id, at) => keys.setLastUsed(id, at),
  },
  lastUsedThrottleMs: 5 * 60 * 1000, // the default
  onTouchError: (error) => logger.warn({ err: error }, "last-used write failed"),
});

const token = bearerToken(request); // null unless "Authorization: Bearer <token>"
if (token === null) throw new UnauthenticatedError();
const result = await verifier.verify(token, { scopes: ["projects:read"] });
if (!result.ok) throw new UnauthenticatedError(); // result.code says why
result.principal; // { keyId, owner, scopes, expiresAt }
```

| Option | Type | Default | Effect |
|---|---|---|---|
| `createApiKeyFormat` `prefix` | string, 1-32 of `A-Za-z0-9_-` | required | the start of every key; end it in `_` |
| `createApiKeyFormat` `entropyLength` | integer 22-128 | 32 (about 190 bits) | random characters per key |
| `createApiKeyVerifier` `format` | `ApiKeyFormat` | required | refuses malformed tokens before the store |
| `store` | `ApiKeyStorePort` | required | `findByHash(hash)`, `ownerExists(owner)` and `touch(id, at)` |
| `hash` | `(token) => Promise<string>` | `hashApiKey` (SHA-256, base64url, no padding - what `@better-auth/api-key` stores) | how a token is looked up |
| `lastUsedThrottleMs` | number, 0 or more | 300000 (5 minutes) | a key's last use is written at most once per window; 0 writes every use |
| `now` | `() => Date` | `new Date()` | the clock |
| `onTouchError` | `(error) => void` | rethrow (verification fails) | what a failed last-used write does |

`verify` never throws for a bad token; it returns `{ ok: false, code }` with
`code` one of `API_KEY_VERIFY_CODES`: `malformed` (checksum or shape),
`unknown` (no such key), `disabled`, `no_expiry` (every key must expire, so
one stored without an expiry is refused), `expired`, `owner_gone` (the
store's `ownerExists(owner)` answered false, or `findByHash` returned the key
with `owner: null`), `insufficient_scope`. Answer the client with one generic
401 and log the code; the codes are for you, not the caller.
`principal.owner` is one of (`API_KEY_OWNER_KIND`):

| `kind` | Fields | Acts for | `ownerExists` checks |
|---|---|---|---|
| `user` | `userId` | the user, in every organization they belong to | the user still exists |
| `organization` | `organizationId` | the organization, whoever made the key | the organization still exists |
| `member` | `userId`, `organizationId` | the user, within that one organization | the user is still a member of it |

`ownerExists` runs on every verification, so a key of a deleted user, a
deleted organization or a member who left stops working on its next request,
whatever the database still holds. Upgrading from `@anbase/auth` 0.3 means
adding `ownerExists` to your own `ApiKeyStorePort` (TypeScript names the
missing member); the adapter `anbase` generates has it.

`bearerToken` follows RFC 6750: the scheme is case-insensitive, the token is
`b64token` characters only, and anything else - another scheme, a missing
token, trailing text, two `Authorization` headers - is `null`.

## Protecting an MCP server or API with OAuth access tokens

`createProtectedResourceGuard` is the resource-server half of OAuth: it
decides whether a request's `Authorization: Bearer` token may be used on
this resource, and when not, returns the exact `401`/`403` and
`WWW-Authenticate` value an OAuth MCP client (Claude, Claude Desktop,
claude.ai, Claude Code, MCP Inspector) follows to discover the
authorization server and sign the user in (MCP authorization spec
2026-07-28; RFC 6750 section 3; RFC 9728 sections 3 and 5.1).

- Use it for any endpoint that accepts OAuth access tokens issued for it:
  a remote MCP server, or an API third-party clients call on a user's behalf.
- It does not issue tokens, and it is not an MCP transport: the
  authorization server (better-auth with its OAuth provider plugin, or any
  other) issues them, and your MCP handler serves the protocol behind the
  guard.
- Header-capable clients with a pasted key stay on API keys
  (`createApiKeyVerifier` above). An endpoint can accept both: send a token
  that passes the key format's `isWellFormed` to the API key verifier and
  anything else to the guard.

What the guard checks, in order, after the verifier says the token is
authentic: `iss` is one of `issuers`, `aud` names `resource` (scheme and
host compared case-insensitively, RFC 8707 section 2), `exp` is present and
in the future, `nbf` (when present) has passed, then every required scope is
granted. A token without `exp` is refused: every token it accepts expires.

### Example: an MCP endpoint behind better-auth tokens

The verifier adapter proves the token is authentic; `verifyJwsAccessToken`
from `better-auth/oauth2` checks the signature against the authorization
server's key set (tested against a real better-auth `jwt()` instance):

```ts
import {
  type AccessTokenVerifierPort,
  createProtectedResourceGuard,
} from "@anbase/auth";
import { verifyJwsAccessToken } from "better-auth/oauth2";

const ISSUER = "https://app.example.com/auth";
const RESOURCE = "https://api.example.com/mcp";

class KeySetUnavailable extends Error {}

async function keySet() {
  const response = await fetch(`${ISSUER}/jwks`);
  if (!response.ok) throw new KeySetUnavailable(`jwks answered ${response.status}`);
  return response.json();
}

const verifier: AccessTokenVerifierPort = {
  async verify(token) {
    try {
      return await verifyJwsAccessToken(token, {
        jwksFetch: keySet,
        verifyOptions: { issuer: ISSUER, audience: RESOURCE },
      });
    } catch (error) {
      if (error instanceof KeySetUnavailable) throw error;
      return null;
    }
  },
};

export const mcpGuard = createProtectedResourceGuard({
  resource: RESOURCE,
  authorizationServers: [ISSUER],
  verifier,
  requiredScopes: ["read"],
  scopesSupported: ["read", "write"],
});
```

Serve the metadata and guard the endpoint (Elysia shown; any framework that
hands you a `Request` works the same):

```ts
new Elysia()
  .get(mcpGuard.metadataPath, () => mcpGuard.metadata)
  .post("/mcp", async ({ request, set }) => {
    const result = await mcpGuard.authenticate(request, { scopes: ["write"] });
    if (!result.ok) {
      set.status = result.status;
      set.headers["www-authenticate"] = result.wwwAuthenticate;
      return { jsonrpc: "2.0", error: { code: -32001, message: "Unauthorized" }, id: null };
    }
    return handleMcp(request, result.principal); // principal.subject is the user id
  });
```

What the client sees (resource `https://api.example.com/mcp`):

| Request | Status | `WWW-Authenticate` |
|---|---|---|
| no token | 401 | `Bearer scope="read write", resource_metadata="https://api.example.com/.well-known/oauth-protected-resource/mcp"` |
| forged, expired, wrong audience or issuer, or DPoP-bound (`cnf`, RFC 9449 section 7.2) | 401 | `Bearer error="invalid_token", resource_metadata="...", error_description="..."` |
| valid, missing a scope | 403 | `Bearer error="insufficient_scope", scope="read write", resource_metadata="...", error_description="..."` |

The `scope` of a 403 names every scope the request needs, not only the
missing one, so the client re-authorizes once (MCP "Scope Challenge
Handling").

### Options

| Option | Type | Default | Effect |
|---|---|---|---|
| `resource` | https URL (http on `localhost`, `127.0.0.1`, `[::1]` only), no query, fragment or credentials | required | the audience tokens must carry, repeated exactly as `resource` in the metadata |
| `authorizationServers` | issuer URLs, at least one | required | `authorization_servers` in the metadata; Claude uses only the first |
| `verifier` | `AccessTokenVerifierPort` | required | proves a token authentic; returns its claims or `null`, throws only when it cannot run |
| `issuers` | issuer URLs | `authorizationServers` | the `iss` values accepted |
| `requiredScopes` | scope tokens | none | needed by every request; `authenticate(request, { scopes })` adds per-request ones |
| `challengeScopes` | scope tokens | `requiredScopes` | the `scope` of the 401 to a request with no token |
| `scopesSupported` | scope tokens | none (omitted) | `scopes_supported` in the metadata; leave `offline_access` out (MCP spec) |
| `resourceName`, `resourceDocumentation` | string, URL | none | RFC 9728 `resource_name`, `resource_documentation` |
| `clockToleranceSeconds` | number, 0 or more | `0` | slack on `exp` and `nbf` |
| `isScopeSatisfied` | `(required, granted) => boolean` | exact membership (`exactScopeMatch`) | a scope hierarchy, e.g. `files` covering `files:read` (the MCP spec requires servers to honour theirs) |
| `descriptions` | per refusal, printable ASCII without `"` or `\` | `DEFAULT_REFUSAL_DESCRIPTIONS` | the `error_description` sent |
| `now` | `() => Date` | the clock | for tests |

The guard exposes `metadata` (the RFC 9728 document), `metadataUrl` (what
the challenge points at) and `metadataPath` (`/.well-known/oauth-protected-resource`
followed by the resource's path, RFC 9728 section 3.1). The principal of an
accepted token carries `subject` (`sub`), `clientId` (`client_id`, else
`azp`), `scopes`, `expiresAt` and the raw `claims`.

### Gotchas

- Serve the metadata at `metadataPath` on the resource's own origin, or the
  client's fallback probing 404s; behind a platform that only routes
  `/mcp/*`, the `resource_metadata` pointer in the 401 is what makes
  discovery work, so never drop the header.
- `resource` must equal, character for character, the URL users add in
  their client, and the `resource` the client sends when it asks for a
  token; a trailing-slash or path difference makes every token a
  `wrong_audience` refusal.
- The adapter decides what "cannot run" means: rethrow a key-set fetch
  failure, return `null` for a bad signature. The guard lets a thrown
  error propagate, so it surfaces as your framework's 500, not a 401.
- A description containing `"`, `\` or a line break is refused when the
  guard is created (`description must be printable ASCII without " or \`),
  so no value can break out of the header.
- Log `result.refusal`, never the token or `result.principal.claims` whole.

## Common mistakes

| Mistake | Why it's wrong |
|---|---|
| Reading the `OAuth2Error` message for diagnostics and logging the raw response body separately | The client deliberately withholds the raw body (it can contain `client_secret`) - don't work around this by fetching/logging the body yourself in the same call site |
| Calling `revokeAtProvider` on a provider config with no `revokeUrl` and expecting a silent no-op | It throws `OAuth2Error` immediately by design - check `config.revokeUrl` first if revocation is optional for that provider |
| Branching on *why* `verifyPayload` returned `null` (expired vs. tampered vs. malformed) | It's one `null` on purpose - treat every `null` as "reject and restart the flow," never as an oracle for what went wrong |
| Assuming `parseTrustedOrigins` accepts origins with a path or trailing slash | It only keeps entries where `new URL(entry).origin === entry` - `https://a.example/path` and malformed entries are silently dropped, not thrown |
| Wiring this package in expecting it to *be* better-auth/next-auth/Clerk, or provide a session store | It has no session storage, no library adapter, and no opinion on where sessions live - it only guards/validates data your existing auth stack already produces |
| Answering a non-member with 403 | A 403 confirms the organization exists; `createMembershipGuard` answers 404 to non-members on purpose |
| Caching the membership in the session and checking that | A removed member keeps access until the session ends; call `guard.require` on every request, it reads the store each time |
| Returning `result.code` to an API client | It tells an attacker which keys exist, are disabled or expired; answer one 401 and log the code |
| Writing a key's last use on every request | One write per request per key; the verifier throttles it (`lastUsedThrottleMs`) |
| Generating keys with `crypto.randomUUID()` or a plain random string | No checksum, so every typo costs a database lookup and secret scanners cannot recognise the key; use `createApiKeyFormat` |
| Checking only the token's signature on an MCP endpoint | A token issued for another resource of the same authorization server passes; the guard also checks `aud` against `resource`, the issuer and `exp` (RFC 8707 section 2, required by the MCP spec) |
| Answering an unauthenticated MCP request with 403, or a 200 carrying `WWW-Authenticate` | Clients start sign-in only on a 401 with `resource_metadata`; send `result.status` and `result.wwwAuthenticate` as the guard returns them |
| A verifier adapter that returns `null` when the key set cannot be fetched | Every client then gets `invalid_token` and re-authorizes in a loop during an outage; return `null` for a bad token only and rethrow the fetch failure |

## Applying and changing organizations and API keys

This section is the procedure an agent in an anbase project follows to turn
organizations or API keys on, change them, or turn them off. It stands in
for a dedicated agent: delegate to it by name ("follow anbase-auth's
Applying and changing organizations and API keys").

### When to use it

- **Organizations**: users belong to one or more organizations (teams,
  workspaces, companies) with ordered roles, invitations by email, and every
  organization-scoped route checks membership. Not for a single-tenant app
  with admin flags on users.
- **API keys**: scripts, integrations or an MCP server call your API without
  a browser session. Not for service-to-service calls you control both ends
  of (use a shared secret or mTLS), and not as a session substitute - a key
  never creates a browser session.

### Turning them on

In a project that already has the `auth` module:

```sh
anbase upgrade auth --answer auth.organizations=true --apply
anbase upgrade auth --answer auth.apiKeys=true --answer auth.apiKeyScopes=projects:read,projects:write --apply
```

In a new project or with `anbase add`, pass the same `--answer` flags to
`anbase init` / `anbase add auth`. Without `--apply`, `upgrade` prints the
plan and writes nothing. Answers are recorded in `.anbase/manifest.json`,
so later upgrades keep them; change one by running `upgrade` again with the
new value.

`--apply` then does, on the real project:

1. writes the files below (and merges `apps/backend/src/lib/auth.ts`,
   `auth-client.ts` and `auth-port.ts` three-way if you edited them),
2. installs `@anbase/auth` (and, for API keys, `@better-auth/api-key` in the
   backend and the client; see "better-auth plugins install at better-auth's
   version" below),
3. re-runs better-auth's schema generator into
   `packages/db/src/schemas/auth.ts`,
4. with organizations, the first time only: runs `bun run db:generate` for
   the new tables, then adds a custom migration with a unique
   `(organization_id, user_id)` index on `member`.

Then run the migrations yourself:

```sh
bun run db:generate   # not needed when this same --apply turned organizations on: it already did
bun run db:migrate
```

Invitations need `WEB_APP_URL` (the web app's public URL) in the backend's
environment; it is added to `.env.example` with the local web URL. Unset or empty,
the backend uses the local web URL in development and **refuses to start in
production** (`config.env.isProduction`) with `WEB_APP_URL must be set in
production: invitation links point at it.`

Invitations are accepted or declined only by a signed-in user with a
**verified** email address matching the invitation
(`requireEmailVerificationOnInvitation: true`). Email OTP and magic-link
sign-ins verify the address themselves; with password sign-up only, turn on
better-auth's email verification or invitees cannot accept.

### Answers

| Answer | Type | Default | Effect |
|---|---|---|---|
| `auth.organizations` | boolean | `false` | better-auth's organization plugin, the guard, the index migration |
| `auth.roles` | comma list, highest first | `owner,admin,member` | `ORGANIZATION_ROLES`; by rank the first role gets better-auth's owner permissions, the last its member permissions, any between its admin ones, unless `rolePermissionSets` names it; any other role is refused |
| `auth.rolePermissionSets` | empty, or comma list of `<role>=<set>`, set one of `owner`, `admin`, `member` | empty (every role by rank) | better-auth's permission set per role in `ROLE_PERMISSIONS`; a role left out keeps its set by rank. A role may not get a stronger set than a role above it (`owner` > `admin` > `member`) |
| `auth.rolePermissions` | empty, or comma list of `<role>=<resource>:<action>`, several permissions of one role joined with `+` | empty (every role from `rolePermissionSets`) | the role's own permissions in `ROLE_PERMISSIONS`, as `defaultAc.newRole({ ... })`, in place of a set; resources and actions are better-auth's organization statement: `organization:update`/`delete`, `member:create`/`update`/`delete`, `invitation:create`/`cancel`, `team:create`/`update`/`delete`, `ac:create`/`read`/`update`/`delete`. A role named here may not also be in `rolePermissionSets`, and may not hold a permission a role above it lacks (see "Giving a role its own permissions") |
| `auth.creatorRole` | the first of `roles` | the first role | the role of whoever creates an organization; better-auth protects this role from demotion and removal, and ranks go by position, so it must be the highest - reorder `roles` to change it |
| `auth.invitations` | boolean | `true` | emailed invitations and the invitation page; `false` refuses creating one |
| `auth.invitationExpiresInSeconds` | integer 300-2592000 | `172800` (48 hours) | how long an invitation stays valid |
| `auth.membershipLimit` | integer 1-1000000 | `100` | most members per organization |
| `auth.organizationLimit` | integer 0-1000000 | `0` (no limit, better-auth's own default) | most organizations one user may belong to before `/organization/create` is refused (`You have reached the maximum number of organizations`, 403). better-auth counts every membership, the personal organization and organizations the user was invited to included, not only the ones they created |
| `auth.organizationNameMaxLength` | integer 1-1000 | `100` | most characters an organization name may have. `/organization/create` and `/organization/update` (browser or `auth.api`) refuse a longer one with `400` and the body `{ "code": "ORGANIZATION_NAME_TOO_LONG", "message": "An organization name may have at most 100 characters." }`, after the project's own `beforeCreateOrganization`/`beforeUpdateOrganization` hook, on the name that hook returns. The invitation email takes names up to the same value, and a personal organization's name is cut to it (at a whole character). Map the `code`, never the message, to your own copy |
| `auth.organizationNounAr` | 1-80 characters, not only whitespace, no `"` `\` `{` `}` control or bidi override characters | `مؤسسة` (since 0.23.0) | the Arabic word for an organization in the invitation email's `emailLocale=ar` copy. The English copy follows `auth.modelNames.organization` automatically; a renamed English model has no mechanical Arabic translation, so this names it directly. Change it with `anbase upgrade auth --answer auth.organizationNounAr=شركة --apply`, which rewrites `auth-invitation-email.ts` only while it is unedited; an edited file is left alone with an EDIT_KEPT warning. It only appears in the Arabic subject - the preheader and intro use the `{organization}` name, not the noun |
| `auth.personalOrgOnSignUp` | boolean | `false` | every new user gets an organization of their own, as `creatorRole`, named after the user (the email's local part when the user has no name, as OTP and magic-link sign-ups do), marked by a `personalOwnerId` column on `organization` (see "Personal organizations" below). It is written straight to the tables, so `organizationHooks` (`beforeAddMember`, `afterCreateOrganization`) do not run for it |
| `auth.personalOrgProtection` | boolean | `true` | with `personalOrgOnSignUp`: refuses inviting or adding anyone to a personal organization, deleting it, and its owner leaving it |
| `auth.apiKeys` | boolean | `false` | `@better-auth/api-key` and `createApiKeyVerifierAdapter` |
| `auth.apiKeyPrefix` | lowercase word ending in `_`, at most 17 characters | the app name, letters and digits only, plus `_` (`key_` if nothing is left) | the start of every key |
| `auth.apiKeyScopes` | comma list or empty | empty | the scopes a key may carry (`API_KEY_SCOPES`) |
| `auth.apiKeyDefaultScopes` | comma list of `apiKeyScopes`, or empty | empty | the scopes of a key made without naming any - every key made in the browser, since better-auth accepts `permissions` only server-side. Empty is least privilege: such a key passes no scope check |
| `auth.apiKeyOrgScoped` | boolean | the `organizations` answer | organization-owned keys besides user-owned ones; needs `organizations=true` |
| `auth.apiKeyOrgBinding` | `organization` or `member` | `organization` | what an organization key acts for: `organization` (the organization, whoever made it; the verifier's owner is `{ kind: "organization" }`) or `member` (the user who made it, within that organization only, refused once they leave it; owner `{ kind: "member", userId, organizationId }`). `member` needs `apiKeyOrgScoped`. A member who is demoted keeps their keys: re-check the role on each request with `organizationGuard.require({ minimumRole })`, as `requireKeyFor` does |
| `auth.apiKeyMaxExpiryDays` | integer 1-366 | `365` | the longest key lifetime; a key made without an expiry gets this one |
| `auth.apiKeyLastUsedThrottleSeconds` | integer 0-86400 | `300` | a key's last use is written at most once per window |

With `organizations` and `apiKeys` both off (the default), the module
generates exactly what it did before these answers existed.

#### Choosing a permission set per role

By rank, every role between the first and the last gets better-auth's
`admin` set, which invites, removes and re-roles members and updates the
organization (`better-auth/plugins/organization/access`). A product where
only the top role manages people names the others `member`:

```sh
anbase upgrade auth --answer auth.roles=owner,editor,viewer \
  --answer auth.rolePermissionSets=owner=owner,editor=member,viewer=member --apply
```

```ts
// apps/backend/src/lib/auth-organization.ts (generated)
const ROLE_PERMISSIONS = {
  owner: ownerAc,
  editor: memberAc,
  viewer: memberAc,
} satisfies Record<OrganizationRole, unknown>;
```

An editor's invite, role change or removal is then refused by better-auth
itself (`You are not allowed to invite users to this organization`, `... to
update this member`, `... to delete this member`); the role-rank guard still
runs for the roles that keep a managing set. For a mix between the three
(an editor that may invite but not remove), use `auth.rolePermissions`
below. `auth.rolePermissionSets=editor=admin,viewer=owner` is refused
(`auth: rolePermissionSets gives viewer owner, stronger than editor above it
(admin).`): a lower role must not manage people a higher one cannot.

#### Giving a role its own permissions

`auth.rolePermissions` gives a role exactly the permissions it names, one
`<resource>:<action>` at a time, instead of one of the three sets. Use it
when a role needs part of a set: an editor that updates the organization
and invites people, but cannot remove members or delete the organization.

```sh
anbase upgrade auth --answer auth.roles=owner,editor,viewer \
  --answer 'auth.rolePermissions=editor=organization:update+invitation:create+member:create+ac:read' --apply
```

```ts
// apps/backend/src/lib/auth-organization.ts (generated)
import {
  defaultAc,
  memberAc,
  ownerAc,
} from "better-auth/plugins/organization/access";

const ROLE_PERMISSIONS = {
  owner: ownerAc,
  editor: defaultAc.newRole({
    organization: ["update"],
    member: ["create"],
    invitation: ["create"],
    ac: ["read"],
  }),
  viewer: memberAc,
} satisfies Record<OrganizationRole, unknown>;
```

The editor's `/organization/update` and `/organization/invite-member`
succeed; `/organization/remove-member` is refused with `You are not allowed
to delete this member` and `/organization/delete` with `You are not allowed
to delete this organization`, where the `admin` set it had by rank allowed
removing members.

| Permission | What better-auth lets the role do |
|---|---|
| `organization:update`, `organization:delete` | update, delete the organization |
| `member:create`, `member:update`, `member:delete` | add a member, change a member's role, remove a member |
| `invitation:create`, `invitation:cancel` | invite, cancel an invitation |
| `team:create`, `team:update`, `team:delete` | teams (better-auth's teams feature, which anbase does not turn on) |
| `ac:create`, `ac:read`, `ac:update`, `ac:delete` | better-auth's dynamic roles; the `member` set holds `ac:read` |

How it composes with `auth.rolePermissionSets`:

- A role named in `auth.rolePermissions` gets those permissions and nothing
  else; one not named keeps its set from `auth.rolePermissionSets`, or by
  rank. A role in both answers is refused (`auth: rolePermissionSets names
  editor, which rolePermissions also names; keep it in one.`).
- `rolePermissions` in the project's auth extension file still wins over
  both, role by role.
- A role may not hold a permission any role above it lacks, whether the
  other role has a set or its own list:
  `auth: rolePermissions gives viewer ac:read, which editor above it does not have.`
  The `member` set holds `ac:read`, so a custom role above a `member` role
  needs `ac:read` too. Order the roles from most to fewest permissions.
- Every resource and action is checked against better-auth's statement
  before anything is written: `auth: rolePermissions gives editor
  billing:update; billing is not a resource, use one of organization,
  member, invitation, team, ac.`, `auth: rolePermissions gives editor
  member:read; member takes create, update, delete.` The generated
  `defaultAc.newRole` is typed by better-auth too, so `tsc` refuses an
  action a later better-auth drops.

Adopting it: `anbase upgrade auth --answer 'auth.rolePermissions=...' --apply`
rewrites `ROLE_PERMISSIONS` in `auth-organization.ts` (a merge when you
edited the file); no migration, secret or env var. Clearing the answer
(`--answer auth.rolePermissions=`) puts the role back on its set. In a
create-once project, write the `defaultAc.newRole({ ... })` entry above into
`ROLE_PERMISSIONS` by hand.

### Invitation email

With `auth.invitations` on, the module writes
`apps/backend/src/lib/auth-invitation-email.ts`: the copy in
`INVITATION_EMAIL_MESSAGES` (`en` and `ar`), rendered by `@anbase/email`'s
`defineEmailTemplate` (which escapes every value and checks the link) and
sent through `deliverAuthEmail` in `auth-email.ts` with an html and a text
part. `auth-organization.ts` calls its `sendInvitation` with better-auth's
invitation data (`organization.name`, `inviter.user.name`, `role`: better-auth
`plugins/organization/types.d.mts` `sendInvitationEmail`).

- **Language**: `auth.emailLocale` picks `en` (default) or `ar` (rtl).
- **Placeholders**: `{organization}` (its name), `{inviter}` (the inviting
  user's name) and `{role}` (the role offered).
- **The word for an organization**: the English subject uses the
  organization model's name from `auth.modelNames` as words
  (`organization=workspace` gives `You're invited to join a workspace`;
  `teamSpace` gives `a team space`). The Arabic copy has no mechanical
  translation for a renamed model, so it names its own word with
  `auth.organizationNounAr` (default `مؤسسة`).
- **Default English**: subject `You're invited to join an organization`,
  text `You're invited to join <name>.` and an `Open the invitation`
  button, as earlier versions sent, now in the template's layout with a
  text part and the preheader `<inviter> invited you to join <name> as
  <role>.`
- **Organization names have a length limit**, `auth.organizationNameMaxLength`
  (default `100`), written into both `auth-organization.ts` and this file
  as `ORGANIZATION_NAME_MAX`. Creating or renaming an organization with a
  longer name is refused with the code `ORGANIZATION_NAME_TOO_LONG`, so no
  invitation row exists without its email. The template still throws
  `InvalidEmailMessageError` for a longer name (a project that edited the
  limit out of `auth-organization.ts`, or rows written before the limit),
  which better-auth only logs (`context/create-context.mjs`
  `runInBackgroundOrAwait`) while the invitation stays. Change the limit
  with `anbase upgrade auth --answer auth.organizationNameMaxLength=<n>
  --apply`, which rewrites both files.

The file is yours: edit the copy, and `anbase upgrade` merges template
changes into your edits. It is deleted, while unedited, once invitations
are off and `auth-organization.ts` no longer imports it. Adopting it in an
existing project: `anbase upgrade auth --apply` writes the file, merges
the change into `auth-organization.ts`, rewrites `auth-email.ts` with
`deliverAuthEmail` and installs `@anbase/email` in `apps/backend`.

### Sizing the registration limit

How the limit counts (better-auth 1.7.7, `better-auth/dist/api/rate-limiter`;
the rule is `@better-auth/oauth-provider`'s `rateLimit.register`, the
`mcpRegistrationMax`/`mcpRegistrationWindowSeconds` defaults in the table
above):

- One counter per client address and path (`<address>|/oauth2/register`),
  read through `auth.ipAddressHeaders` and `auth.trustedProxies`.
- Each admitted registration adds one and restarts the window. Once an
  address reaches `mcpRegistrationMax`, its next registrations answer `429`
  with `X-Retry-After` until `mcpRegistrationWindowSeconds` have passed since
  its last admitted one; then the counter starts again at one.
- An admitted registration can still fail its own checks (a bad
  `redirect_uris`, an `mcpRedirectOrigins` refusal) and store nothing, so the
  limit bounds the client rows one address can create, not the rows it does
  create.

Four other answers change this before the rule above ever runs:

- `auth.rateLimitRules` with an entry for `/oauth2/register` replaces
  `mcpRegistrationMax` outright.
- `auth.rateLimit=off` turns off every rate limit, including this one;
  `=production` runs it only in production.
- `auth.rateLimitScaleEnv` multiplies `rateLimitMax` and `rateLimitRules`
  maxes for a load-tested environment, not this limit - a staging run with
  the scale set still hits the plain default.
- `auth.rateLimitStorage=memory` keeps the counter in the process, so it does
  not hold across a multi-instance or Workers deployment.

Why a hosted client can reach it:

- "DCR causes Claude to register a new client on every fresh connection,
  which can result in very large numbers of registered clients on your
  authorization server"
  ([claude.com/docs/connectors/building/authentication](https://claude.com/docs/connectors/building/authentication),
  "DCR and CIMD details").
- "Anthropic's outbound traffic to your server originates from
  `160.79.104.0/21`" (same page, "Network reference"; also
  [platform.claude.com/docs/en/api/ip-addresses](https://platform.claude.com/docs/en/api/ip-addresses),
  "Outbound IP addresses"). That is 2048 IPv4 addresses shared by every
  Claude user; the narrower `160.79.104.0/23` on that page is the inbound
  range, not where requests to you come from.
- So the registrations of unrelated users who open fresh connections
  through the same egress address share one counter.

Why the default stays at the value above: neither page says how Claude's
connections spread over the 2048 addresses, so no per-address figure, and no
range, follows from them. The number depends on how many of your users open
fresh connections in the same window, which only your own traffic shows.
Raising the default would also raise, for every project (most of which
Claude never reaches), how many client rows any one address may create.

Sizing it for your server:

1. Make sure the limiter sees real addresses first: with no trusted client
   address, every caller shares one bucket and the default applies to the
   whole internet (see "Token storage, rate limits and cookies in the auth
   module").
2. Count the `429`s the registration endpoint
   (`<publishedPrefix>/oauth2/register`; the backend's access log records it
   as `/api/auth/oauth2/register`) answered callers in `160.79.104.0/21`,
   keyed by the client address as step 1 resolves it - the most registrations
   one address sent within any `mcpRegistrationWindowSeconds` span, admitted
   plus refused. None means the default holds.
3. Otherwise raise `mcpRegistrationMax` to that figure:
   `anbase upgrade auth --answer auth.mcpRegistrationMax=<n> --apply`.

For a server listed in Claude's directory, Anthropic's advice is to avoid the
registration call altogether: "For servers expecting high traffic from the
directory, prefer CIMD or `oauth_anthropic_creds` over DCR" (same page).
CIMD is `auth.mcpClientMetadataDocuments` (Bun backends only, see "Client ID
metadata documents"); with it on, `auth.mcpClientRegistration=none` closes
the registration endpoint and this limit no longer applies.

### What gets generated

| File | What it is | Yours to edit? |
|---|---|---|
| `apps/backend/src/lib/auth-organization.ts` | `ORGANIZATION_ROLES`, `CREATOR_ROLE`, `ROLE_SEPARATOR`, `MEMBER_MODEL`, the permission set per role (`ROLE_PERMISSIONS`), the plugin, the role hooks, the role-rank guard, the invitation email and `organizationPlugins`, which `auth.ts` spreads into `plugins` | yes: permissions, email copy, the personal organization's name |
| `apps/backend/src/lib/organization-guard.ts` | `organizationGuard`, `createMembershipGuard` over better-auth's `member` table | yes |
| `apps/backend/src/lib/organization-audit.ts` | `organizationAuditPlugins`, which `auth-organization.ts` spreads into its plugins: empty without the `audit` module, and with it a plugin writing one audit row per organization change; and `auditPersonalOrganization`, which the personal organization code calls once it creates one (a no-op without `audit`) (see "Audit rows for organization changes" below) | no: anbase rewrites it whole when `audit` is added or removed |
| `apps/client/src/app/<publishedPrefix>/invitation/page.tsx` | the page an invitation link opens (`?id=`), with `SENT_LINKS.invitation` in `packages/shared/sent-links` (a `createSentLinks` table from `@anbase/sent-links`, see `anbase-sent-links`) | yes: copy; move it only with its `SENT_LINKS` entry |
| `apps/client/src/components/auth/invitation-actions.tsx` | Accept / Decline through `@anbase/auth-ui`'s organization port; copy from the auth config's `messages` (`invitation*`), the link after answering goes to `redirect.fallback` | yes |
| `packages/db/drizzle/<n>_auth_member_unique.sql` | the unique `(organization_id, user_id)` index, on better-auth's default table and column names (`member`, `organization_id`, `user_id`) | never; add a new migration instead |
| `apps/backend/src/lib/auth-api-keys.ts` | `API_KEY_SCOPES`, `API_KEY_FORMAT`, the plugin options, a policy hook, `apiKeyPlugins` | yes |
| `apps/backend/src/lib/api-key-verifier.ts` | `createApiKeyVerifierAdapter(logger)`, which returns the `ApiKeyVerifierPort` adapter; build it once where the app builds its logger | yes |

`auth-client.ts` gains `organizationClient()` / `apiKeyClient()` and
`auth-port.ts` an `organization` group, so screens use
`useActiveOrganization()` from `@anbase/auth-ui`.

### Using them in routes

```ts
import { API_KEY_OWNER_KIND, type ApiKeyPrincipal, bearerToken } from "@anbase/auth";
import { NotFoundError, UnauthenticatedError } from "@anbase/errors";
import { auth } from "../lib/auth";
import { createApiKeyVerifierAdapter } from "../lib/api-key-verifier";
import { organizationGuard } from "../lib/organization-guard";

// Once, next to the app's logger (createLogger in src/index.ts):
const apiKeyVerifier = createApiKeyVerifierAdapter(logger);

// A session route scoped to an organization:
const session = await auth.api.getSession({ headers: request.headers });
if (!session) throw new UnauthenticatedError();
await organizationGuard.require({
  organizationId: params.organizationId,
  userId: session.user.id,
  minimumRole: "admin",
});

// An API-key route scoped to an organization. A valid key is not access to
// every organization: check the key's owner against the route's organization.
async function requireKeyFor(organizationId: string, principal: ApiKeyPrincipal) {
  const { owner } = principal;
  if (owner.kind === API_KEY_OWNER_KIND.organization) {
    if (owner.organizationId !== organizationId) throw new NotFoundError();
    return;
  }
  if (owner.kind === API_KEY_OWNER_KIND.member && owner.organizationId !== organizationId) {
    throw new NotFoundError();
  }
  // user and member keys: the maker's role in this organization, re-read now.
  await organizationGuard.require({ organizationId, userId: owner.userId });
}

const token = bearerToken(request);
const result = token === null ? null : await apiKeyVerifier.verify(token, { scopes: ["projects:read"] });
if (!result?.ok) throw new UnauthenticatedError();
await requireKeyFor(params.organizationId, result.principal);
```

Keys are created, listed, updated and revoked through better-auth's own
endpoints (`authClient.apiKey.create/list/update/delete` in the browser,
`auth.api.createApiKey` on the server). From the browser a session is
required and the key belongs to the signed-in user, or, with
`{ configId: "organization", organizationId }`, to the organization.
A browser-made key carries `apiKeyDefaultScopes` and nothing else: better-auth
refuses `permissions` from a client. For a key with chosen scopes, add a
server route that checks the session and calls
`auth.api.createApiKey({ body: { userId: session.user.id, permissions: { scope: [...] }, expiresIn } })`
without forwarding the request headers; the policy hook refuses any scope
outside `API_KEY_SCOPES`. The full key is returned once, on creation; the table
stores only its SHA-256 hash and the first characters (`start`) for display.

### What the generated code enforces

- Keys: hashed at rest, always expiring (a key made without `expiresIn` gets
  `apiKeyMaxExpiryDays`, longer is refused, an update may not remove the
  expiry), prefix fixed by the format (a request naming its own `prefix` is
  refused), scopes limited to `API_KEY_SCOPES`, never a session
  (`enableSessionForAPIKeys: false`), and better-auth's per-key rate limit
  (10 requests a day by default, a write per request) off - rate-limit the
  route instead, keyed by `principal.keyId`.
- Key owners: better-auth keeps one `referenceId` per key (a user id or an
  organization id) with no foreign key. The generated `api-key-binding`
  plugin adds two columns to `apikey`, filled right after a key is created:
  `userId` (the key's user: a user key's owner, or with
  `apiKeyOrgBinding=member` whoever made the organization key) and, with
  organization keys, `organizationId`. Each references its row with `ON
  DELETE CASCADE`, so deleting the user or the organization deletes its keys
  in the database; the verifier's `ownerExists` check refuses them even
  before that (`owner_gone`), including keys made before the columns
  existed and member-bound keys whose maker left the organization. The
  binding is written server-side only (both columns are `input: false`),
  never from the request body. When a member leaves an organization
  (`/organization/leave`) or is removed (`/organization/remove-member`,
  browser or `auth.api`), their keys in it (`organizationId` and `userId`
  both matching) are deleted, so switching `apiKeyOrgBinding` from `member`
  to `organization` later cannot bring a departed member's key back. Key `metadata` stays off
  (`enableMetadata: false`), so neither a client nor the verifier relies on
  it.
- Organizations: a role outside `ORGANIZATION_ROLES` is refused when
  inviting, adding or changing a member, including better-auth's own
  `owner`/`admin`/`member` names when your roles differ. better-auth itself
  guards only its creator role, so a middle role holding better-auth's admin
  permissions could otherwise promote itself or invite above itself: the
  generated role-rank guard runs before these endpoints, and reads each
  one's target from the same body field its handler reads:

  | Endpoint | Organization | Refused with 403 when |
  |---|---|---|
  | `/organization/invite-member` | body `organizationId`, or the active organization when missing or empty | the requested `role` ranks above the caller (`You can't give a role above your own.`); with `resend: true`, the pending invitation's stored role does |
  | `/organization/update-member-role` | same | the requested `role` ranks above the caller, or the member named by `memberId` does (`You can't change a member ranked above you.`) |
  | `/organization/remove-member` | same | the member named by `memberIdOrEmail` (a member id, or an email within the organization) ranks above the caller (`You can't change a member ranked above you.`) |
  | `/organization/cancel-invitation` | the invitation's own organization | the invitation's role ranks above the caller (`You can't cancel an invitation to a role above your own.`) |

  Comma-joined and array roles rank by their highest. On all four, a call
  whose organization cannot be resolved (`No organization to check your
  role in.`) or whose caller is not a member of it (`You are not a member of
  this organization.`) is refused. Equal rank is allowed: an admin can
  demote another admin, as better-auth's own admin permissions intend.

  Not covered, on purpose: `/organization/accept-invitation` and
  `/organization/reject-invitation` act on the caller's own invitation
  (better-auth checks the recipient's email), `/organization/leave` on the
  caller's own membership (better-auth keeps the last creator-role member),
  and server-only `addMember`, which trusts its caller. better-auth's
  `organizationHooks` receive the resolved member but not who is acting,
  which is why the check is a request hook rather than one of them.

### Personal organizations

With `auth.personalOrgOnSignUp=true`, `auth-organization.ts` adds a
`personalOwnerId` column to better-auth's `organization` table (through the
plugin's `schema.organization.additionalFields`): the id of the user whose
personal organization it is, `unique`, `input: false` (neither
`/organization/create` nor `/organization/update` accepts it, from a client
or `auth.api`), referencing `user.id` with `ON DELETE CASCADE`. The slug
(`personal-<userId>`) is only a starting value; the owner may rename it, so
code that needs "is this someone's personal organization" reads the column:

```ts
const personal = await adapter.findOne({
  model: "organization",
  where: [{ field: "personalOwnerId", value: session.user.id }],
});
```

| When | What happens |
|---|---|
| sign-up (`user.create.after`) | `ensurePersonalOrganization` creates the organization and the owner's membership in one transaction (a real one: see "Real transactions" below) |
| every sign-in (`session.create.before`) | the same call: a no-op when the marked organization exists, so a sign-up whose hook failed gets its organization on the next sign-in. A failed repair never blocks the sign-in: it is logged (`personal organization repair failed`, through `@anbase/logger` at `LOG_LEVEL`) and retried next time |
| a personal organization made before the column existed | the sign-in finds it by its generated slug, with the user as its **only** member in the creator role, and sets `personalOwnerId`, instead of making a second one. An organization with that slug and anyone else in it is never adopted. The check and the marker run in one transaction, and with `auth.personalOrgProtection` (the default) so does cancelling that organization's pending invitations (status `canceled`, so nobody joins it from an old invite; without protection a personal organization may have members, so they stay): a failure leaves it unmarked with its invitations open, never half adopted. Postgres's default READ COMMITTED takes no row lock, so a member added by a request committing at the same moment is not seen; protection then refuses further invites, and you remove that member by hand |
| deleting the user (`user.delete.before`, and the foreign key in the database) | the personal organization, and with it its members and invitations, is deleted |

Slugs starting with `personal-` are reserved whenever `personalOrgOnSignUp`
is on: `/organization/create` and `/organization/update` (browser or
`auth.api`) refuse them with `400 Organization slugs starting with
"personal-" are reserved.`, so no one can take the slug a new user's
personal organization would get. Saving a personal organization with its own,
unchanged slug is allowed, and so is its owner setting it back to a
`personal-<their id>` slug of their own after a rename.
`/organization/check-slug` answers the same `400` for a reserved slug, so a
form checking availability shows it as taken. When a sign-in repair finds
`personal-<id>` held by an organization it will not adopt, it creates the
personal organization as `personal-<id>-<8 random hex characters>`: the
`personalOwnerId` marker, not the slug, is what makes it personal.

With `auth.personalOrgProtection` (the default) on a personal organization:

| Call | Refused with 403 |
|---|---|
| `/organization/invite-member`, server-side `addMember` | `A personal organization cannot have other members.` |
| `/organization/accept-invitation` (an invitation made before protection was on) | `A personal organization cannot have other members.` |
| `/organization/delete` | `A personal organization is deleted with its user.` |
| `/organization/leave` by the owner (anyone else in it may always leave) | `You cannot leave your personal organization.` |

Adopting it in a project that already has personal organizations: `anbase
upgrade auth --apply` regenerates `packages/db/src/schemas/auth.ts` with the
column; then `bun run db:generate` and `bun run db:migrate`. Existing personal
organizations are marked on their owner's next sign-in; one whose slug the
owner changed is not recognised, and gets a new personal organization beside
it (set its `personalOwnerId` in a data migration first if that matters).

### Audit rows for organization changes

With the `audit` module applied (in either order), every organization change
made through better-auth writes one row through the generated `auditLog()`:
its endpoints, server-side `auth.api.*` calls (which run the same hooks), the
server-only `auth.api.addMember`, and the personal organization made at
sign-up. Nothing to call: the rows appear once both modules are in.

| Change | `action` | `targets` | `metadata` |
|---|---|---|---|
| `/organization/create` | `organization.created` | the organization | - |
| `/organization/update` | `organization.updated` | the organization | - |
| `/organization/delete` | `organization.deleted` | the organization | - |
| `/organization/invite-member` | `member.invited` | the invitation | `{ role }` |
| `/organization/accept-invitation` | `member.joined` | the new member | `{ role }` |
| server-only `auth.api.addMember` | `member.added` | the new member | `{ role }` |
| `/organization/reject-invitation` | `invitation.rejected` | the invitation | `{ role }` |
| `/organization/cancel-invitation` | `invitation.cancelled` | the invitation | `{ role }` |
| `/organization/remove-member` | `member.removed` | the member | `{ role }` |
| `/organization/update-member-role` | `member.role_changed` | the member | `{ role }` (the new one) |
| `/organization/leave` | `member.left` | the member | `{ role }` |
| the personal organization (`auth.personalOrgOnSignUp`), made at sign-up or by a sign-in's repair | `organization.created` | the organization | `{ userId }`, the user it was made for |

Every row has `scopeId` = the organization id, `actor` = `{ kind:
audit.sessionActorKind, id: <user id> }` for a signed-in caller (or `{ kind:
audit.serverActorKind, id: "server" }` for a server call without a session),
`surface` = `audit.authSurface`, and `requestId` = the request's
`x-request-id` when it is 8-128 of `A-Za-z0-9._-` (`@anbase/logger`'s `resolveRequestId`), else a new UUID. The
actions are the exported `ORGANIZATION_AUDIT_ACTIONS` (`as const`), so a
screen listing them imports the set. A refused call writes nothing. A
response the hook cannot read (a better-auth release that changed its shape)
writes no row and logs a warning, `organization change not audited:
unexpected response shape`, with the path.

A server-side `auth.api.createOrganization({ body: { userId, ... } })` with
no session records `metadata: { userId }`, the user it was made for.

`addMember` has no URL, so the hook recognises it by the operation id
better-auth gives an `auth.api` call (`addOrganizationMember`, or `addMember`
when a release drops that id). Called with a signed-in user's `headers`, it
records that user as the actor; with none, the server actor:

```ts
// A backend job adding a member directly: recorded as member.added by
// { kind: audit.serverActorKind, id: audit.serverActorId }.
await auth.api.addMember({ body: { userId, role: "member", organizationId } });
```

The personal organization is created straight in the tables, before the user
has a session, so its row always has the server actor and names the user in
`metadata.userId`; its `requestId` is the sign-up's (or sign-in's) request.
Only a newly created one is recorded: marking a legacy personal organization
(see "Personal organizations") writes no row.

The audit module's answers (`anbase-cli`, "Audit log") shape these rows:

| Answer | Type | Default | Effect |
|---|---|---|---|
| `audit.recordOrganizations` | boolean | `true` | `false` writes no rows (`organizationAuditPlugins` is empty) |
| `audit.organizationActions` | empty, or comma list of `<action>=<name>` | empty (the names in the table above) | renames actions, e.g. `member.invited=invite.sent`; names must stay distinct |
| `audit.organizationTargets` | empty, or comma list of `<target>=<name>` over `organization`, `member`, `invitation` | empty (those names) | renames the recorded `targets[].kind`, e.g. `invitation=invite`; names must stay distinct. Which target each endpoint touches (the table above) never changes, only its recorded name |
| `audit.organizationActionsOff` | empty, or comma list of action ids from the table above | empty (every action recorded) | drops the named actions' own endpoints from the generated `AUDITED_PATHS`, so that endpoint writes no row at all; the endpoint still runs, and a renamed-and-turned-off action still appears in `ORGANIZATION_AUDIT_ACTIONS`, just unwired |
| `audit.authSurface` | one of `audit.surfaces` | the first of `audit.surfaces`; required with `audit.setsFrom` | the rows' `surface` |
| `audit.serverActorKind` | one of `audit.actorKinds` | `system` | actor kind of a server call without a session |
| `audit.serverActorId` | 1-64 of `A-Za-z0-9._:-` | `server` | actor id of a server call without a session |
| `audit.organizationAuditFailure` | `log` or `fail` | `log` | a failed audit write after better-auth stored the change: `log` keeps the caller's `200` and logs `organization change not audited` at error level through `@anbase/logger`; `fail` answers `500` |

A value outside the sets fails before anything is written: `audit:
authSurface must be one of surfaces (api, mcp), not http.`

Gotchas:

- The row is written right after better-auth stores the change, not in its
  transaction: better-auth's organization endpoints expose none. A failed
  write cannot undo the change, so by default (`log`) the caller still gets
  its success and the failure is logged; alert on `organization change not
  audited`, or choose `fail` to answer `500` (for `addMember`, the call
  rejects) instead.
- The personal organization's row is written after its transaction commits,
  once the user exists, so a failed write is always logged (`organization
  change not audited`), whatever `audit.organizationAuditFailure` says: a
  sign-up never fails over it, and the organization is not created again -
  and since it is never retried, that row is never written later either;
  alert on `organization change not audited`.
- An endpoint called as a plain function (`addMember(options)(ctx)`), not
  through `auth.api`, skips better-auth's hooks and writes no row; record
  such a change yourself with `auditedTransaction` (`anbase-cli`, "Audit log").
- `organization-audit.ts` is rewritten when `audit` is added or removed; drop
  a whole action from it with `audit.organizationActionsOff`
  (`--answer audit.organizationActionsOff=member.invited,member.left`), and
  filter anything finer (by actor, by field changed) in your own after hook
  instead of editing it.

Adopting it in an existing project: `anbase upgrade auth` then
`anbase upgrade auth --apply`. `auth-organization.ts` gains the import and
`...organizationAuditPlugins` (a three-way merge when you edited it), and
`organization-audit.ts` is written. No migration. A project already on auth
before 0.20.0 gets the `addMember` and personal organization rows the same
way: `organization-audit.ts` is rewritten whole, and with
`auth.personalOrgOnSignUp` `auth-organization.ts` merges the call to
`auditPersonalOrganization` (a create-once project makes the change by hand,
as `anbase upgrade` lists it). If that project already records `addMember` or
the personal organization itself with `auditedTransaction`, remove that call on the same
upgrade or it now double-records. **A project with both
`auth.organizations` and `audit` starts recording organization changes on
this upgrade**, since `audit.recordOrganizations` defaults to `true`; pass
`--answer audit.recordOrganizations=false` to keep it off.

better-auth's own `addMember` is not transactional with its team-membership
limit check: a call refused with `TEAM_MEMBER_LIMIT_REACHED` can still leave
the member row in place, with no audit row for it either (the refusal is
logged as `organization change not audited: unexpected response shape`).

### Turning them off

`anbase upgrade auth --answer auth.organizations=false --apply` (or
`auth.apiKeys=false`) removes the plugin from the generated `auth.ts`,
client and port. Delete the organization or API key files by hand if you
no longer import them. Tables and rows stay: to drop them, re-run
`bunx auth@<version> generate --config apps/backend/src/lib/auth.ts --output
packages/db/src/schemas/auth.ts --yes` (`<version>`: the better-auth version
installed in `apps/backend`, see "Running the auth CLI by hand"), then `bun run db:generate`, review
the `DROP TABLE` statements, and `bun run db:migrate`. `anbase remove auth`
deletes every generated file and leaves the tables.

### Gotchas

| Symptom | Cause | Fix |
|---|---|---|
| `db:migrate` fails with `relation "member" does not exist` | the `auth_organizations` tables migration the module generated before the index was deleted | restore it from version control; never edit or reorder migrations that may have been applied |
| `auth: creatorRole "crew" must be the first (highest) of roles (lead, crew); reorder roles instead.` | `creatorRole` other than the first role | drop the answer, or list that role first in `roles` |
| `auth: apiKeyDefaultScopes write not in apiKeyScopes (read).` | a default scope outside the allowed set | add it to `apiKeyScopes` or drop it |
| A key of one organization reaches another organization's data | the route checked `verify` only | compare `principal.owner` with the route's organization, as `requireKeyFor` above does |
| A browser-made key fails every scope check | `apiKeyDefaultScopes` is empty (least privilege) | name default scopes, or make scoped keys from a server route |
| Invitees get `EMAIL_VERIFICATION_REQUIRED_BEFORE_ACCEPTING_OR_REJECTING_INVITATION` | password sign-ups are unverified | turn on better-auth's email verification |
| `auth: apiKeyOrgScoped needs organizations=true` | organization keys without organizations | turn organizations on, or drop the answer |
| `Unknown organization role: admin.` from an invite | your roles do not include better-auth's `admin` name | use one of `ORGANIZATION_ROLES` |
| Only the creator can create organization keys | better-auth checks the `apiKey` permission, which its built-in permission sets do not grant; the creator role bypasses it | extend `ROLE_PERMISSIONS` in `auth-organization.ts` with a role that has `apiKey: ["create", "read", "update", "delete"]` (better-auth's `createAccessControl`) |
| The backend exits with `WEB_APP_URL must be set in production: invitation links point at it.` | `WEB_APP_URL` unset where `NODE_ENV=production` | set it to the web app's public URL |
| `result.code` is `malformed` for a key that exists | the key was created before `apiKeyPrefix` changed, or copied truncated | a prefix change invalidates every earlier key's checksum: issue new keys, or keep the old prefix |
| A deleted user's or departed member's key still works in one of your routes | the route calls better-auth's own `auth.api.verifyApiKey`, which checks neither `ownerExists` nor the member binding | verify with the generated `createApiKeyVerifierAdapter(logger)` only |
| The membership index migration fails with `relation "member" does not exist` after you renamed the member model inside `auth-organization.ts` by hand | the index follows `auth.modelNames`/`auth.fieldNames`, not hand edits | name tables and columns through the answers (see "Naming the auth tables and columns") |

## Naming the auth tables and columns

Use `auth.modelNames`, `auth.fieldNames` and `auth.tableNamePrefix` when
the project's domain word differs from better-auth's (a `workspace`
instead of an `organization`, a `workspace_member` table) or its tables
must follow a naming scheme, and `auth.additionalFields` for columns of
your own on better-auth's tables (a user's `plan`, an organization's
`seats`). They map straight onto better-auth's own options
(`user.modelName`, `user.fields`, `user.additionalFields`, the organization
plugin's `schema`, `@better-auth/api-key`'s `schema`,
`@better-auth/oauth-provider`'s and the `jwt` plugin's `schema`,
`rateLimit.modelName`/`fields`), so the generated schema, the migrations
and every generated guard, hook and verifier follow them. Leave them empty
(the default) to keep better-auth's names; the generated files are then
exactly as before.

Set names before the first `bun run db:generate` of the tables they name:

```sh
anbase init app --preset full --answer auth.organizations=true \
  --answer 'auth.modelNames=organization=workspace,member=workspaceMember,invitation=workspaceInvitation' \
  --answer 'auth.fieldNames=member.organizationId=workspaceId,invitation.organizationId=workspaceId,session.activeOrganizationId=activeWorkspaceId' \
  --answer 'auth.additionalFields=user.plan=string:default=free,organization.seats=number:required:default=5'
```

| Answer | Type | Default | Effect |
|---|---|---|---|
| `auth.modelNames` | empty, or comma-separated `<model>=<name>` over `user`, `session`, `account`, `verification`, `rateLimit`, `organization`, `member`, `invitation`, `apikey`, `oauthClient`, `oauthResource`, `oauthClientResource`, `oauthRefreshToken`, `oauthAccessToken`, `oauthConsent`, `oauthClientAssertion`, `jwks` | empty | the model's name: the drizzle export and, in snake_case, the table (`workspaceMember` -> `workspace_member`) |
| `auth.fieldNames` | empty, or comma-separated `<model>.<field>=<name>` over that model's fields (below) | empty | the field's name: the drizzle property and, in snake_case, the column (`workspaceId` -> `workspace_id`) |
| `auth.tableNamePrefix` | empty, or lowercase letters and digits ending in `_` | empty | put before every model `auth.modelNames` does not name: `auth_` gives `auth_user`, `auth_session`, `auth_rate_limit`. The MCP OAuth models (`oauth*`, `jwks`) are left out: they keep better-auth's names unless `auth.modelNames` names them |
| `auth.additionalFields` | empty, or comma-separated `<model>.<field>=<type>[:required][:input][:default=<value>]` over `user`, `session`, `account`, `verification`, `organization`, `member`, `invitation`; `<type>` is `string`, `number`, `boolean` or `date` | empty | an extra column per entry (`input: false` unless `:input`); see "Extra columns" below |

A name is lowercase camelCase (`workspaceMember`; a capital is followed by
a lowercase letter, so not `keyV2`) or snake_case (`workspace_member`).
The fields each model has:

- `user`: name, email, emailVerified, image, createdAt, updatedAt
- `session`: expiresAt, token, createdAt, updatedAt, ipAddress, userAgent, userId, activeOrganizationId (with `auth.organizations`)
- `account`: accountId, providerId, userId, accessToken, refreshToken, idToken, accessTokenExpiresAt, refreshTokenExpiresAt, scope, password, createdAt, updatedAt
- `verification`: identifier, value, expiresAt, createdAt, updatedAt
- `rateLimit`: key, count, lastRequest
- `organization`: name, slug, logo, createdAt, metadata, personalOwnerId (with `auth.personalOrgOnSignUp`)
- `member`: organizationId, userId, role, createdAt
- `invitation`: organizationId, email, role, status, expiresAt, createdAt, inviterId
- `apikey`: configId, name, start, referenceId, prefix, key, refillInterval, refillAmount, lastRefillAt, enabled, rateLimitEnabled, rateLimitTimeWindow, rateLimitMax, requestCount, remaining, lastRequest, expiresAt, createdAt, updatedAt, permissions, metadata, userId, organizationId (with `auth.apiKeyOrgScoped`)
- `oauthClient`: clientId, clientSecret, clientDiscoveryId, disabled, skipConsent, enableEndSession, subjectType, scopes, clientCredentialsScopes, userId, createdAt, updatedAt, name, uri, icon, contacts, tos, policy, softwareId, softwareVersion, softwareStatement, redirectUris, postLogoutRedirectUris, backchannelLogoutUri, backchannelLogoutSessionRequired, tokenEndpointAuthMethod, applicationType, jwks, jwksUri, grantTypes, responseTypes, requirePKCE, dpopBoundAccessTokens, referenceId, metadata
- `oauthResource`: identifier, name, accessTokenTtl, refreshTokenTtl, signingAlgorithm, signingKeyId, allowedScopes, customClaims, dpopBoundAccessTokensRequired, disabled, createdAt, updatedAt, policyVersion, metadata
- `oauthClientResource`: clientId, resourceId, metadata, createdAt
- `oauthRefreshToken`: token, clientId, sessionId, userId, referenceId, authorizationCodeId, resources, requestedUserInfoClaims, expiresAt, createdAt, revoked, rotatedAt, rotationReplayResponse, rotationReplayExpiresAt, authTime, confirmation, scopes
- `oauthAccessToken`: token, clientId, sessionId, userId, referenceId, authorizationCodeId, resources, requestedUserInfoClaims, refreshId, expiresAt, createdAt, revoked, confirmation, scopes
- `oauthConsent`: clientId, userId, referenceId, resources, requestedUserInfoClaims, scopes, createdAt, updatedAt
- `oauthClientAssertion`: expiresAt
- `jwks`: publicKey, privateKey, createdAt, expiresAt, alg, crv

The `oauth*` models and `jwks` exist only with `auth.mcpOAuth=true` (see
"Naming the OAuth tables" under "Letting MCP clients sign in with OAuth").

### Extra columns

Each `auth.additionalFields` entry becomes a better-auth field attribute in
the model's options (`auth.ts` for `user`, `session`, `account`,
`verification`; the organization plugin's `schema` for `organization`,
`member`, `invitation`), and a column after `db:generate`:

```ts
// auth.ts, from auth.additionalFields=user.plan=string:default=free
user: {
  additionalFields: {
    plan: {
      type: "string",
      required: false,
      input: false,
      defaultValue: "free",
    },
  },
},
```

| Flag | Default | Effect |
|---|---|---|
| `:required` | off | `required: true` and `NOT NULL`; needs `:default`, because better-auth writes rows no request body reaches: a session (`db/internal-adapter.mjs` `createSession`), a magic-link or OAuth user (`plugins/magic-link/index.mjs`, `oauth2/link-account.mjs`) and a member (`plugins/organization/adapter.mjs` `createMember`) |
| `:input` | off | `input: true`: a request body may set it |
| `:default=<value>` | none | `defaultValue` on create: letters, digits and `_ . -`, a number for `number`, `true`/`false` for `boolean`; none for `date` |

Each flag may appear once. What `input: false` (no `:input`) does, by
endpoint (better-auth 1.7.7):

- User and session bodies (sign-up, update-user; `db/schema.mjs`
  `parseInputData`): on create, a column with a default takes the default
  whatever the body sends; without a default, a truthy value is refused
  with `400 FIELD_NOT_ALLOWED` (`plan is not allowed to be set`). On
  update, a truthy value gets the same `400` and a falsy one is dropped.
- Organization, member and invitation endpoints (`db/to-zod.mjs`, the
  body schema of `plugins/organization/routes/crud-org.mjs`): the field is
  left out of the body schema, so a value sent for it is stripped without
  an error.

`input` stays off unless named, because better-auth's own default is on:
a column with it on is one any signed-in user could write about
themselves. Adding an extra column to a table already migrated is fine
(drizzle-kit writes `ALTER TABLE ... ADD COLUMN`); removing one, changing
its type or turning `:required` on for it is refused like a rename
(below): `SET NOT NULL` fails while any row holds a null.

What it writes:

- `apps/backend/src/lib/auth.ts`: `user`, `session`, `account`,
  `verification` blocks with `modelName`, `fields` and `additionalFields`,
  only for the models you named or extended.
- `auth-organization.ts`: the organization plugin's `schema` option (and
  `fieldName` on the `personalOwnerId` marker).
- `auth-api-keys.ts`: `apiKey([...], { schema: API_KEY_SCHEMA })`, and the
  same `modelName` on the key-binding plugin, whose `userId` and
  `organizationId` columns take `fieldName`.
- `auth-security.ts`: `modelName` and `fields` in the `rateLimit` block.
- `auth-mcp.ts`: a `schema` option on `mcp(providerOptions)` for the
  `oauth*` models and on `jwt()` for `jwks`.
- The membership index migration on the renamed table and columns:
  `CREATE UNIQUE INDEX ... "workspace_member_workspace_id_user_id_uidx" ON "workspace_member" ("workspace_id", "user_id")`.

The generated guards and hooks keep calling better-auth's adapter with its
own model keys (`member`, `organizationId`), which the adapter maps to
your names, so nothing else changes in your code: `adapter.findOne({ model:
"member", ... })` keeps working after a rename, and rows come back keyed
`organizationId`.

Refused before anything is written:

| Message | Cause |
|---|---|
| `auth: modelNames, fieldNames or additionalFields name member, which is only generated with auth.organizations=true.` | a model or field the other answers do not generate (`oauthClient` and the other OAuth models: `auth.mcpOAuth=true`) |
| `auth: additionalFields user.email is one of better-auth's own fields.` | an extra column named like a field better-auth already has |
| `auth: additionalFields user.plan is required but has no :default.` | a required column rows without a request body (sessions, magic-link and OAuth users, members) cannot fill |
| `auth: verification would be named auditEvents, which the audit module's schema already uses; pick another name.` | a name or table the `audit` module's schema file uses |
| `auth: organization would be table invoice, which the database already holds for something else; pick another name.` | a table drizzle-kit has migrated that is not an auth table |
| `auth: model name team is used twice.` / `auth: table app_user is used twice.` | two models share a name, or snake_case to the same table |
| `auth: model name text is taken in the generated schema file.` | a JavaScript reserved word or a name the generated schema imports (`text`, `relations`, `pgTable`, ...) |
| `auth: user field name id is used twice.` | a field renamed to `id` or to another field's name |
| `auth: foreign key ... is 75 characters; Postgres keeps 63, so pick a shorter name.` | a table, column, foreign key, unique constraint or the membership index longer than Postgres's 63-character limit |

### Changing names on an existing project

A name is applied only to a table drizzle-kit has not migrated yet. Once
`bun run db:generate` has recorded a table (drizzle-kit's newest snapshot
in `packages/db/drizzle/meta`), renaming it or one of its columns (a
`tableNamePrefix` too), or removing or retyping one of its extra columns,
is refused by `anbase upgrade` (dry run and `--apply`) and `anbase add
auth --force`, with nothing written or recorded:

```text
error Refusing to upgrade: auth: the schema answers cannot change user (table user -> app_user): drizzle-kit has already migrated it, and would ask whether it was created or renamed, which anbase cannot answer for you. Keep the recorded names and extra columns; names apply only to tables not migrated yet, and new extra columns may be added.
```

drizzle-kit asks "created or renamed from another table?" for every such
change, and anbase runs it unattended; choosing "created" would drop the
table and its rows. So:

- Name the tables at `anbase init`, or before the first `db:generate`.
- Tables that do not exist yet can still get names: turning on
  `auth.organizations`, `auth.apiKeys` or `auth.mcpOAuth` in an existing
  project with names for their models (`organization`, `member`,
  `invitation`, `apikey`, `oauthClient`, ..., `jwks`) works, since only new
  tables take them.
- `anbase upgrade --answer auth.modelNames=... --apply` on a project that
  has not run `db:generate` rewrites the generated files and regenerates
  `packages/db/src/schemas/auth.ts`; then run `bun run db:generate` and
  `bun run db:migrate`.

## Token storage, rate limits and cookies in the auth module

The `auth` module writes `apps/backend/src/lib/auth-security.ts`, which
`auth.ts` spreads into `betterAuth({ ...authSecurity })`, and passes its
`OTP_STORAGE` / `MAGIC_LINK_STORAGE` to better-auth's `emailOTP({ storeOTP })`
and `magicLink({ storeToken })`. Every value is an answer:

| Answer | Type | Default | Effect |
|---|---|---|---|
| `auth.tokenStorage` | `hashed` or `plain` | `hashed` | how emailed OTP codes and magic-link tokens are kept in the `verification` table; better-auth's own default is `plain`, which lets anyone who reads the table sign in as the recipient |
| `auth.otpStorage` | `hashed`, `encrypted` or `plain` | `tokenStorage` | OTP codes only. A 6-digit code has a million values, so a database reader can try them all against an unsalted SHA-256 hash in well under a second: `hashed` protects a code only for as long as it takes to run that loop, which is shorter than its 5-minute life. `encrypted` (XChaCha20-Poly1305 with a key from `BETTER_AUTH_SECRET`) needs the secret as well as the database; choose it when a database reader is in your threat model. Magic-link tokens are 32 random characters, so `hashed` is enough for them |
| `auth.rateLimit` | `always`, `production` or `off` | `always` | when better-auth's limiter runs; its own default is production only (`NODE_ENV=production`). `always` includes `NODE_ENV=test`, so a test suite that signs in more than 3 times in 10 seconds from one address gets `429`: use `production` for tests, or raise the limits with `rateLimitRules` |
| `auth.rateLimitStorage` | `database` or `memory` | `database` | `database` keeps counters in a `rateLimit` table shared by every instance and Worker; `memory` is per process, so it limits nothing across Workers |
| `auth.rateLimitWindowSeconds` | integer 1-86400 | `10` | window for paths without a rule of their own |
| `auth.rateLimitMax` | integer 1-1000000 | `100` | requests per window per client IP and path |
| `auth.rateLimitRules` | empty, or comma list of `/path=<window seconds>:<max>` or `/path=off` | empty | better-auth's `rateLimit.customRules`. Paths are relative to the auth mount (`/sign-in/email`, not `/api/auth/sign-in/email`, which is refused), with no empty, `.` or `..` segment and no trailing `/`; `*` matches any text in a segment (`/email-otp/*`). The first rule in the order written that matches wins, and it replaces better-auth's own rule for the path, so `off` also drops its built-in 3-per-10-seconds sign-in limit (`api/rate-limiter`). `customRules` is always written, so it is also the place to edit by hand |
| `auth.rateLimitScaleEnv` | empty, or an env var name (`A-Z`, digits, `_`; not a name already in use - auth's own (`AUTH_COOKIE_DOMAIN`, `BETTER_AUTH_SECRET`, ...), a project-wide one (`PORT`, `NODE_ENV`, `DATABASE_URL`, `LOG_LEVEL`, `TRUSTED_ORIGINS`), or another applied module's own env-naming answer, such as `db.appRolePasswordEnv` or `audit.cursorKeyEnv`) | empty | names a variable `auth-security.ts` reads at startup: a whole number that multiplies `rateLimitMax` and every `rateLimitRules` max in that environment, windows unchanged (see "Raising every limit in one environment"). Empty: no variable is read and the file is exactly as without the answer |
| `auth.rateLimitScaleMax` | integer 1-100000 | `1000` | the largest value that variable may hold; a larger one stops the backend at startup. Ignored while `rateLimitScaleEnv` is empty |
| `auth.ipAddressHeaders` | comma list of lowercase header names | `x-forwarded-for` (better-auth's own) | `advanced.ipAddress.ipAddressHeaders`: where the client address the limiter keys on comes from, in order |
| `auth.trustedProxies` | empty, or comma list of IPv4 or IPv6 addresses or CIDR ranges (prefix 1-32 or 1-128; `/0` is refused, since it would trust every hop and let a client name its own address) | empty (better-auth's own) | `advanced.ipAddress.trustedProxies`: a multi-hop `x-forwarded-for` is read right to left past these to the client. With none, better-auth trusts only a single-value header, and every request that arrives through more than one proxy lands in one shared `no-trusted-ip` bucket (`@better-auth/core` `utils/ip.mjs`), so one abuser limits them all. An invalid entry fails `anbase add` or `upgrade` (better-auth itself would only warn and drop it) |
| `auth.secureCookies` | `always`, `production` or `auto` | `production` | `Secure` on the auth cookies: always, in production (elsewhere better-auth decides), or `auto` (better-auth decides from `BETTER_AUTH_URL`'s scheme) |
| `auth.cookieSameSite` | `lax`, `strict` or `none` | `lax` | `SameSite` of the auth cookies; `none` needs `secureCookies=always`; `strict` is refused with `google` in `auth.methods` (see Gotchas) |

better-auth's own stricter rules stay on top of `rateLimitWindowSeconds`/
`rateLimitMax`: sign-in and sign-up 3 per 10 seconds, reset and verification
emails 3 per minute. A client over the limit gets `429` with `X-Retry-After`.
`AUTH_COOKIE_DOMAIN` (in `.env.example`, empty) sets the cookies' `Domain`
per deployment, so `example.com` shares the session with every subdomain;
empty keeps the cookies on the backend's host. Every subdomain then receives
the session cookie, including any that runs someone else's code (a docs
host, a status page, user content), so set it only when every subdomain is
yours and trusted.

The client address comes from `auth.ipAddressHeaders`. A client that reaches
the backend directly (not only through your proxy) can send any
`x-forwarded-for` and so pick its own bucket: behind Cloudflare use
`cf-connecting-ip`, which Cloudflare sets and a client cannot, and keep the
backend unreachable except through the proxy.

With `password` left out of `auth.methods`, `auth.ts` also lists
better-auth's password routes in `disabledPaths` (`/sign-in/email`,
`/sign-up/email`, `/request-password-reset`, `/reset-password`,
`/verify-password`, `/change-password`, and with `emailCode` the email-OTP
reset routes), so they answer `404` instead of `400`. With published links
(`client.sameOriginApiProxy`), the auth port sends a magic link's
`errorCallbackURL` as `SENT_LINKS.errorPage.published`, so a spent or
expired link lands on the web app's error page (`?error=INVALID_TOKEN`)
instead of the callback URL.

```sh
anbase init app --preset full --answer auth.otpStorage=encrypted --answer auth.rateLimitMax=50
anbase upgrade auth --answer auth.rateLimitRules=/sign-in/email=60:5,/ok=off \
  --answer auth.ipAddressHeaders=cf-connecting-ip --apply
```

### Raising every limit in one environment

Use `auth.rateLimitScaleEnv` when one environment needs higher limits than
the others, typically staging under a load test that comes from a handful of
addresses and would otherwise get `429` long before it measures anything.
`customRules` is applied after every plugin's rate limit rules (better-auth
1.7.7 `api/rate-limiter` `resolveRateLimitConfig`), so neither a plugin nor
the `auth.extensionFile` hook can raise a limit these answers set; the scale
is the one way to do it without editing the generated file. It can only
raise limits: production with the variable unset runs on the answers'
numbers exactly.

```sh
anbase init app --preset full --answer auth.rateLimitScaleEnv=AUTH_RATE_LIMIT_SCALE \
  --answer auth.rateLimitRules=/sign-in/magic-link=600:5,/email-otp/*=off
```

`auth-security.ts` then exports the limits as data and reads the variable:

```ts
export const RATE_LIMIT: RateLimitWindow = { window: 10, max: 100 };
export const RATE_LIMIT_RULES: RateLimitRules = {
  "/sign-in/magic-link": { window: 600, max: 5 },
  "/email-otp/*": false,
};
export const RATE_LIMIT_SCALE_MAX = 1000;

export function scaledRateLimit(scale: number) { /* every max * scale, every window kept */ }

const env = loadEnv(
  z.object({
    AUTH_COOKIE_DOMAIN: blankAsUnset(z.string().regex(COOKIE_DOMAIN)),
    AUTH_RATE_LIMIT_SCALE: blankAsUnset(z.coerce.number().int().min(1).max(RATE_LIMIT_SCALE_MAX)),
  }),
);

export const authSecurity = {
  rateLimit: {
    enabled: true,
    storage: "database",
    ...scaledRateLimit(env.AUTH_RATE_LIMIT_SCALE ?? 1),
  },
  // ...
};
```

| `AUTH_RATE_LIMIT_SCALE` | Limits (`rateLimitMax=100`, `/sign-in/magic-link=600:5`) |
|---|---|
| unset, empty or `1` | 100 per 10 s; 5 per 600 s on `/sign-in/magic-link` |
| `3` | 300 per 10 s; 15 per 600 s |
| `0`, `-1`, `1.5`, `1001`, `ten` | the backend stops at startup: `ConfigError: Invalid environment configuration - AUTH_RATE_LIMIT_SCALE: Too small: expected number to be >=1` (or `expected int`, `<=1000`, `received NaN`) |

`.env.example` lists the variable, empty. Set it only where you want the
higher limits: a staging Worker's `vars`, a deploy job's environment
(`github-actions.deployWorkerVars`), or `.env` for a local load test.

- better-auth's own rules (sign-in and sign-up 3 per 10 seconds, reset and
  verification emails 3 per minute) are not scaled. To raise one of those
  under load too, give its path a `rateLimitRules` entry (which replaces the
  built-in rule for that path), and the scale then applies to it.
- The scale cannot lower a limit, and it applies to every path at once; a
  per-path change in one environment is out of its reach.
- Under turbo's strict env mode, a `turbo run` task sees the variable only
  when declared: `--answer turborepo.passThroughEnv=test:AUTH_RATE_LIMIT_SCALE`
  if a test task needs it.

Adopting it in an existing project:

- Managed project: `anbase upgrade auth --answer
  auth.rateLimitScaleEnv=AUTH_RATE_LIMIT_SCALE --apply` merges the new
  shape into `auth-security.ts` (a three-way merge when you edited it) and
  adds the variable to `.env.example`. Clearing the answer
  (`--answer auth.rateLimitScaleEnv=`) puts the file back and removes the
  variable from `.env.example` while you have not edited its line.
- Create-once project: `anbase upgrade` lists `auth 0.18.0` under "Changes
  to make by hand"; make the edit above in `auth-security.ts` yourself.
- `anbase add auth --force --answer auth.rateLimitScaleEnv=...` updates
  `.env.example` but leaves an existing `auth-security.ts` alone (it warns
  `has local changes; leaving it untouched`), like every answer in this
  section: use `anbase upgrade` in a managed project.

Adopting it in an existing project (`anbase upgrade auth`, then `--apply`):

- `auth-security.ts` is new, and `auth.ts` gains the import, the spread and
  the storage lines (a three-way merge when you edited it). Tokens become
  hashed at once: a code or link sent before the deploy stops working, so
  deploy outside a sign-in burst or pass `--answer auth.tokenStorage=plain`.
- A project whose manifest records `auth` below 0.11.0 keeps what it had:
  the upgrade records `rateLimit=production`, `rateLimitStorage=memory` and
  `secureCookies=auto` (better-auth's own defaults). Opt in with
  `--answer auth.rateLimit=always --answer auth.rateLimitStorage=database`.
- `rateLimitStorage=database` adds better-auth's `rateLimit` table: the
  upgrade regenerates `packages/db/src/schemas/auth.ts`; then run
  `bun run db:generate` and `bun run db:migrate` before deploying. Until the
  table exists every limited auth request fails with a database error.
- Without `password` in `auth.methods`, the password routes now answer `404`
  instead of `400` (they are in `disabledPaths`); a client or monitor that
  checked for `400` there needs updating.
- With published links, the magic-link request now sends `errorCallbackURL`,
  so a spent or expired link lands on the web app's error page instead of
  the callback URL with `?error=`.

Server-side calls: better-auth applies its rate limit, `disabledPaths` and
origin check in its HTTP router only (`api/index.mjs` `onRequest`), so a
project route that calls `auth.api.createInvitation(...)` or any other
`auth.api.*` method is not limited by these answers. Limit that route
yourself with `@anbase/rate-limit` behind `@anbase/elysia`'s
`rateLimitGuard` (see the `anbase-rate-limit` and `anbase-elysia` skills); on
Workers use its Durable Object adapter, since the memory one is per isolate.
For a per-user or per-organization budget, call the limiter's `admit` in the
handler after reading the session:

```ts
import { rateLimitGuard } from "@anbase/elysia";
import { RateLimitedError } from "@anbase/errors";
import { memoryRateLimiter } from "@anbase/rate-limit";
import { Elysia } from "elysia";
import { auth } from "../lib/auth";

const perCaller = rateLimitGuard(memoryRateLimiter({ limit: 20, windowMs: 60_000 }));
const perOrganization = memoryRateLimiter({ limit: 50, windowMs: 60 * 60_000 });

export const inviteRoutes = new Elysia()
  .use(perCaller)
  .post(
    "/organizations/:id/invites",
    async ({ request, params, body }) => {
      const admitted = await perOrganization.admit(`invite:${params.id}`);
      if (!admitted.allowed) throw new RateLimitedError(admitted.retryAfterMs);
      return auth.api.createInvitation({
        headers: request.headers,
        body: { email: body.email, role: body.role, organizationId: params.id },
      });
    },
    { rateLimit: { key: "invite", subject: { by: "caller" } } },
  );
```

Gotchas:

| Symptom | Cause | Fix |
|---|---|---|
| Every sign-in answers `500` after an upgrade | `rateLimitStorage=database` without the migration | `bun run db:generate && bun run db:migrate` |
| All clients share one limit, and better-auth logs `Rate limiting could not determine a client IP` | the runtime forwards no client IP header better-auth trusts, or `x-forwarded-for` has several hops and no proxy is trusted | `--answer auth.ipAddressHeaders=cf-connecting-ip` (behind Cloudflare), the header your proxy sets, or `--answer auth.trustedProxies=<your proxies>` |
| `auth: cookieSameSite=none needs secureCookies=always` | browsers drop a `SameSite=None` cookie without `Secure` | add `--answer auth.secureCookies=always` |
| `auth: cookieSameSite=strict cannot be used with google sign-in` | better-auth keeps the OAuth state in a cookie made with these attributes (`state.mjs` `generateGenericState`), and reads it back on the provider's redirect (`parseGenericState`), a cross-site request the browser sends no `Strict` cookie with, so every Google sign-in would fail with `state_mismatch` | keep `lax`, or drop `google` from `auth.methods` |
| Tests fail with `429` after an upgrade | `rateLimit=always` applies under `NODE_ENV=test` | `--answer auth.rateLimit=production`, or raise the limits with `auth.rateLimitRules` |
| `OTP is hashed, cannot return the plain text OTP` from `/email-otp/get-verification-otp` | that server-only endpoint reads the stored code | use `otpStorage=encrypted`, or do not read codes back |

## Sign-in emails: a code and a link in one message, and links a scanner cannot spend

Two answers decide how the `auth` module emails passwordless sign-in:

- `auth.emailDelivery=combined` sends **one message carrying a 6-digit code
  and a sign-in button** from one request, instead of one message per method.
  Use it when both `emailCode` and `emailLink` are on and users should type
  the code or click, whichever is easier on the device they read mail on.
- `auth.emailLinkMode=confirm` (the default for new projects) makes the
  emailed link open a page with a **Continue** button; only that button's
  POST signs in. Mail security scanners (Microsoft Defender Safe Links scans
  URLs before delivery and detonates unknown ones; Proofpoint does the same)
  open links before the recipient does, and a magic link is spent on its
  first use, so without it the recipient's click fails with `INVALID_TOKEN`.

```sh
anbase init app --preset full --answer client.sameOriginApiProxy=true \
  --answer auth.methods=password,emailCode,emailLink \
  --answer auth.emailDelivery=combined
```

The message (plain-text part shown; the html part has the same blocks):

```text
Sign in to app

Enter this code to sign in:
396527

Or sign in with the button below.

Sign in: https://app.example/auth/sign-in-link?token=...&callbackURL=%2F

This expires in 5 minutes and works once.

If you did not ask to sign in to app, you can ignore this email.
```

| Answer | Type | Default | Effect |
|---|---|---|---|
| `auth.emailDelivery` | `separate` or `combined` | `separate` | `combined` needs `emailCode` and `emailLink` in `auth.methods` (refused otherwise). One `POST /sign-in/magic-link` issues both secrets: its callback asks the email-OTP plugin for a code through a server-only endpoint (`auth.api.createVerificationOTP`), so each stays verifiable at its own endpoint (`/sign-in/email-otp`, `/magic-link/verify`) and one rate limit bucket covers the request. `/email-otp/send-verification-otp` goes into `disabledPaths` (`404`), so every sign-in email carries both |
| `auth.emailLinkMode` | `confirm` or `direct` | `confirm` (`direct` for a project recorded before auth 0.12.0) | `confirm`: the link's published path renders a page; a same-origin form POST to `<publishedPrefix>/sign-in-link/confirm` spends it. `direct`: the link signs in on the first GET, as before. Takes effect with `client.sameOriginApiProxy`; without it the link goes straight to the api, which has no page to render |
| `auth.emailExpiresInSeconds` | integer 60-3600 | `300` (better-auth's own) | how long the code and the link stay valid; the message states it. Written into both plugins only when combined or moved from 300 |
| `auth.codeLength` | integer 6-12 | `6` (better-auth's own `otpLength`) | digits in an emailed sign-in code. One answer writes both sides: `otpLength: <n>` in the server's `emailOTP` (in `auth.ts`, or `auth-sign-in-email.ts` with `combined`) and `emailCode: { length: <n> }` in the client's `auth-config.ts`, so the code input has one box per digit. At `6` neither line is written. Below 6 is refused: NIST SP 800-63B 5.1.3.2 asks at least 20 bits for an out-of-band secret. Both files are the project's after they are written: change the length with `anbase upgrade auth --answer auth.codeLength=<n> --apply` (managed) or edit both lines together (create-once). A re-apply that changes it leaves both files as they are and warns for each with the exact line to set: `auth: apps/client/src/lib/auth-config.ts was left as it is, so codeLength 8 is not in it; set emailCode: { length: 8 } in its resolveAuthConfig({ ... }) by hand, so the server and the client agree on the code length.` |
| `auth.emailCodeInSubject` | boolean | `false` | with `combined`, the subject becomes `<code> is your <app> sign-in code`, so it shows in notifications; off, the code stays out of inbox previews |
| `auth.emailDarkMode` | boolean | `true` (since 0.19.0) | both the sign-in message (with `combined`) and the invitation email carry `@anbase/email`'s own `prefers-color-scheme` dark palette next to the light one by default; `false` writes `colorSchemes: ["light"]` into both templates, for a mail client that applies dark mode inconsistently or a brand guide that requires light only. At `true` neither template carries a `colorSchemes` option, matching every file auth wrote before 0.19.0. Change it with `anbase upgrade auth --answer auth.emailDarkMode=false --apply`, which rewrites `auth-sign-in-email.ts`/`auth-invitation-email.ts` only while neither is customised; an edited file is left alone with an EDIT_KEPT warning |
| `auth.emailTextLink` | empty, or wording that keeps `{href}`; `{label}` is the button's text, `\n` a line break; no double quote or other backslash | empty: `@anbase/email`'s own `{label}: {href}` (since 0.25.0) | the plain-text part's line for the sign-in button (with `combined`) and the invitation button, written in the `auth.emailLocale` language: `{label}:\n{href}` puts the URL on a line of its own, which keeps a left-to-right URL apart from right-to-left Arabic text in clients that show plain text. Written as `text: { link: "..." }` into both templates; empty writes no `text` option, matching every file auth wrote before |
| `auth.emailTextCode` | empty, or wording that keeps `{code}`; `{label}` and `\n` as above | empty: `{label}\n{code}` | the plain-text lines for the code in the sign-in message (with `combined`); the invitation email has no code, so it ignores this one |
| `auth.emailLocale` | `en` or `ar` | `en` | the language of the invitation email and, with `combined`, of the sign-in message: `ar` writes `messages: SIGN_IN_EMAIL_MESSAGES_AR` and `locale: { lang: "ar", dir: "rtl" }` into the template; `en` writes neither. Not derived from the `i18n` module, which records no default-locale answer (its `DEFAULT_LOCALE` is in a generated file) |

What lands on disk with `combined`:

- `apps/backend/src/lib/auth-sign-in-email.ts` (the project's file after it
  is written): `signInEmailPlugins(linkFor)`, which `auth.ts` spreads into
  `plugins`, and the message template from `@anbase/email`'s
  `signInEmailTemplate` (see the `anbase-email` skill). Change the copy,
  language (`SIGN_IN_EMAIL_MESSAGES_AR` with `locale: { lang: "ar", dir:
  "rtl" }`), theme or `codeInSubject` there.
- `auth-email.ts` gains `deliverAuthEmail(kind, to, message)`, which sends
  the rendered `{ subject, html, text }` through `email.send`. Until `anbase
  add email` it logs `{ kind, transport: "none" }` only (`kind` is one of
  `AUTH_EMAIL_KINDS`: `sign-in`, `invitation`): never the subject, which
  can hold the code. `@anbase/email` is added to
  `apps/backend`.
- The client `AuthPort`'s `emailCode.send({ identifier, callbackUrl })`
  calls the magic-link endpoint, so the existing code screens send the
  combined message; `emailLink.send` is unchanged.
- Other codes (email verification, an email-OTP password reset) still come
  on their own through `sendAuthEmail`.

What lands on disk with `confirm` (and the proxy on):

- `SENT_LINKS` gains `magicLinkConfirm` (`<prefix>/sign-in-link/confirm`,
  internal `/api/auth/magic-link/verify`, `forward:
  SENT_LINK_FORWARD.formAsQuery`); the emailed link stays
  `<prefix>/sign-in-link`, so links already sent keep working.
- `apps/client/src/app<prefix>/sign-in-link/page.tsx` renders
  `components/auth/sign-in-link-confirm.tsx`: a `<form method="post">`
  carrying `token`, `callbackURL`, `newUserCallbackURL` and
  `errorCallbackURL` as hidden fields. A GET or HEAD of the link spends
  nothing. The page sets `referrer: "same-origin"`: no `Referer`, so no
  token, reaches any other origin, and the form's POST still carries a real
  `Origin` (a `no-referrer` page would post `Origin: null`, per the Fetch
  standard's "append a request `Origin` header", and be refused). The form
  is rendered on the server and works without JavaScript.
- The forwarder accepts the POST only with `Sec-Fetch-Site: same-origin`,
  or, without that header, an `Origin` equal to the web origin (another site
  posting its own token would sign the visitor in as someone else); anything
  else is `403`. The fields go on to the verify endpoint as a GET, and the
  status, `Location` and `Set-Cookie` come back as for any sent link.

Adopting it in an existing project:

```sh
anbase upgrade auth --answer auth.emailDelivery=combined --answer auth.emailLinkMode=confirm
anbase upgrade auth --answer auth.emailDelivery=combined --answer auth.emailLinkMode=confirm --apply
```

`auth.ts`, `auth-port.ts`, the sent-links table and `auth-email.ts` are
merged or rewritten, the new files are written, `@anbase/email` is
installed. No migration, env var or secret. A project recorded before auth
0.12.0 keeps `direct` until it passes `emailLinkMode=confirm`.

Switching back (`--answer auth.emailDelivery=separate`, or
`auth.emailLinkMode=direct`) through `anbase upgrade auth ... --apply`
deletes `auth-sign-in-email.ts`, or every confirm page it finds under
`apps/client/src/app` (at the current `publishedPrefix` or an earlier one,
so `direct` and a new prefix work in one upgrade), while they are as anbase
wrote them; the dry run lists it under "After --apply". A file counts as
unedited when it equals its stored base (`.anbase/base`); with no base, when
it equals a render of the recorded answers. So a hand-set
`SIGN_IN_EMAIL_EXPIRES_IN` keeps the file. `sign-in-link-confirm.tsx` goes
only once a confirm page was deleted and no file under `apps/client/src`
imports it. An edited file is kept with a warning naming it; delete it by
hand if nothing needs it. `anbase add auth --force` keeps
`auth-sign-in-email.ts` while `auth.ts` still spreads it, and says to run
the upgrade.

Framing: another site could frame the confirm page and have the visitor
press Continue on the site's own link; a POST from the frame is same-origin,
so the origin check passes. With `auth.cookieSameSite` `lax` (the default)
or `strict` the browser ignores the session cookie that response sets,
because the request came from a cross-site context and is not a top-level
navigation (RFC 6265bis-22 section 5.7, step 18.2.4), so nobody is signed
in. With `cookieSameSite=none` it is set, and only frame headers stop it.
`@anbase/next`'s `withPreset`, which the generated
`apps/client/next.config.ts` calls, sends `Content-Security-Policy:
frame-ancestors 'none'` and `X-Frame-Options: DENY` on every path (see the
`anbase-next` skill, "Frame headers"), so the published pages are covered
with no edit. `anbase add`/`upgrade` warns when the headers may not cover
them:

| Warning ends with | Cause | Fix |
|---|---|---|
| `does not call @anbase/next's withPreset with framing on, ...` | `next.config.ts` has no `withPreset(` outside a comment, or passes `framing: false` | call `withPreset(nextConfig)`, or send the headers yourself |
| `apps/client has @anbase/next <v>, whose withPreset sends no frame headers; run bun add @anbase/next@^0.6.0 in apps/client, ...` | the installed `@anbase/next` predates frame headers (when none is installed yet, the lowest version `apps/client/package.json` declares is read) | the `bun add` it names |
| `sets its own Content-Security-Policy, which replaces withPreset's on the paths it covers; add frame-ancestors 'none' to it for <prefix>/:path*` | `next.config.ts` sets a `Content-Security-Policy` with no `frame-ancestors` | add `frame-ancestors 'none'` to that policy |
| `passes its own framing settings to withPreset; check they still deny framing for <prefix>/:path*` | `next.config.ts` passes a `framing` object, which may narrow the default | make sure a rule or `sources` covers the prefix |

A project that keeps framing on for other paths but must deny it here adds a
rule:

```ts
// apps/client/next.config.ts
export default withPreset(nextConfig, {
  framing: {
    ancestors: ["https://host.example"],
    rules: [{ source: "/auth/:path*", ancestors: ["'none'"] }],
  },
});
```

Replace `/auth` with your `auth.publishedPrefix`. A `<meta>` cannot set
`frame-ancestors` (CSP Level 3, section 3.3).

Gotchas:

| Symptom | Cause | Fix |
|---|---|---|
| `auth: emailDelivery=combined sends the code and the link in one message, so methods must include emailCode and emailLink.` | one of the two methods is off | add both to `auth.methods` |
| A client or monitor calling `/email-otp/send-verification-otp` gets `404` | combined closes it, for every code type: an email-verification or password-reset code can no longer be asked for from the browser there | call `authPort.emailCode.send` (the magic-link endpoint) for sign-in; ask for other codes server-side (`auth.api.sendVerificationOTP`) or use `separate` |
| The Continue button answers `403` | the form was posted from another origin; the page was edited to `referrer: "no-referrer"` (its POST then says `Origin: null`); or a proxy strips both `Sec-Fetch-Site` and `Origin` | serve the page and the confirm path on one origin, keep `referrer: "same-origin"` (or `strict-origin-when-cross-origin`), keep those headers |
| `auth: with cookieSameSite=none another site can frame <prefix>/sign-in-link and sign the visitor in; apps/client/next.config.ts does not call @anbase/next's withPreset with framing on, ...` | a SameSite=None session cookie is also set by a framed POST, and nothing sends frame headers | call `withPreset(nextConfig)` again (drop `framing: false`), or keep `lax` |
| A burned link still happens with `direct` | a scanner opened it first | `--answer auth.emailLinkMode=confirm`; with `combined`, the code in the same message still works unless `auth.emailRevokeSibling=all` |
| Deleting `sign-in-link/page.tsx` makes the link sign in on GET again | the catch-all route serves the published path when no page shadows it | keep the page, or move `magicLinkVerify` together with it |

### A per-address send limit, codes and links that revoke each other, background sends

better-auth limits requests by client IP and path, so anyone can fill one
person's inbox with sign-in codes from many IPs, and replace the code that
person was just sent with a new one on every request; it also spends only the code
or link it is given: the code that came with a link stays valid after the
link signed in, until it expires. Three answers close those gaps, and one
moves sends after the response:

| Answer | Type | Default | Effect |
|---|---|---|---|
| `auth.signInEmailLimit` | integer 0-1000 | `5` (`0` for a project recorded before auth 0.26.0) | how many requests for a code or link one address may make per window, whoever asks, on the routes that create one: `/sign-in/magic-link`, `/email-otp/send-verification-otp`, `/email-otp/request-password-reset`, `/forget-password/email-otp` (the body's `email`) and `/email-otp/request-email-change` (its `newEmail`). A generated plugin in `apps/backend/src/lib/auth-email-limit.ts`, which `auth.ts` spreads into `plugins` as `...authEmailLimitPlugins`, checks it in a better-auth `hooks.before`, before the route creates the code or link: over the limit the request answers `429` with body `{ code: "EMAIL_SEND_LIMIT", message }` and a `Retry-After` header (seconds), nothing is created or sent, and the code or link the address already holds stays valid. Every request counts, including one for an address with no account (which sends nothing), so the answer never tells whether an address exists. Counted per lowercased, trimmed address, under an HMAC-SHA-256 keyed with the auth secret (`BETTER_AUTH_SECRET`, or the current one, the first entry, when `BETTER_AUTH_SECRETS` rotates them), so the counter store holds no address and a counter cannot be matched to an address without the secret; rotating the secret starts every count again. Invitations are never counted. Only with `emailCode` or `emailLink`; `0` writes no plugin |
| `auth.signInEmailWindowSeconds` | integer 60-86400 | `3600` | the window the limit counts in |
| `auth.emailRevokeSibling` | `all`, `code` or `off` | `all` when the emailed link opens a Continue page (`emailLinkMode=confirm` with `client.sameOriginApiProxy`), else `code`; `off` for a project recorded before auth 0.26.0 | with `emailCode` and `emailLink` both on, which sign-in deletes the other sign-in codes and links that address holds: `all` (a code or a link sign-in), `code` (only a code sign-in; a link sign-in leaves the code, since a mail scanner may have opened a link a GET spends), `off`. Writes `apps/backend/src/lib/auth-sign-in-secrets.ts`, which `auth.ts` spreads into `plugins` as `...signInSecretsPlugins`. Works with `emailDelivery` `separate` and `combined`, and covers links from earlier requests too. Left unset, the default follows `client.sameOriginApiProxy` and is resolved again whenever the `client` module is re-applied: `anbase add client --force --answer client.sameOriginApiProxy=false` rewrites the file to `code`, so a scanner's GET on a direct link never revokes the code |
| `auth.backgroundTasks` | boolean | `false` | sets better-auth's `advanced.backgroundTasks.handler` in `auth-security.ts` to `runInBackground`, which calls `currentWorkerContext()?.waitUntil(task)` from `@anbase/elysia`: inside a backend Worker request the task (sending a verification or reset code, an invitation, cleanup) runs after the response and the Worker stays alive until it settles; on Bun there is no Worker context and the running process finishes it. One handler serves both deploy targets |

```sh
anbase init app --preset full --answer client.sameOriginApiProxy=true \
  --answer auth.methods=password,emailCode,emailLink \
  --answer auth.emailDelivery=combined \
  --answer auth.signInEmailLimit=3 --answer auth.signInEmailWindowSeconds=900
```

What the generated `auth-email-limit.ts` holds (abridged):

```ts
import { memoryRateLimiter } from "@anbase/rate-limit";
import type { BetterAuthPlugin } from "better-auth";
import { APIError, createAuthMiddleware } from "better-auth/api";

export const AUTH_EMAIL_LIMIT = {
  limit: 3,
  windowMs: 900 * 1000,
} as const;

const limiter = memoryRateLimiter(AUTH_EMAIL_LIMIT);

const ADDRESS_FIELDS: ReadonlyMap<string, string> = new Map([
  ["/sign-in/magic-link", "email"],
  ["/email-otp/send-verification-otp", "email"],
  ["/email-otp/request-password-reset", "email"],
  ["/forget-password/email-otp", "email"],
  ["/email-otp/request-email-change", "newEmail"],
]);

const authEmailLimit = {
  id: "auth-email-limit",
  hooks: {
    before: [
      {
        matcher: (context) => ADDRESS_FIELDS.has(context.path ?? ""),
        // reads the address from the body, admits its HMAC under
        // ctx.context.secret, or throws APIError 429 EMAIL_SEND_LIMIT with Retry-After
        handler: createAuthMiddleware(async (ctx) => { /* ... */ }),
      },
    ],
  },
} satisfies BetterAuthPlugin;

export const authEmailLimitPlugins = [authEmailLimit] as const;
```

Why a before hook, not a check in the send callback: each of these routes
stores the new code or link before it calls `sendVerificationOTP` or
`sendMagicLink`, and the email-otp routes replace the address's earlier code
(better-auth 1.7.7 `plugins/email-otp/routes.mjs`, `resolveOTP`). A limit in
the send callback would refuse the email after the old code was already
replaced, so anyone could lock a person out by asking for codes past the
limit; and better-auth runs `sendVerificationOTP` through
`runInBackgroundOrAwait`, which logs a callback's error and answers `200`. A
`hooks.before` refusal reaches the client directly, before the route runs.

Where the counts live: in the backend process's memory, unless the
`rate-limit` module is applied (`auth` observes it, either apply order), in
which case the file builds the limiter with that module's
`rateLimiter({ ...AUTH_EMAIL_LIMIT, keyPrefix: "auth-email:" })` from
`./rate-limit`, so `rate-limit.storage=database` shares the counts across
every instance and Worker. Removing `rate-limit` puts the memory limiter back.
`@anbase/rate-limit` is added to `apps/backend`. Both generated files are
anbase's and rewritten on every apply; change the numbers through the
answers. The limit runs on calls through `auth.api.*` from your own server
code too, since better-auth runs plugin hooks there.

How the revoking plugin works (better-auth 1.7.7): a
`databaseHooks.verification.create.after` hook sees each magic-link row
`/sign-in/magic-link` stores and remembers its identifier in a
`sign-in-links-<address>` verification row; an after hook on
`/sign-in/email-otp` (and, with `all`, `/magic-link/verify`) runs once a
session was created and deletes the address's `sign-in-otp-<address>` code
row, every remembered link row and the list itself. A failure there is
logged through better-auth's logger and never fails the sign-in.

A client reads the refusal by its code:

```ts
const result = await authPort.emailCode?.send({ identifier: email });
if (result?.error?.code === "EMAIL_SEND_LIMIT") showWaitMessage();
```

Adopting it in an existing project (a project recorded before auth 0.26.0
keeps all three off, so `anbase upgrade` alone changes nothing):

```sh
anbase upgrade auth --answer auth.signInEmailLimit=5 --answer auth.emailRevokeSibling=code
anbase upgrade auth --answer auth.signInEmailLimit=5 --answer auth.emailRevokeSibling=code --apply
anbase upgrade auth --answer auth.backgroundTasks=true --apply
```

`auth.ts` is merged (it gains the `authEmailLimitPlugins` and
`signInSecretsPlugins` spreads), `auth-email-limit.ts` and
`auth-sign-in-secrets.ts` are written, and `@anbase/rate-limit` (and with
`backgroundTasks`, `@anbase/elysia`) is installed in `apps/backend`. No
migration, env var or secret: the pairing rows live in better-auth's own
verification table. A create-once project adds the files from the skill
text above by hand (`anbase upgrade` lists the step).

Gotchas:

| Symptom | Cause | Fix |
|---|---|---|
| `warn auth: signInEmailLimit counts per Workers isolate, so the backend Worker does not enforce it` | the backend runs on Workers (`backend-workers`) with the memory limiter | `anbase add rate-limit --answer rate-limit.storage=database` |
| A user's code fails after they clicked the link with `emailRevokeSibling=all` and no Continue page | a mail scanner opened the link first (a GET spends it and signs in), and that sign-in revoked the code | `code` (the derived default without a Continue page), or `emailLinkMode=confirm` with the proxy |
| `warn auth: apps/backend/src/lib/auth.ts does not spread authEmailLimitPlugins, so signInEmailLimit is not enforced` | `auth.ts` was edited, so anbase left it alone, and it has no `...authEmailLimitPlugins` | add `import { authEmailLimitPlugins } from "./auth-email-limit";` and `...authEmailLimitPlugins,` to `plugins` |
| `warn ... still spreads authEmailLimitPlugins, so ... auth-email-limit.ts was kept` | the limit was turned off (`0`, or no code or link method) while an edited `auth.ts` still imports the plugin | remove the import and spread, then re-run; or `anbase upgrade auth --apply` |
| A person asks for a code past the limit and gets `429` | the address had its window's requests, from them or from anyone else who knows the address | the last code or link that address was sent still works until it expires; show the `EMAIL_SEND_LIMIT` copy and the `Retry-After` wait. If it keeps happening, see the next row |
| A person cannot sign in by email for hours or days, always getting `429` | the limit is counted per address only, with no key for who asks, so anyone who knows the address can keep it locked out of email sign-in for as long as they keep sending requests: they spend its `signInEmailLimit` requests at the start of each window; the last of them sends the address a code that works for `emailExpiresInSeconds` (300 by default), and after that the address can get no new one until the window (3600 by default) ends | a known limitation of this answer: a per-source key is not built yet. A project with no other sign-in method (no `password`, `google` or `passkey`) should keep `auth.signInEmailLimit=0` (off), or raise the limit or shorten the window (`--answer auth.signInEmailLimit=50 --answer auth.signInEmailWindowSeconds=600`), until one is; a project with another method leaves its users that way in |
| Codes or links still valid after a sign-in, with `verification.storeIdentifier` set in your own options | the plugin deletes rows by the identifier better-auth stored, which that option hashes again | leave `verification.storeIdentifier` unset |

## Letting MCP clients sign in with OAuth (auth.mcpOAuth)

`auth.mcpOAuth=true` makes the app the OAuth 2.1 authorization server that
Claude, Claude Desktop, claude.ai, Claude Code and other OAuth MCP clients
sign in through. It generates the whole flow on published paths (no `/api`
in any URL a person or client sees), and a token guard for the MCP endpoint.

- Use it when OAuth-only MCP clients must connect to the project's MCP
  endpoint as the signed-in user.
- Header-capable clients with a pasted key (Claude Code, MCP Inspector) can
  stay on `auth.apiKeys`; with both answers on, the generated `mcp-auth.ts`
  checks either on one endpoint (see "One MCP endpoint for OAuth tokens and
  API keys").
- It does not generate the MCP endpoint itself: the project serves MCP
  (for example with `@modelcontextprotocol/server`) and calls the generated
  guard first.
- It needs `client.sameOriginApiProxy=true`: every endpoint is published on
  the web origin and forwarded to better-auth. Without it the apply refuses
  before writing anything:
  `auth: mcpOAuth publishes its sign-in, consent and token endpoints on the web origin, which needs the same-origin proxy; ...`

### Turning it on

```sh
anbase add client --force --answer client.sameOriginApiProxy=true   # if not on yet
anbase upgrade auth --answer auth.mcpOAuth=true                      # dry run
anbase upgrade auth --answer auth.mcpOAuth=true --apply
cd packages/db && bun run db:generate && bun run db:migrate          # the OAuth tables
```

`--apply` regenerates the auth schema (the `jwks`, `oauthClient`,
`oauthAccessToken`, `oauthRefreshToken`, `oauthConsent`, `oauthResource` and
related tables), installs `@better-auth/mcp` and `@better-auth/oauth-provider`
(at the `better-auth` version the workspace has, inside the evaluated `1.7.7`; see "better-auth plugins install at better-auth's version") in `apps/backend` and the provider in `apps/client`,
and adds `MCP_RESOURCE_URL` to `.env.example`. A new project gets the same with
`anbase init app --preset full --answer client.sameOriginApiProxy=true --answer auth.mcpOAuth=true`.

### What the client sees

With the defaults (web app on `https://app.example.com`, prefix `/auth`,
MCP endpoint `https://api.example.com/mcp`):

| URL | What it is |
|---|---|
| `https://api.example.com/.well-known/oauth-protected-resource/mcp` | RFC 9728 resource metadata, served by the backend |
| `https://app.example.com/.well-known/oauth-authorization-server/auth` | RFC 8414 authorization server metadata (issuer `https://app.example.com/auth`) |
| `https://app.example.com/auth/oauth2/authorize` | authorization endpoint (PKCE S256 only, `code` only) |
| `https://app.example.com/auth/oauth2/token` | token endpoint (`authorization_code`, `refresh_token`) |
| `https://app.example.com/auth/oauth2/register` | dynamic client registration (RFC 7591), with `mcpClientRegistration=dcr` |
| `https://app.example.com/auth/jwks` | signing keys |
| `https://app.example.com/auth/oauth/continue` | page: sends a signed-out user to the sign-in page and back |
| `https://app.example.com/auth/oauth/consent` | page: shows the app, the scopes and where the answer goes; Allow or Deny |

The metadata's endpoint URLs are rewritten from better-auth's internal ones
through the `SENT_LINKS` table; an internal URL the table does not publish is
left out of the document, never sent.

### Answers

| Answer | Type | Default | Effect |
|---|---|---|---|
| `auth.mcpOAuth` | boolean | `false` | turns the whole feature on; off, the output is byte for byte what it was |
| `auth.mcpResourcePath` | lowercase path | `/mcp` | the MCP endpoint's path; the local `MCP_RESOURCE_URL` default is the backend URL plus this path |
| `auth.mcpScopes` | comma list of scope tokens | `read,write` | scopes clients may ask for; `openid`, `profile`, `email`, `phone`, `address`, `offline_access` are refused |
| `auth.mcpRefreshTokens` | boolean | `true` | issues refresh tokens (`offline_access`, the `refresh_token` grant) |
| `auth.mcpAccessTokenSeconds` | integer 60-86400 | `3600` | access token lifetime |
| `auth.mcpRefreshTokenDays` | integer 1-365 | `30` | refresh token lifetime |
| `auth.mcpRefreshReuseSeconds` | integer 0-300 | `0` | seconds a used refresh token still answers with the same tokens. `0` is strict rotation (RFC 9700 section 4.14.2): a reused token is `invalid_grant`. Raising it lets a client that lost the refresh response retry, but a replay of a stolen token inside the window is no longer detected |
| `auth.mcpClientRegistration` | `dcr` or `none` | `dcr` | `dcr`: public clients (`token_endpoint_auth_method: none`) register themselves, rate limited; `none`: no registration endpoint is published |
| `auth.mcpClientManagement` | `off` or `owner` | `off` | `off`: better-auth's session-backed `/oauth2/create-client`, `update-client`, `client/rotate-secret` and `delete-client` answer 404 (`disabledPaths`) and `clientPrivileges` refuses them too; `owner`: a signed-in user may manage the clients they own, for a project whose users register their own integrations |
| `auth.mcpRegistrationMax` | integer 1-10000 | `5` (better-auth's own `rateLimit.register.max`) | registrations one client address may make before it waits `mcpRegistrationWindowSeconds` after its last one; a server Claude's hosted apps reach may need more (see "Sizing the registration limit") |
| `auth.mcpRegistrationWindowSeconds` | integer 1-86400 | `60` (better-auth's own) | how long an address that reached the limit waits, counted from its last admitted registration |
| `auth.mcpRedirectOrigins` | empty or comma list of origins: https, or http on `localhost`, `127.0.0.1` or `[::1]`; no default port (`:443`, `:80`) and no trailing dot, since an origin is compared as `URL.origin` spells it | empty | origins a client's `redirect_uris` and `post_logout_redirect_uris` may use, on registration and (with `owner`) on create-client and update-client; a loopback entry matches any port. Empty: better-auth's rules (https for web clients, loopback http for native ones) |
| `auth.mcpSignInPath` | lowercase path | `/sign-in` | the web app's sign-in page the continue page sends a signed-out user to |
| `auth.mcpClientMetadataDocuments` | boolean | `false` | lets a client use an https URL as its client id, fetched through a transport that pins the checked address; Bun backends only (see "Client ID metadata documents") |

Environment: `MCP_RESOURCE_URL` (the MCP endpoint's public URL, exactly as
users add it to their client) and `WEB_APP_URL` (the issuer's origin).

### What gets generated

| File | What it does |
|---|---|
| `apps/backend/src/lib/auth-mcp.ts` | `mcpOAuthPlugins`: better-auth's `jwt()` (issuer `<WEB_APP_URL><prefix>`), `mcp()` (the OAuth provider: never also register `oauthProvider()`) wrapped in `deferringResourceSeed` (see the `auth generate` gotcha below), and the published-metadata endpoint; `MCP_SCOPES`, `MCP_ISSUER`, `MCP_RESOURCE` |
| `apps/backend/src/lib/auth-mcp-clients.ts` | `MCP_OAUTH_DISABLED_PATHS` (spread into `auth.ts`'s `disabledPaths`), `MCP_CLIENT_ACTIONS` (fed to `clientPrivileges`), and `mcpClientRules`: registration takes public clients only, and every client write keeps to `mcpRedirectOrigins` |
| `apps/backend/src/lib/mcp-guard.ts` | `mcpGuard`: `@anbase/auth`'s `createProtectedResourceGuard` with a verifier that checks the signature against the key set read in process; one `CLOCK_TOLERANCE_SECONDS` feeds both the signature check and the guard |
| `apps/backend/src/lib/mcp-auth.ts` | only with `auth.apiKeys=true` too: `createMcpAuth({ apiKeys })`, one check that takes an OAuth access token or an API key (see "One MCP endpoint for OAuth tokens and API keys") |
| `apps/backend/src/routes/mcp-resource.ts` | serves `mcpGuard.metadata` at `mcpGuard.metadataPath`, mounted on the routes barrel |
| `apps/client/src/app/.well-known/oauth-authorization-server/<prefix>/route.ts` | forwards the discovery document |
| `apps/client/src/app/<prefix>/oauth/continue/page.tsx`, `components/auth/oauth-continue.tsx` | the login page better-auth sends a signed-out user to |
| `apps/client/src/app/<prefix>/oauth/consent/page.tsx`, `components/auth/oauth-consent.tsx` | the consent page (copy and classes from `@anbase/auth-ui`: `oauthConsent*`/`oauthContinue*` messages, `oauthScopeLabels` per scope, `AUTH_PAGES` `oauthContinue`, `oauthConsent`); it shows the app's self-declared name with its client id, and where the answer goes |
| `apps/client/src/lib/frame-guard.ts` | `isFramedRequest(headers)`: both pages refuse to render when loaded in a frame |
| `packages/shared/sent-links/index.ts` | `oauthAuthorize`, `oauthToken`, `oauthRegister`, `oauthRevoke`, `oauthIntrospect`, `oauthJwks`, `oauthServerMetadata` entries and the two pages |

`auth.ts` spreads `...mcpOAuthPlugins`, the auth client adds
`oauthProviderClient()` (it carries the signed authorization request from the
page's address to better-auth), and a failed authorization lands on
`<prefix>/error` instead of better-auth's own page.

### Protecting the MCP endpoint

In the project's own routes file (the seeded `apps/backend/src/routes/app.ts`):

```ts
import { Elysia } from "elysia";
import { mcpGuard } from "../lib/mcp-guard";

export const appRoutes = new Elysia().post("/mcp", async ({ request, set }) => {
  const result = await mcpGuard.authenticate(request, { scopes: ["read"] });
  if (!result.ok) {
    set.status = result.status;
    set.headers["www-authenticate"] = result.wwwAuthenticate;
    return { jsonrpc: "2.0", error: { code: -32001, message: "Unauthorized" }, id: null };
  }
  return handleMcp(request, result.principal.subject);
});
```

No token answers `401` with `WWW-Authenticate: Bearer resource_metadata="..."`,
which is what makes Claude start sign-in; a token for another resource, from
another issuer or expired answers `401 invalid_token`; a missing scope `403
insufficient_scope`. See "Protecting an MCP server or API with OAuth access
tokens" above for the guard's options.

### What the generated code enforces

Tested end to end on better-auth 1.7.7 (discovery, registration, the full
code flow through the published paths, refresh, the guard):

- PKCE is required and only `S256` is accepted; `plain` or a missing
  challenge is answered on the client's redirect URI with `invalid_request`.
- Only the `code` response type; no implicit or client-credentials grant.
- Tokens are bound to `MCP_RESOURCE`: an authorization request naming
  another resource is refused, and the guard refuses a token issued for
  another audience, by another issuer, or expired.
- A code is redeemed once; a second redemption is `invalid_grant`. A
  refresh token is spent on first use (the default `mcpRefreshReuseSeconds=0`).
- Registration takes public clients only: a request without
  `token_endpoint_auth_method: "none"` is refused `invalid_client_metadata`
  (RFC 7591 would otherwise default it to a client secret). It is rate
  limited per client address.
- With `mcpClientManagement=off`, the session-backed client endpoints answer
  404, and `clientPrivileges` refuses them behind that; better-auth 1.7.7
  otherwise lets any signed-in user create or change OAuth clients.
- With `mcpRedirectOrigins`, a redirect or post-logout redirect URI on any
  other origin is refused with `invalid_redirect_uri`, on registration and
  on create/update. The top level and update-client's `update` are both read
  on every route, so a value in the place a route ignores cannot stand in
  for the one it stores.
- Back-channel logout (`backchannel_logout_uri`,
  `backchannel_logout_session_required`) is refused on every client write
  with `invalid_client_metadata`: it would have the server POST to a URL the
  registrant chose, and MCP clients do not use it.
- With `mcpClientManagement=off`, a registration that carries a session
  cookie gets `401`: better-auth checks `clientPrivileges` for a
  session-backed registration, and `off` grants no `create`. A browser page
  on the same site that registers a client must do it without the session
  (MCP clients register anonymously, which is unaffected).
- DPoP is not advertised (a proof signs the URL it is sent to, RFC 9449
  section 4.3, and the forwarder sends requests on to internal URLs), and the
  guard refuses a DPoP-bound token used as a bearer token (RFC 9449 section
  7.2).
- The continue and consent pages refuse to render in a frame (Fetch Metadata
  `Sec-Fetch-Dest: iframe`/`frame`/`embed`/`object`; RFC 9700 section 4.16),
  and `auth.cookieSameSite=none` is refused with `mcpOAuth`: a Lax or Strict
  session cookie is not sent to a framed cross-site page (RFC 6265bis section
  5.7). The consent POST itself is a `fetch()`, which always carries
  `Sec-Fetch-Dest: empty`, so the check sits on the page load.
- Turning `client.sameOriginApiProxy` off while `mcpOAuth` is on is refused
  before anything is written (`anbase add client --force ...`).
- The consent page shows where the answer goes (the redirect URI's host, or
  a native app's scheme) and warns when it is a loopback address (MCP
  authorization spec, "Localhost redirect URI risks").

### Gotchas

- Serve `/.well-known/oauth-protected-resource/*` and the MCP path from the
  backend on the resource's origin. Behind a same-origin deploy that sends
  only `/api/*` to the backend, route those paths too, or clients cannot
  discover the authorization server ("Couldn't reach the MCP server").
- `MCP_RESOURCE_URL` must equal the URL users add in their client, path
  included; any difference makes every token a wrong-audience refusal.
- The rate limiter keys on the client address; behind the web app's
  forwarder set `auth.ipAddressHeaders`/`auth.trustedProxies` so it sees the
  real one, or every client shares one bucket.
- A wrong PKCE verifier is answered `401 invalid_request` by better-auth
  1.7.7, where RFC 7636 section 4.6 names `invalid_grant`; no token is
  issued either way.
- An authorization request with `prompt=login` from a signed-in user ends
  on the continue page with the `oauthRequestInvalid` message: better-auth
  clears that prompt only on a sign-in request that carries the signed
  query, so resuming it would send the browser straight back. MCP clients do
  not send it.
- Loopback redirect URIs (`http://localhost:<port>`, what Claude Code uses)
  register only as `application_type: "native"`; better-auth refuses them for
  web clients.
- Client ID metadata documents are off by default; turn them on with
  `auth.mcpClientMetadataDocuments` (Bun backends only, see "Client ID
  metadata documents"). Off, the metadata does not advertise them and Claude
  falls back to dynamic registration.
- Browser-based MCP clients (a web inspector, an in-browser agent) call the
  metadata, registration and token endpoints with `fetch()` from their own
  origin, so those answers need CORS (OAuth 2.1 draft 13, section 3.2). Set
  `auth.mcpCorsOrigins` (see "CORS for browser-based MCP clients" below);
  empty, the default, sends no CORS headers, which is all a desktop or
  server-side client needs.
- The OAuth pages refuse framing twice: `@anbase/next`'s `withPreset` sends
  `frame-ancestors 'none'` and `X-Frame-Options: DENY` on every path (the
  `anbase-next` skill, "Frame headers"), and each page checks
  `Sec-Fetch-Dest` itself. The apply warns as for the sign-in-link page
  (the table under "Sign-in emails"), for `<publishedPrefix>/oauth/:path*`.
- Name scopes for people with `oauthScopeLabels` in `auth-config.ts`'s
  `messages` (`{ "projects:read": "Read your projects" }`); an unlabelled
  scope shows its own name.
- Turning it off (`anbase upgrade auth --answer auth.mcpOAuth=false
  --apply`) stops generating these files; the dry run lists what it
  changes, and anything it keeps is yours to delete. `anbase remove auth`
  deletes them but leaves the routes barrel's `mcp-resource` import. The
  OAuth tables stay until a migration drops them.
- The OAuth tables take better-auth's names by default, and
  `auth.tableNamePrefix` does not prefix them; name them with
  `auth.modelNames` (see "Naming the OAuth tables").
- `auth generate` loads `auth.ts`, and `mcp()`'s plugin init writes the
  MCP resource into the `oauthResource` table straight away. Before the
  schema declares that table, better-auth's drizzle adapter throws
  `The model "oauthResource" was not found in the schema object` (with your
  `auth.modelNames` name for it, when renamed), which the seed does not read
  as a missing table, so `auth generate` crashed with it (upstream
  better-auth/better-auth#11294), and so did `anbase init --answer
  auth.mcpOAuth=true` before auth module 0.27.1. The generated
  `deferringResourceSeed` rewords that one error, for the resource model
  only, into the `relation "<model>" does not exist` text the seed already
  treats as a missing table, so the seed waits for the first resource
  lookup; every other error, an undeclared other model included, still
  fails init. Keep the wrapper and its two message constants as generated
  when you edit `auth-mcp.ts`: `MISSING_TABLE_MESSAGE` must keep matching
  `@better-auth/oauth-provider`'s missing-table pattern, or a regeneration
  that adds the OAuth tables fails again. Once the tables exist, the seed
  runs at startup as before.
- The wrapper matches the adapter's error by the resource model's name as
  anbase generated it (`auth.modelNames` included). Adding `usePlural: true`
  to the drizzle adapter in `auth.ts` makes the adapter look the model up as
  `<name>s`, so the error names `oauthResources`, the wrapper stops
  matching, and `auth generate` crashes on the undeclared model again. After
  such an edit, set `UNDECLARED_RESOURCE_MESSAGE` in `auth-mcp.ts` to the
  name in the crash (`The model "<name>" was not found in the schema
  object`), or keep the adapter's naming as generated.

#### Running the auth CLI by hand

anbase runs better-auth's `auth` CLI with `bunx` at the `better-auth`
version installed in `apps/backend` (or at the root, when hoisted): the CLI
and better-auth release together, and another version can write another
schema shape. Read that version, then run the same command:

```sh
bun why better-auth   # first line: better-auth@<version>
bunx auth@<version> generate --config apps/backend/src/lib/auth.ts --output packages/db/src/schemas/auth.ts --yes
```

| Installed better-auth | anbase runs | Notes |
|---|---|---|
| inside the module's better-auth range | `auth@<installed version>` | |
| none (a fresh render) | `auth@<range>` | the range the module installs better-auth at |
| outside that range | `auth@<range>`, with warning `AUTH_CLI_OUT_OF_RANGE` | the npm name `auth` below 1.5 is a different project's CLI, so an old version is never run; move better-auth into the range with the `bun add` the warning gives |

If `bunx auth@<version>` fails (the registry or a mirror does not serve
that version yet, or the CLI hit an error), anbase runs it once more at the
module's range (`auth@<range>`). When that succeeds the command carries on
and warns `AUTH_CLI_FALLBACK`, naming the version that failed: check with
`bun info auth@<version>`, and once the registry serves it, regenerate the
schema with the command above if you want it at the installed version.
When the range fails too, `anbase add`, `init` and `upgrade --apply` stop
with error code `AUTH_GENERATE_FAILED`, whose message names both versions
it tried. Fix the error the auth CLI printed, or make the registry serve
`auth@<range>` (`bun info auth@<range>`), then re-run the anbase command:
running the auth CLI by hand does not finish it, since the module also
exports the schema, adds its migrations and records itself in the manifest
after the CLI runs.

### Naming the OAuth tables

`auth.modelNames` and `auth.fieldNames` name the OAuth tables like every
other auth table: `oauthClient`, `oauthResource`, `oauthClientResource`,
`oauthRefreshToken`, `oauthAccessToken`, `oauthConsent`,
`oauthClientAssertion` (`@better-auth/oauth-provider`) and `jwks` (the
`jwt` plugin's signing keys). Their fields are listed under "Naming the
auth tables and columns". Name them before the `db:generate` that creates
them:

```sh
anbase upgrade auth --answer auth.mcpOAuth=true \
  --answer 'auth.modelNames=oauthClient=mcpClient,oauthAccessToken=mcpAccessToken,oauthRefreshToken=mcpRefreshToken,oauthConsent=mcpConsent,jwks=mcpSigningKey' \
  --apply
cd packages/db && bun run db:generate && bun run db:migrate
```

`auth-mcp.ts` then passes them to the plugins, and the regenerated schema
has `mcp_client`, `mcp_access_token`, ... with their foreign keys on the
renamed tables:

```ts
const providerOptions = {
  // ...
  schema: {
    oauthClient: {
      modelName: "mcpClient",
    },
    // ...
  },
} satisfies McpOptions;

export const mcpOAuthPlugins = [
  jwt({
    jwt: { issuer: MCP_ISSUER },
    schema: {
      jwks: {
        modelName: "mcpSigningKey",
      },
    },
  }),
  mcp(providerOptions),
  // ...
] as const;
```

Tested on better-auth 1.7.7 with every OAuth model and several fields
renamed: registration, the code flow, consent, a refresh and the guard all
read and write only the renamed tables and columns.

- `auth.tableNamePrefix` leaves these models alone: a project that set it
  before they were renamable has already migrated them under their own
  names. To prefix them, name each one in `auth.modelNames`.
- Once `db:generate` has recorded them, a new name is refused like any
  other migrated rename ("Changing names on an existing project").
- A name for an OAuth model without `auth.mcpOAuth=true` is refused:
  `auth: modelNames, fieldNames or additionalFields name oauthClient, which is only generated with auth.mcpOAuth=true.`
- `auth.additionalFields` does not take these models: the plugins have no
  `additionalFields` option.
- The names are better-auth's `schema` option, so code of your own that
  calls the adapter keeps using the model keys (`model: "oauthClient"`).

### One MCP endpoint for OAuth tokens and API keys

With `auth.mcpOAuth=true` and `auth.apiKeys=true`, the module writes
`apps/backend/src/lib/mcp-auth.ts`: one check for an MCP endpoint that
takes either credential in `Authorization: Bearer`, so OAuth-only clients
(claude.ai, Claude Desktop) and clients with a pasted key (Claude Code, CI,
scripts) share one URL. With only one of the two answers on, it is not
written: use `mcpGuard` or `createApiKeyVerifierAdapter` directly.

```ts
import { Elysia } from "elysia";
import { createApiKeyVerifierAdapter } from "../lib/api-key-verifier";
import { createMcpAuth } from "../lib/mcp-auth";

// Once, next to the app's logger (createLogger in src/index.ts):
const mcpAuth = createMcpAuth({ apiKeys: createApiKeyVerifierAdapter(logger) });

export const mcpRoutes = new Elysia().post("/mcp", async ({ request, set }) => {
  const result = await mcpAuth.authenticate(request, { scopes: ["read"] });
  if (!result.ok) {
    set.status = result.status;
    set.headers["www-authenticate"] = result.wwwAuthenticate;
    return { jsonrpc: "2.0", error: { code: -32001, message: "Unauthorized" }, id: null };
  }
  return handleMcp(request, result.principal);
});
```

Which check runs is decided by the token's shape, never by trying one and
then the other: a token the API key format accepts (the `auth.apiKeyPrefix`
prefix and the CRC32 checksum, checked without a lookup) goes to the key
verifier, anything else (a JWT) to the OAuth guard. Keys are base62 and
JWTs always hold dots, so no token can be both, a refused key is never
retried as a token, and an access token never costs a database lookup.

`result.principal` has one shape for both:

| Field | OAuth access token | API key |
|---|---|---|
| `method` | `"oauth"` | `"api-key"` |
| `userId` | the token's `sub` (null for a client acting for itself) | the owning user (null for an organization key) |
| `organizationId` | `null` | the key's organization (organization and member keys) |
| `scopes` | the token's scopes | the key's scopes |
| `expiresAt` | the token's expiry | the key's expiry |
| `accessToken` / `apiKey` | the guard's principal, claims included | the verifier's principal (`keyId`, `owner`) |

A refusal carries `method`, `refusal` (the guard's code: `missing`,
`invalid`, `expired`, `wrong_audience`, ...; or the key verifier's:
`malformed`, `unknown`, `disabled`, `expired`, `owner_gone`,
`insufficient_scope`, ...), `status` and `wwwAuthenticate`. Every challenge
names the resource metadata, so an MCP client refused a key can still find
the authorization server:

| Request | Answer |
|---|---|
| no `Authorization` header | `401`, `Bearer resource_metadata="..."` (the OAuth guard's, so a client starts sign-in) |
| a valid access token or key with the scopes | `ok: true` |
| a key that is unknown, disabled, expired or whose owner is gone | `401`, `error="invalid_token"`, `error_description="The API key is not valid."` (`"The API key has expired."` when expired) |
| a key without a scope | `403`, `error="insufficient_scope"` with the missing scopes |
| an invalid, expired or wrong-audience access token | the guard's `401 invalid_token` or `403 insufficient_scope` |

`createMcpAuth(config)`:

| Option | Type | Default | Effect |
|---|---|---|---|
| `apiKeys` | `ApiKeyVerifierPort` | required | the key verifier, normally `createApiKeyVerifierAdapter(logger)` |
| `guard` | `ProtectedResourceGuard` | the generated `mcpGuard` | the OAuth guard; its `metadataUrl` goes in every challenge |
| `isApiKey` | `(token) => boolean` | `API_KEY_FORMAT.isWellFormed` | which tokens are keys |
| `descriptions` | per key refusal code, `error_description` text | `DEFAULT_API_KEY_DESCRIPTIONS` | the text sent with a refused key; printable ASCII without `"` or `\` |

`authenticate(request, options)`:

| Option | Type | Default | Effect |
|---|---|---|---|
| `scopes` | string list | none | scopes an access token needs |
| `apiKeyScopes` | string list | `scopes` | scopes a key needs, when keys use other scope names (`auth.apiKeyScopes`) than tokens (`auth.mcpScopes`) |
| `methods` | list of `"oauth"`, `"api-key"` (`MCP_AUTH_METHODS`) | both | the credentials this endpoint takes; with `["oauth"]` a key is refused as an invalid token, with `["api-key"]` a JWT as a `malformed` key. An empty list throws |

Tested on better-auth 1.7.7: an access token from the full code flow and a
key made through `/api-key/create` both authenticate on one check; a
well-formed unknown key is refused as a key, a key with a broken checksum
is refused by the OAuth guard, and a key without the scope gets `403`.

Gotchas:

- Keep route code in your own files and call `createMcpAuth` from them. In
  a managed project, `anbase upgrade --apply` rewrites `mcp-auth.ts` while
  unedited, and deletes it while unedited once `auth.apiKeys` or
  `auth.mcpOAuth` is turned off (`anbase add auth --force` leaves it in
  place). In a create-once project the file is yours from the start.
- Build `createMcpAuth` once at the composition root, not per request: the
  key verifier throttles its last-used writes per instance.
- `@anbase/auth`'s challenge refuses an `error_description` with `"` or
  `\`, and a `descriptions` value with one throws on the first refusal.

### CORS for browser-based MCP clients

A desktop or server-side MCP client (Claude Desktop, Claude Code) never needs
CORS. A client running in a browser page on another origin does: it reads
the metadata, registers and swaps codes for tokens with `fetch()`, and the
browser blocks each answer without `Access-Control-Allow-Origin`. The OAuth
2.1 draft (section 3.2) says the token, metadata, registration, revocation
and introspection endpoints need CORS for such clients, and (section 3.1)
that the authorization endpoint must never answer one, so `authorize` is not
offered. The MCP SDK sends `MCP-Protocol-Version` on metadata discovery,
which makes the browser preflight it.

| Answer | Type | Default | Effect |
|---|---|---|---|
| `auth.mcpCorsOrigins` | empty, `*`, or comma-separated origins (https, or http on localhost, 127.0.0.1, [::1]; no path, no default port) | empty | the origins allowed; empty sends no CORS headers and generates exactly what it did before. `*` allows any origin and is sent as `*`; it may not be mixed with origins. `Access-Control-Allow-Credentials` is never sent, so no cookie travels on these calls |
| `auth.mcpCorsEndpoints` | any of `metadata`, `register`, `token`, `revoke`, `introspect`, `jwks` | `metadata,register,token` | the endpoints that answer those origins. `register` applies only with `auth.mcpClientRegistration=dcr` |
| `auth.mcpCorsHeaders` | comma-separated lowercase header names | `authorization,content-type,mcp-protocol-version` | request headers a preflight allows |
| `auth.mcpCorsMaxAgeSeconds` | integer 0-86400 | `600` | how long a browser caches a preflight answer |

```sh
anbase upgrade auth --answer auth.mcpCorsOrigins=http://localhost:6274 --apply
```

What changes on disk (a managed project merges each, a create-once project
gets them on `anbase add auth` only):

- `apps/client/src/lib/sent-link-proxy.ts`: an `OAUTH_CORS` constant (the
  table keys, origins, headers, and the max age only when it is not the
  forwarder's own default of 600) passed as `cors` to
  `@anbase/sent-links`' forwarder (see the `anbase-sent-links` skill,
  "Cross-origin calls").
- `apps/client/src/app<prefix>/[...link]/route.ts` and the metadata route
  under `app/.well-known/oauth-authorization-server<prefix>/` gain
  `export const OPTIONS = forwardSentLink;`, so the forwarder answers the
  preflight; without it Next answers `OPTIONS` itself with no CORS headers.

Preflight from an allowed origin:

```sh
$ curl -si -X OPTIONS http://localhost:<web port>/auth/oauth2/token \
    -H 'origin: http://localhost:6274' -H 'access-control-request-method: POST'
HTTP/1.1 204 No Content
access-control-allow-origin: http://localhost:6274
access-control-allow-methods: GET, POST
access-control-allow-headers: authorization, content-type, mcp-protocol-version
access-control-max-age: 600
vary: origin
```

Gotchas:

- An origin not listed gets no `Access-Control-Allow-Origin` and its
  preflight a `405`; the browser reports a CORS error, not the status.
- With CORS on, a plain `OPTIONS` (no `Access-Control-Request-Method`) to
  those routes gets the forwarder's `405` instead of Next's `204`.
- The MCP endpoint itself and its protected resource metadata are on the
  backend; a browser client needs CORS there too, from the backend's own CORS
  setup (`TRUSTED_ORIGINS`).
- A create-once project adds the two `OPTIONS` exports and the `cors` option
  by hand; `anbase upgrade` lists it.

### Client ID metadata documents (auth.mcpClientMetadataDocuments)

With `auth.mcpClientMetadataDocuments=true`, an MCP client can skip
registration and use an https URL as its `client_id`: the server fetches the
JSON document at that URL (Client ID Metadata Documents, draft-02, with the
MCP 2026-07-28 profile, which requires `client_name` and `redirect_uris`)
and creates the client from it, through `@better-auth/cimd`. The metadata
then carries `client_id_metadata_document_supported: true`, which is how MCP
clients that support it pick it over registration.

- Use it when clients you do not control connect and you would rather not
  keep a registration endpoint and its rate limit open: set
  `auth.mcpClientRegistration=none` beside it.
- Keep dynamic registration (the default, off) when the backend runs on
  Cloudflare Workers, or when you restrict redirect URIs with
  `auth.mcpRedirectOrigins`.

```sh
# a new project
anbase init app --preset full --answer client.sameOriginApiProxy=true \
  --answer auth.mcpOAuth=true --answer auth.mcpClientMetadataDocuments=true --yes
# a managed project
anbase upgrade auth --answer auth.mcpClientMetadataDocuments=true            # dry run
anbase upgrade auth --answer auth.mcpClientMetadataDocuments=true --apply
# a project anbase init created (create-once): records the answer, installs the
# package and updates auth-extension.ts; make the auth-mcp.ts edit below by hand
anbase add auth --force --answer auth.mcpClientMetadataDocuments=true --yes
```

It needs `auth.mcpOAuth=true`. It installs `@better-auth/cimd` in
`apps/backend` (at the `better-auth` version the workspace has, inside the
evaluated `1.7.7`), changes `auth-mcp.ts` and `auth-extension.ts`, and adds
no table, env var or secret. In a create-once project `auth-mcp.ts` is
yours: `add --force` leaves it as it is (`EDIT_KEPT`), so add the lines
below to it. Turning the answer off (`anbase upgrade auth --answer
auth.mcpClientMetadataDocuments=false --apply`) rewrites an unedited
`auth-mcp.ts` without them, and the apply, like any later one, runs `bun
remove @better-auth/cimd` in `apps/backend` once no source file there imports
it (the dry run lists that step).

What `auth-mcp.ts` gains (with the imports beside the file's other
imports, and the two constants above `providerOptions`):

```ts
import { type CimdOptions, createCimdClientDiscovery } from "@better-auth/cimd";
import { fetchClientMetadataResource } from "@better-auth/cimd/node";
import { type AuthExtension, appAuth } from "./auth-extension";

const extension: AuthExtension = appAuth;

const clientMetadataDocuments = createCimdClientDiscovery({
  fetchClientMetadataResource,
  metadataProfile: "mcp-2026-07-28",
  ...extension.clientMetadataDocuments,
} satisfies CimdOptions);

// in the provider options
extensions: [{ clientDiscovery: clientMetadataDocuments }],
```

How the document is fetched (`@better-auth/cimd/node`, read from its 1.7.7
source and tested on Bun 1.4.2):

| Step | Why |
|---|---|
| The client id URL is checked first: https, a path, no credentials, no fragment or dot segments, and a host that is not a literal non-public address (`localhost`, `127.0.0.1`, `10.x`, `169.254.169.254`, ...) | the cheap refusals, before any lookup |
| The host is resolved once (`node:dns` `lookup`, every answer) and every answer must be public (better-auth's RFC 6890 classification: loopback, RFC 1918, link-local and the cloud metadata address, CGNAT, unique-local and link-local IPv6, IPv4-mapped and 6to4/NAT64/Teredo forms of those) | a host may answer with an internal address: the server would fetch from its own network on a stranger's behalf |
| The connection goes to the address that was checked (`node:https` with a `lookup` that returns only it), while TLS and `Host` use the client id's hostname | a second lookup at connect time can answer differently (DNS rebinding): checked public, then connected to `10.0.0.5` |
| No redirect is followed; anything but `200` refuses the client (`Metadata document fetch returned HTTP 302`) | a redirect is a new, unchecked URL |
| 5 second timeout, a body size cap, JSON only, `client_id` in the document must equal the URL | from `@better-auth/cimd` |

Tested: hosts resolving to each non-public range are refused by the
transport; an authorization request with such a client id answers `400
invalid_client` ("Failed to fetch metadata document (network error or
redirect blocked)"); a document served over TLS on the checked address
creates the client and the flow goes on to sign-in; a `302` is refused
without its target being requested; a certificate for another host is
refused.

**Bun only.** On a backend Worker the address cannot be pinned, so the
answer is refused there:

- workerd's `fetch()` takes URLs only, not IP addresses, and resolves through
  Cloudflare's DNS ([Workers known issues](https://developers.cloudflare.com/workers/platform/known-issues/));
- its `node:http` and `node:https` are wrappers around `fetch()` that do not
  support the `lookup` option ([node:http](https://developers.cloudflare.com/workers/runtime-apis/nodejs/http/), [node:https](https://developers.cloudflare.com/workers/runtime-apis/nodejs/https/));
- its `node:dns` `lookup` throws `Not implemented` ([node:dns](https://developers.cloudflare.com/workers/runtime-apis/nodejs/dns/));
- `connect()` sockets block private addresses but would need a hand-written
  HTTP and TLS client ([TCP sockets](https://developers.cloudflare.com/workers/runtime-apis/tcp-sockets/)).

A check without pinning would look complete and leave the rebinding window
open, so anbase refuses it rather than generate it:

```text
$ anbase add backend-workers
error auth: mcpClientMetadataDocuments needs a backend that can resolve a host once and connect to the address it checked, which a Cloudflare Worker cannot do; with backend-workers applied, turn it off: --answer auth.mcpClientMetadataDocuments=false.
```

The same refusal comes from `anbase add auth --force` or `anbase upgrade auth`
with the answer on in a project that has `backend-workers`. Either way
nothing is written and the manifest is unchanged: `add` exits 1 with
`RENDER_REFUSED`, `upgrade` with `UPGRADE_REFUSED` (`Refusing to upgrade:
auth: mcpClientMetadataDocuments needs ...`).

Changing what anbase passes: every `@better-auth/cimd` option is set from
the extension file's `clientMetadataDocuments`, spread over anbase's:

```ts
// apps/backend/src/lib/auth-app.ts
import type { AuthExtension } from "./auth-extension";

export const appAuth = {
  plugins: [] as const,
  clientMetadataDocuments: {
    isMetadataDocumentUrlAllowed: (url) => new URL(url).hostname.endsWith(".example.com"),
    metadataFetchPolicy: { maximumFetchesPerMinute: 30 },
    metadataRevalidationInterval: "1d",
  },
} satisfies AuthExtension;
```

| Option (`@better-auth/cimd` 1.7.7) | Default | Effect |
|---|---|---|
| `fetchClientMetadataResource` | the pinning node transport | the transport; replace it only with one that keeps all four properties above (an egress proxy that pins, say) |
| `metadataProfile` | `mcp-2026-07-28` (anbase) | extra validation for that MCP revision; `undefined` keeps only draft-02's |
| `isMetadataDocumentUrlAllowed(url, ctx)` | allow all | a pre-fetch gate: an origin allowlist, your own trust service |
| `metadataRevalidationInterval` | `60m` | the longest a fetched document is cached |
| `metadataFetchPolicy` | 1 s between failed fetches per client, 16 in flight (4 per origin), 120 per minute (30 per origin) | fetch budgets; over a budget the request is refused, not queued |
| `maxCacheEntries` | `1000` | cached documents kept (least recently used out) |
| `originBoundFields` | `post_logout_redirect_uris`, `client_uri` | fields whose URLs must share the client id's origin |
| `onClientCreated`, `onClientRefreshed` | none | notifications (an audit row, say); a failure is logged, never refuses |

Gotchas:

- `auth.mcpRedirectOrigins` cannot restrict these clients: they name their
  redirect URIs in their own document, which no registration hook sees. The
  pair is refused (`auth: mcpClientMetadataDocuments cannot run with
  mcpRedirectOrigins: ...`); restrict who may connect with
  `isMetadataDocumentUrlAllowed` instead.
- The document must be served with a JSON content type and its `client_id`
  must equal the URL exactly, port and path included.
- A client using `private_key_jwt` has its `jwks_uri` fetched through the
  same transport; symmetric client secrets are refused for these clients.
- A self-hosted Node backend works the same way: the transport is
  `node:https`, which Bun implements.
- Anyone can make the server fetch a URL and store a client from it, as
  anyone can register with `dcr`: the fetch budgets above bound the rate.
  Tighten `metadataFetchPolicy`, or allow only known origins with
  `isMetadataDocumentUrlAllowed`, for a server that should not.

## Real transactions and plugin versions (auth module)

### Real transactions

The generated `auth.ts` passes `transaction: true` to better-auth's drizzle
adapter (since auth 0.17.0):

```ts
  database: drizzleAdapter(database.db, {
    provider: "pg",
    transaction: true,
  }),
```

Without it, `@better-auth/drizzle-adapter` 1.7.7 runs `adapter.transaction`
as separate writes with no `BEGIN` or rollback (`createAsIsTransaction`), so
nothing "in one transaction" was. The generated client is postgres.js on
Bun and on Workers, whose drizzle driver runs transactions through
`sql.begin`; Hyperdrive keeps one connection for the length of a
transaction (Cloudflare, "How Hyperdrive works").

What it changes:

- Personal organizations: creating one, and adopting a legacy one, commit or
  roll back whole. Email sign-up runs in better-auth's own transaction (user,
  account and first session); the sign-in repair (`session.create.before`)
  does nothing inside it, since a failed query there would abort the
  sign-up, and `user.create.after` makes the organization once it commits
  (better-auth queues after-hooks until then). A failure in either is
  logged (`personal organization creation failed`, `personal organization
  repair failed`), never thrown: the user is already saved, and the next
  sign-in repairs it.
- better-auth's own multi-row writes become real transactions too: email
  sign-up, account linking, invitation acceptance and the organization
  plugin's own writes. A failure partway now leaves nothing behind instead
  of a half-written user or membership.
- Each such request holds one database connection until it commits. Keep
  the pool (`max` in `createPostgresDb`, the Hyperdrive pool) sized for it.
  A pool of `max: 1` hangs as soon as code running inside one of these
  transactions (your own database hook, say) queries through
  `context.adapter` or `database.db` instead of the transaction: it waits
  for the only connection, which the transaction holds. Inside a hook, read
  through `await getCurrentAdapter(context.adapter)` (exported by
  `better-auth`).

Adopting it in an existing project: a managed project gets it from `anbase
upgrade auth --apply` (the line merges into `auth.ts`); a create-once
project adds `transaction: true` to the `drizzleAdapter(...)` options by hand
(`anbase upgrade` lists it). No migration.

### better-auth plugins install at better-auth's version

`@better-auth/api-key`, `@better-auth/mcp`, `@better-auth/oauth-provider`,
`@better-auth/cimd` and `@better-auth/passkey` each peer on better-auth's own packages at their own
version, so the module installs each at exactly the `better-auth` version
that workspace already resolves. A range alone is not enough: `bun add` of a
range keeps a locked `better-auth` and takes the newest plugin, so
`better-auth` 1.7.5 got `@better-auth/api-key` 1.7.7.

| Workspace has | Installs | Warns |
|---|---|---|
| no `better-auth` yet | the plugin at its evaluated range (`^1.7.7` for api-key, `1.7.7` for the others) | no |
| `better-auth` inside that range | the plugin at exactly that version | no |
| `better-auth` outside it (1.6.x, say) | the evaluated range, never an unevaluated version | `auth: apps/backend has better-auth 1.6.9, outside the range @better-auth/passkey was evaluated for (1.7.7), so @better-auth/passkey@1.7.7 is installed instead of 1.6.9; move better-auth into 1.7.7 (bun add better-auth@1.7.7 in apps/backend).` |

After installing, any plugin whose installed version still differs is named
with the fix `lockstepSpec` would apply, never an unevaluated version: the
plugin at better-auth's version while that is inside the plugin's evaluated
range (`auth: apps/backend has better-auth 1.7.8 and @better-auth/api-key
1.7.9, which must be one version; run bun add @better-auth/api-key@1.7.8 in
apps/backend.`), else both moved into that range (`run bun add
better-auth@1.7.7 @better-auth/mcp@1.7.7`). Upgrade better-auth and its
plugins together, in one `bun add`.

### Security: move off better-auth 1.7.6 and earlier

better-auth below 1.7.7 has three advisories, published on better-auth's own
GitHub security advisories page before OSV and the GitHub Advisory Database
listed them, so an OSV-only check (`bun audit`, deps.dev) does not report
them:

| Advisory | Severity | Affects | Reached by the auth module's code |
|---|---|---|---|
| GHSA-965c-763c-88jm: OAuth state can be redeemed as a magic link to sign in as another user | critical | `better-auth` `>=1.4.0-beta.18 <1.7.7` | with `emailLink` and `google` in `auth.methods` (both in the default) and magic links stored plain: `auth.tokenStorage=plain`, or an `auth.ts` written before auth 0.11.0, which sets no `storeToken`. better-auth stores OAuth state in the database whenever it has an adapter. The default `auth.tokenStorage=hashed` looks a magic link up by its SHA-256, which never matches a plain-stored state, so it blocks this path. Most projects generated before auth 0.11.0 are exposed whenever Google sign-in is configured |
| GHSA-r4xp-prcw-77qf: OAuth Proxy lets an attacker sign in as another user | high | `better-auth` `>=1.5.0-beta.12 <1.7.7` | no: the module never adds the OAuth Proxy plugin; a project that added it in its extension file is exposed |
| GHSA-44jh-23m7-hpcf: concurrent requests can exceed rate limits on PostgreSQL | low | `better-auth` and `@better-auth/drizzle-adapter` `>=1.6.17 <1.7.7` | yes, with `auth.rateLimitStorage=database` (the default) |

better-auth 1.7.7 still carries one open advisory with no fixed release in
the 1.7.x line: **GHSA-fmh4-wcc4-5jm3** (high, CVSS 7.7, organization
invitations acceptable by an unverified session, `>=1.6.14`). The auth
module installs 1.7.7 regardless: its default
`requireEmailVerificationOnInvitation: true` and the plugin's own refusal of
an unverified session on invite accept/get/list
mitigate it, except for invitations created while invites were on and left
pending after a project turns them off.

Every auth module from 0.26.1 installs 1.7.7 (`^1.7.7` for `better-auth`
and `@better-auth/api-key`, exactly `1.7.7` for the other plugins). A
project created earlier still declares the version it had, so the auth
module sets a floor of 1.7.7 on `better-auth` and every `@better-auth/*`
plugin it installs (see the `anbase-cli` skill's "Security floors"). With
an `@anbase/cli` that has floors, either ownership mode:

```sh
anbase doctor                 # exit 1, RANGE_BELOW_FLOOR for each workspace still below
anbase upgrade                # lists "Floor bumps (N)" with the advisory
anbase upgrade --apply        # runs bun add in each workspace, fails with FLOOR_UNMET if one stays below
bun why better-auth           # first line: better-auth@1.7.7 or later, and only that version
```

Only the packages a workspace declares are raised, keeping its operator
(`^1.7.6` becomes `^1.7.7`, an exact `1.7.6` becomes `1.7.7`). By hand, the
same change is, in each of `apps/backend` and `apps/client`, naming only
the `@better-auth/*` packages that workspace declares:

```sh
cd apps/backend && bun add 'better-auth@^1.7.7' '@better-auth/api-key@^1.7.7' '@better-auth/mcp@1.7.7' '@better-auth/oauth-provider@1.7.7' '@better-auth/passkey@1.7.7'
cd ../client && bun add 'better-auth@^1.7.7' '@better-auth/api-key@^1.7.7' '@better-auth/oauth-provider@1.7.7' '@better-auth/passkey@1.7.7'
```

A create-once project on auth 0.26.0 or earlier also sees that command under
`anbase upgrade`'s "Changes to make by hand" (`auth 0.26.1`). `anbase
upgrade --apply` records 0.26.1 only once the floor is met; with
`--no-bump` it keeps auth at its recorded version (`heldBack`). No
migration and no schema change.

Gotchas:

- Magic links sent before the deploy, and OAuth sign-ins started before it,
  fail once (`INVALID_TOKEN`, or a state mismatch) and must be started
  again: 1.7.7 stores magic links under `magic-link:<token>` and database
  OAuth state under `auth-state:<state>` (better-auth PR #11494). Deploy
  every server that shares the verification table at the same time.
- Code that reads verification identifiers, or a
  `verification.storeIdentifier.overrides` rule in your extension file, must
  use those prefixes. The generated sign-in revocation
  (`auth-sign-in-secrets.ts`) stores the identifier better-auth wrote, so it
  needs no change.
- A raised `better-auth` range can resolve a newer 1.7.x than an exact
  plugin pin raised alongside it (`better-auth@^1.7.7` takes 1.7.9 while
  `@better-auth/passkey@1.7.7` stays 1.7.7). The next `anbase add auth
  --force` warns `AUTH_PLUGIN_VERSION_MISMATCH` with the `bun add` that
  aligns them; run it, or put both in one `bun add` at one version.
- GHSA-fmh4-wcc4-5jm3 (an unverified session accepting an organization
  invitation) is still open upstream for every better-auth from 1.6.14; it
  has no fix release, only a setting. The generated organization code sets
  `requireEmailVerificationOnInvitation: true` whenever `auth.invitations`
  is on and refuses invitations when it is off; keep that line if you edit
  `auth-organization.ts`.

## Who may sign up, admins, and your own auth code (auth module)

Four parts of the `auth` module, all set by answers:

| Need | Use | Instead of |
|---|---|---|
| A private beta: only invited addresses, or nobody, may create an account | `auth.signUp=invite` or `closed` | hand-editing `disableSignUp` into the generated `auth.ts` |
| Operators who list, ban, impersonate and create users | `auth.admin=true` | a hand-added `admin()` plugin |
| Your own better-auth plugins, hooks on any auth path, organization hooks, role permissions | the project-owned extension files | editing `auth.ts`, `auth-organization.ts` or `auth-client.ts` |
| Auth CORS that leaves your other routes alone | nothing: the generated route answers CORS for `/api/auth/*` only | an app-wide CORS plugin |

```sh
anbase init app --preset full --answer client.sameOriginApiProxy=true \
  --answer auth.organizations=true --answer auth.signUp=invite --answer auth.admin=true
cd app/apps/backend && AUTH_ADMIN_PASSWORD='<a password>' bun run auth:make-admin you@example.com   # the first admin
```

### Answers

| Answer | Type | Default | Effect |
|---|---|---|---|
| `auth.signUp` | `open`, `invite` or `closed` | `open` | `open`: anyone. `invite`: an address with a pending, unexpired organization invitation (with `auth.organizations` and `auth.invitations`), or one the extension file's `allowSignUp(email)` accepts. `closed`: nobody. Applies to every method (password, code, link, Google) and to code outside any endpoint: one database hook refuses the user's creation with 403 and a body `{ code, message }` (code `SIGN_UP_INVITE_ONLY` or `SIGN_UP_CLOSED`) unless the call is positively allowed (see "What the policy admits" below) |
| `auth.admin` | boolean | `false` | better-auth's `admin()` plugin (roles `admin` and `user`), `adminClient()` in the client, `apps/backend/src/lib/admin-guard.ts` and the `auth:make-admin` script |
| `auth.extensionFile` | lowercase file name (letters, digits, `-`), or empty | `auth-app` | the project-owned `apps/backend/src/lib/<name>.ts`, written once and never changed by anbase; empty writes none |
| `auth.extensionExport` | camelCase identifier | `appAuth` | the object that file exports |
| `auth.clientExtensionFile` | same as `extensionFile` | `auth-client-app` | the project-owned `apps/client/src/lib/<name>.ts` |
| `auth.clientExtensionExport` | camelCase identifier | `appAuthClient` | the object that file exports |
| `auth.sentLinkTransport` | `node-http`, `fetch` or `service-binding` | `fetch` with `cloudflare-workers` applied, else `node-http` (derived, not recorded) | how the web app forwards a published auth link to the api (see "Sent links" below) |

An extension file name is refused before anything is written when generated
auth code uses it, or when the project already has that file or a directory
of that name (another module's `lib/cache.ts`, the db module's `lib/db/`):
`auth: extensionFile "cache" names apps/backend/src/lib/cache.ts, which is already in the project; pick another name.`

### What the policy admits

With `auth.signUp` set to `invite` or `closed`, a user is created only when
one of these holds; everything else is refused, including a call that has
no endpoint context:

| Allowed | How |
|---|---|
| An admin creating the user | `POST /api/auth/admin/create-user` with an admin's session (better-auth checks the permission first) |
| Trusted server code | inside `asTrustedServer(...)` from the generated `apps/backend/src/lib/auth-server-trust.ts` |
| An invited address (`invite`) | a pending, unexpired invitation for it (any organization, any letter case), and the address is proven |
| An address your code accepts (`invite`) | the extension file's `allowSignUp(email)` returns true, and the address is proven |

"Proven" means the user is created verified: email codes and links always
are; a social sign-in is as verified as its provider says
(`email_verified`), and one that does not vouch for the address is refused
even for an invited or allowed address.

```ts
// a seed script: an explicit opt-in, never inferred from a missing request
import { auth } from "../lib/auth";
import { asTrustedServer } from "../lib/auth-server-trust";

await asTrustedServer(async () => {
  const { internalAdapter } = await auth.$context;
  await internalAdapter.createUser(
    { email: "demo@example.com", name: "Demo", emailVerified: true },
    { method: "seed" },
  );
});
```

Never call `asTrustedServer` with input from a request: inside it, the
policy admits anything. `auth.api.createUser` from a script without a
session is server code like any other and needs it too (`auth:make-admin`
wraps it).

Under `invite` and `closed`, self-service password sign-up is off: the
policy sets better-auth's `emailAndPassword.disableSignUp`, so
`POST /api/auth/sign-up/email` answers 400 `EMAIL_PASSWORD_SIGN_UP_DISABLED`,
even for an invited or allowed address. Password sign-in keeps working for
existing users. New users arrive by email code or link (which prove the
address in the same step), Google, an admin's `/admin/create-user` (which
can set a password) or `asTrustedServer`. `invite` with `password` as the
only method is refused when applied: `auth: signUp=invite turns off
self-service password sign-up, and methods has no email code, email link
or Google sign-in ...`; add `emailCode` or `emailLink`, or keep password
alone with `auth.signUp=closed` and `auth.admin=true`.

A user who joined by code or link has no password. To let them set one,
call better-auth's server-only `auth.api.setPassword({ body: { newPassword
}, headers })` from a route of your own that the signed-in user calls
(better-auth `api/routes/update-user.mjs`; it needs a fresh session); anbase
generates no such route.

### The extension files

```ts
// apps/backend/src/lib/auth-app.ts - yours; anbase never rewrites it
import { APIError, type BetterAuthPlugin } from "better-auth";
import { createAuthMiddleware } from "better-auth/api";
import { memberAc } from "better-auth/plugins/organization/access";
import type { AuthExtension } from "./auth-extension";

const organizationCap = {
  id: "organization-cap",
  hooks: {
    before: [
      {
        matcher: (context) => context.path === "/organization/create",
        handler: createAuthMiddleware(async () => {
          // refuse past your own limit: throw new APIError("FORBIDDEN", { message: "..." })
        }),
      },
    ],
  },
} satisfies BetterAuthPlugin;

export const appAuth = {
  plugins: [organizationCap] as const,
  organizationHooks: {
    beforeCreateOrganization: async ({ organization }) => {
      if (organization.name === "") throw new APIError("BAD_REQUEST");
    },
  },
  rolePermissions: { admin: memberAc },
  allowSignUp: async (email) => email.endsWith("@example.com"),
} satisfies AuthExtension;
```

```ts
// apps/client/src/lib/auth-client-app.ts - yours
import type { AuthClientExtension } from "./auth-client-extension";

export const appAuthClient = {
  plugins: [] as const,
  organization: {}, // organizationClient()'s options, e.g. { ac, roles } so custom roles type-check
  admin: {}, // adminClient()'s options, e.g. { ac, roles } for your own admin roles
} satisfies AuthClientExtension;
```

| Field | Where it goes |
|---|---|
| `plugins` | spread last into `betterAuth({ plugins })` (client: `createAuthClient({ plugins })`) |
| `organizationHooks` | with `auth.organizations`: a hook anbase does not define runs as given. For one it does (`beforeCreateInvitation`, `beforeAddMember`, `beforeUpdateMemberRole`, and with a protected personal organization `beforeDeleteOrganization`, `beforeAcceptInvitation`), your hook runs first and anbase's check then runs on what better-auth will store: a role your hook returns in `{ data: { role } }` may lower the requested role but not rank above it (`A hook may not raise the role it was asked to give.`), and must be a known role (`Unknown organization role: superuser.`). The requested role already passed the rank guard against the caller |
| `rolePermissions` | with `auth.organizations`: a role's permission set in place of the generated one; only the configured `auth.roles` type-check |
| `allowSignUp` | with `auth.signUp=invite`: return true to admit an address that has no pending invitation (an allowlist table, a domain) |
| `clientMetadataDocuments` | with `auth.mcpClientMetadataDocuments`: `@better-auth/cimd` options spread over anbase's (see "Client ID metadata documents") |
| `organization`, `admin` (client) | passed to `organizationClient()` and `adminClient()` |

`auth-extension.ts` and `auth-client-extension.ts` are anbase's: they type
the fields above and re-export your object under a fixed name for the
generated files to read. With an empty `extensionFile`, the generated file
holds an empty extension instead. `anbase upgrade` seeds both extension
files into a project that has none, since the regenerated `auth.ts` imports
them.

### Admins

- `bun run auth:make-admin <email>` (in `apps/backend`) is the way in for
  the first admin under any `auth.signUp`:

  | The address | What happens |
  |---|---|
  | has no account | an admin is created, its address marked verified (you vouch for it); `AUTH_ADMIN_PASSWORD` in the environment gives it a password (never a flag: shell history keeps it) |
  | has a verified account | the user is made an admin; its password and verification are left as they are |
  | has an unverified account | refused, unchanged: someone else may have registered it with a password of their own. Its owner verifies it first (signs in by email code or link), or delete the account and run again |
  | has an account, with `AUTH_ADMIN_PASSWORD` set | refused: an existing account keeps its own password |

  The rules live in the anbase-owned `apps/backend/src/lib/admin-promotion.ts`
  (`makeAdmin({ email, password })`); the script prints the refusal and
  exits 1.
- better-auth's own admin endpoints (`/api/auth/admin/*`: list, ban,
  impersonate, set role, create user) check the caller's role themselves;
  a signed-in user who is not an admin gets 403.
- Your own admin routes call the generated guard on every request:

  ```ts
  import { adminGuard } from "../lib/admin-guard";

  export const adminRoutes = new Elysia().get("/admin/stats", async ({ request }) => {
    const { userId } = await adminGuard(request.headers); // 401 no session, 403 not an admin
    return stats(userId);
  });
  ```
- Roles other than `admin` and `user`: keep `auth.admin` on and edit
  `apps/backend/src/lib/auth-admin.ts` (the project's file once written):
  pass `admin({ ac, roles, adminRoles })` built with better-auth's
  `createAccessControl`, keep `ADMIN_ROLE` one of `adminRoles`, and give
  the client the same `{ ac, roles }` through `appAuthClient.admin`.

### CORS on the auth routes

`apps/backend/src/routes/auth.ts` answers CORS inside its `/api/auth/*`
handler: an origin in `TRUSTED_ORIGINS` gets `Access-Control-Allow-Origin`
and `Access-Control-Allow-Credentials: true`; any other origin gets
neither. An empty `TRUSTED_ORIGINS` allows only loopback origins
(`http(s)://localhost`, `127.0.0.1` or `[::1]`, any port), whatever
`NODE_ENV` says, so a deployed backend missing the variable lets no other
site read its sessions. Set `TRUSTED_ORIGINS` for every deployed origin. Preflight answers vary on `Origin`, `Access-Control-Request-Method`
and `Access-Control-Request-Headers`. Earlier versions used
`@elysiajs/cors`, whose `onRequest` hook Elysia runs for every route of the
app (even inside a group), so every other route's `OPTIONS` got the auth
policy and its own CORS never ran. Your other routes now own their CORS.
Responses no longer carry `Access-Control-Expose-Headers`; add it in
`routes/auth.ts` if a cross-origin client reads a custom auth header.

### Sent links

The web app forwards published auth links (`<prefix>/sign-in-link`,
`<prefix>/callback/:provider`, the MCP OAuth
endpoints) to the api through `apps/client/src/lib/sent-link-proxy.ts`:

| `auth.sentLinkTransport` | Forwards with | Use |
|---|---|---|
| `node-http` | `createNodeHttpReverseProxy` (`@anbase/reverse-proxy/node`) | Next on Node (`next dev`, `next start`). Node's global `fetch` rewrites every request's `sec-fetch-mode` to `cors`, and better-auth answers a `cors` request as a script call, with JSON such as `{"redirect":true,"url":"/auth/oauth/consent?..."}` instead of a 302 |
| `fetch` | `createFetchReverseProxy` | Bun, or a Worker reaching the api by URL (the default with `cloudflare-workers`) |
| `service-binding` | `createServiceBindingReverseProxy` over `cloudflare-workers.apiBinding`, and `node-http` under `next dev` | a Worker reaching the api over a service binding; needs `cloudflare-workers.apiBinding` |

```sh
anbase upgrade auth --answer auth.sentLinkTransport=service-binding --apply   # with cloudflare-workers.apiBinding=API
```

### Adopting it in an existing project

```sh
anbase upgrade auth                                             # dry run
anbase upgrade auth --answer auth.signUp=invite --answer auth.admin=true --apply
cd packages/db && bun run db:generate && bun run db:migrate     # admin adds user and session columns
```

- Managed projects: `routes/auth.ts`, `sent-link-proxy.ts`, `auth.ts`,
  `auth-client.ts` and `auth-organization.ts` fast-forward (or merge your
  edits), the two `*-extension.ts` files and `auth-server-trust.ts` are new
  and the two extension files are listed under "Seeded files".
  `@elysiajs/cors` stays installed: `bun remove @elysiajs/cors` in
  `apps/backend` once nothing imports it.
- `auth-sign-up.ts` is anbase's, rewritten from `auth.signUp` on every
  apply; your own rules belong in `allowSignUp`. Back to `open`, it is
  deleted while unedited once `auth.ts` no longer spreads it.
- Create-once projects: `anbase upgrade` lists the hand changes for auth
  0.15.0 (the CORS move, the node-http forwarder, `as const` plugin lists).

### Gotchas

- Write every plugin list `as const`. better-auth infers the session from
  the plugins tuple; a plain array of several plugin types (or a
  `readonly BetterAuthPlugin[]` spread before other plugins) drops their
  fields, so `session.activeOrganizationId` or `user.role` stops
  type-checking with `TS2339`. Runtime is unaffected.
- Why password sign-up is off under `invite`: a password sign-up never
  proves its address, so anyone could claim an invited or allowed address
  and set its password before the owner arrives; the owner would later
  verify into an account whose password someone else knows. `allowSignUp`
  therefore only ever sees an address a code, a link or Google has proven.
  Setting `emailAndPassword.disableSignUp: false` in `auth.ts` brings the
  hole back.
- `invite` with the `emailLink` method still mails a link to an address
  that has no invitation; the account is refused when the link is used.
  `closed` sets `disableSignUp` on the code plugin, so no code goes to an
  address without an account (a link still does, and is refused when used).
- `invite` without organizations and without an extension file admits
  nobody but admins and trusted server code (a warning says so).

## Passkey sign-in (auth.passkey)

Use it so a user signs in with a passkey (Face ID, Touch ID, Windows Hello,
a phone or a security key) instead of another email code or link. A
passkey is added to an account that already exists; the first sign-in still
goes through a code, a link, Google or an admin, so `auth.signUp` keeps
deciding who joins. Leave it off when nobody needs a second way in.

```sh
anbase init app --preset full --answer client.sameOriginApiProxy=true --answer auth.passkey=true
cd app/packages/db && bun run db:generate && bun run db:migrate   # the passkey table
cd ../.. && anbase component add passkey-sign-in-button passkey-manager
```

Put `<PasskeySignInButton />` on the sign-in page (next to `sign-in-form`,
`magic-link-form` or `otp-request-form`, whose email field already offers
passkeys in its autofill suggestions) and `<PasskeyManager />` on the
account page. The hooks and screens are in the `anbase-auth-ui` skill's
"Passkeys".

### Answers

| Answer | Type | Default | Effect |
|---|---|---|---|
| `auth.passkey` | boolean | `false` | `@better-auth/passkey` (installed at `1.7.7`, better-auth's version) on both sides: `apps/backend/src/lib/auth-passkey.ts` spread into `betterAuth`'s plugins, `passkeyClient()` in `auth-client.ts`, a `passkey` group in `auth-port.ts`, the `passkey` table in the generated schema and `AUTH_PASSKEY_RP_ID` in `.env.example` |
| `auth.passkeyRpName` | up to 64 characters, no control characters | empty: the app name | the name the browser shows when it asks to create or use a passkey |
| `auth.passkeyUserVerification` | `preferred` or `required` | `preferred` | WebAuthn `userVerification`. `preferred` asks for the device's face, fingerprint or PIN where it has one and accepts a passkey that did not verify; `required` asks for it at registration and at sign-in (the sign-in options are rewritten to `required`, see Gotchas) and refuses any answer without the UV flag (`PASSKEY_USER_NOT_VERIFIED`: 403 when a signed-in user adds one, 401 at sign-in), so a security key without a PIN cannot be used |
| `auth.passkeyAttachment` | `any`, `platform` or `cross-platform` | `any` | a hint for which authenticators should hold a new passkey: any, this device's own, or a phone or security key. The browser applies it when it creates the passkey; the server does not check it afterwards |
| `auth.passkeyRequireVerifiedEmail` | boolean | `true` | only a user whose email address is verified may add a passkey (`403 PASSKEY_EMAIL_NOT_VERIFIED`); `false` leaves the check out of the generated file. `false` is only safe when nothing creates a session for an unproven address: with the `password` method it allows account pre-hijacking (see Gotchas), and the apply warns. A passkey still never creates an account |

| Variable | Default | Effect |
|---|---|---|
| `AUTH_PASSKEY_RP_ID` | empty: the host of the first `http(s)` `TRUSTED_ORIGINS` entry | the relying party ID, a host name such as `example.com` (lowercased); set it to share passkeys between `example.com` and `app.example.com`. The same check runs on the value derived from `TRUSTED_ORIGINS`. The backend fails at startup on anything that is not a lowercase host name (`a passkey RP ID is a lowercase host name (punycode for an internationalised domain), with no port or trailing dot`), on an IP address (`an IP address cannot be a passkey RP ID`; derived: `TRUSTED_ORIGINS starts with http://127.0.0.1:3001: an IP address cannot be a passkey RP ID; set AUTH_PASSKEY_RP_ID.`), on a single label other than `localhost`, and when `TRUSTED_ORIGINS` has web origins but none ends with it (`AUTH_PASSKEY_RP_ID example.com covers none of TRUSTED_ORIGINS (http://localhost:3960); ...`) |

### What the generated code enforces

- **The relying party is the web app, never the request.** The expected
  origins are the `TRUSTED_ORIGINS` entries the RP ID covers (equal to it,
  or a subdomain of it). Unset, `@better-auth/passkey` would expect
  whatever `Origin` header the request carries and derive the RP ID from
  the api's `BETTER_AUTH_URL`, which is wrong when the api has its own host.
  A ceremony run on any other origin is refused, even one better-auth's
  CSRF check trusts. An empty `TRUSTED_ORIGINS` refuses every ceremony, and
  a non-web entry (`myapp://`, `chrome-extension://...`) or a wildcard is
  skipped, never fatal.
- **A passkey never creates an account.** Registration needs a session
  (`registration.requireSession: true`, better-auth's default, and a fresh
  one: `session.freshAge`, one day by default, else `403
  SESSION_NOT_FRESH`) and, with `auth.passkeyRequireVerifiedEmail` (the
  default), an email address the user has proven (`403
  PASSKEY_EMAIL_NOT_VERIFIED` otherwise). No `resolveUser` is configured,
  so there is no passkey-first sign-up. Signing in with a passkey only
  finds the user who registered it (`401 PASSKEY_NOT_FOUND` for any other
  credential). Under `auth.signUp=closed` or `invite` this was checked with
  a software authenticator: no user is created by any passkey call.
- **Attestation `none`.** `@better-auth/passkey` 1.7.7 always asks for none
  (its registration options), as passkeys.dev advises: the server learns
  nothing about the device model, and no extra consent prompt appears.
- **Discoverable credentials only** (`residentKey: "required"`): every
  passkey can be offered by autofill without a username first.
- Deleting or renaming a passkey is limited to its owner by better-auth
  (`requireResourceOwnership`, which answers another user's passkey with
  401); the auth rate limiter covers every passkey path like any other
  auth path.

### Adopting it in an existing project

Managed project:

```sh
anbase upgrade auth --answer auth.passkey=true            # dry run: auth-passkey.ts new, auth.ts, auth-client.ts, auth-port.ts updated
anbase upgrade auth --answer auth.passkey=true --apply    # regenerates the auth schema with the passkey table
cd packages/db && bun run db:generate && bun run db:migrate
```

Create-once project (the files are yours, so anbase does not rewrite them):

```sh
anbase add auth --force --yes --answer auth.passkey=true
```

This writes `apps/backend/src/lib/auth-passkey.ts`, installs
`@better-auth/passkey` (at the installed `better-auth` version, inside the evaluated `1.7.7`) in `apps/backend` and `apps/client`, adds
`AUTH_PASSKEY_RP_ID`, and warns for each file it left alone, naming what to
add:

- `apps/backend/src/lib/auth.ts`: `import { passkeyPlugins } from
  "./auth-passkey";` and `...passkeyPlugins,` in `plugins`;
- `apps/client/src/lib/auth-client.ts`: `import { passkeyClient } from
  "@better-auth/passkey/client";` and `passkeyClient()` in `plugins`;
- `apps/client/src/lib/auth-port.ts`: a `passkey` group:

  ```ts
  passkey: {
    signIn: async ({ autoFill }) => toResult(await authClient.signIn.passkey({ autoFill })),
    register: async ({ name }) => toResult(await authClient.passkey.addPasskey({ name })),
    list: async () => {
      const res = await authClient.passkey.listUserPasskeys();
      const passkeys = (res.data ?? []).map((p) => ({
        id: p.id, name: p.name ?? null, createdAt: new Date(p.createdAt), backedUp: p.backedUp,
      }));
      return { passkeys, error: toResult(res).error };
    },
    remove: async ({ id }) => toResult(await authClient.passkey.deletePasskey({ id })),
  },
  ```

  (the generated one also maps `AUTH_CANCELLED` and
  `ERROR_PASSTHROUGH_SEE_CAUSE_PROPERTY` to `PASSKEY_CANCELLED` and
  `ERROR_CEREMONY_ABORTED` to `PASSKEY_ABORTED`, so a dismissed or aborted
  prompt shows no error).

Then regenerate the schema and migrate:

```sh
bunx auth@<version> generate --config apps/backend/src/lib/auth.ts --output packages/db/src/schemas/auth.ts --yes   # the better-auth version installed in apps/backend
cd packages/db && bun run db:generate && bun run db:migrate
```

Turning it off in a managed project (`anbase upgrade auth --answer
auth.passkey=false --apply`) takes the spread, the client plugin and the
port group out, and deletes `auth-passkey.ts` while it is unedited once
`auth.ts` no longer spreads it (in a create-once project, remove the three
lines by hand, then `anbase add auth --force --yes --answer
auth.passkey=false` deletes the file); the `passkey` table and
its rows stay until a migration of yours drops them.

### Gotchas

- Deploy with `TRUSTED_ORIGINS` set to the web app's origin. Passkeys are
  bound to the RP ID: changing the domain (or `AUTH_PASSKEY_RP_ID`) later
  makes every existing passkey unusable.
- A `TRUSTED_ORIGINS` entry the RP ID does not cover (another domain) is
  left out of the passkey origins, quietly; a wildcard entry is ignored.
- WebAuthn needs a secure context: `https://`, or `http://localhost`.
- `auth.tableNamePrefix` and `auth.modelNames` do not rename the `passkey`
  table (nor the MCP OAuth tables).
- `@better-auth/passkey` peers exactly on `better-call` and
  `@better-auth/utils`, so it installs at better-auth's own version; move it
  together with better-auth.
- A user who signs up with a password under `auth.signUp=open` cannot add
  a passkey until the address is verified (a code or link sign-in proves
  it), unless `auth.passkeyRequireVerifiedEmail=false`.
- **Account pre-hijacking with `auth.passkeyRequireVerifiedEmail=false`.**
  The generated `auth.ts` does not set better-auth's
  `emailAndPassword.requireEmailVerification`, so a password sign-up gets
  a session for an address nobody has proven. With the check off, someone
  can sign up as `victim@example.com`, add a passkey, and keep it: when the
  owner later signs in by code or link (which marks the address verified)
  and resets the password, the passkey still signs in, and revoking
  sessions does not remove it. Keep the default, or turn the password
  method off, or set `emailAndPassword.requireEmailVerification: true` in
  `auth.ts`. The apply warns (`auth: passkeyRequireVerifiedEmail=false with
  the password method ...`) on stderr; the `--json` result has no warnings
  field yet.
- **With the default `true`, the check reads the address's current
  `emailVerified`.** A session that someone else got by password sign-up
  before the owner verified the address, and that is still fresher than
  `session.freshAge` (one day), can add a passkey once the owner verifies.
  When passkeys are on alongside password sign-up, set
  `emailAndPassword.requireEmailVerification: true` in `auth.ts` so no
  session exists for an unproven address, and revoke other sessions when a
  user verifies an address they did not sign up with.
- The refusal messages the server sends (`PASSKEY_EMAIL_NOT_VERIFIED`,
  `PASSKEY_USER_NOT_VERIFIED`) are English text anbase regenerates in
  `auth-passkey.ts`, not localisable there; screens show the config's
  copy by code (`messages.passkeyEmailNotVerified`,
  `messages.passkeyUserNotVerified`).
- `@better-auth/passkey` 1.7.7 always sends `userVerification: "preferred"`
  in the sign-in options, whatever `authenticatorSelection` says (its
  `generate-authenticate-options` route). With
  `auth.passkeyUserVerification=required` the generated policy rewrites
  that response to `required`; the server-side UV check holds either way.
  Drop the rewrite once better-auth takes the value from its options.
- Every sign-in page view with autofill asks for sign-in options, and each
  request stores one challenge row in better-auth's `verification` table
  (deleted when used; it expires after 300 seconds). Expired rows stay
  until better-auth or your own job cleans the table; the auth rate limiter
  bounds how fast one client can add them.

## Don't hand-roll this


Replaces a hand-written OAuth2 authorization-code/PKCE client, a bespoke
HMAC-signed `state` parameter scheme, ad hoc trusted-origin string
parsing, per-route membership checks that leak an organization's existence
with a 403, and API key tables with unhashed, never-expiring keys.
