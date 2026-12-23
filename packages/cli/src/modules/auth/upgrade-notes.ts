import { MODULE_CHANGE_KIND, type ModuleChange } from "@anbase/scaffold";
import {
  BACKEND_DIR,
  BACKEND_ROUTES_DIR,
  CLIENT_DIR,
  REVERSE_PROXY_PACKAGE,
} from "../paths";
import {
  API_KEY_PACKAGE,
  BETTER_AUTH_PACKAGE,
  MCP_PACKAGE,
  OAUTH_PROVIDER_PACKAGE,
  PASSKEY_PACKAGE,
} from "./better-auth";
import { AUTH_DEFAULTS } from "./defaults";
import { AUTH_EMAIL_LIMIT_FILE } from "./email-limit";
import { AUTH_SIGN_IN_EMAIL_FILE } from "./email-sign-in-source";
import {
  AUTH_CLIENT_EXTENSION_FILE,
  AUTH_EXTENSION_FILE,
  AUTH_ROUTE_FILE,
} from "./files";
import { GHSA_965C_FIXED_IN } from "./floors";
import { MCP_AUTH_FILE } from "./mcp-auth-source";
import { AUTH_MCP_FILE } from "./mcp-oauth-source";
import { ORGANIZATION_AUDIT_FILE } from "./organization-audit";
import { AUTH_ORGANIZATION_FILE } from "./organization-files";
import { AUTH_MOUNT, SENT_LINK_PROXY_PATH } from "./sent-links";
import { AUTH_SIGN_IN_SECRETS_FILE } from "./sign-in-secrets";

const CORS_PACKAGE = "@elysiajs/cors";
const AUTH_ROUTES_PATH = `${BACKEND_ROUTES_DIR}/${AUTH_ROUTE_FILE.file}.ts`;
const BACKEND_LIB = `${BACKEND_DIR}/src/lib`;
const CLIENT_LIB = `${CLIENT_DIR}/src/lib`;

/**
 * The specs the 0.26.1 note shipped with, frozen: a later install range or
 * a package added to the family never rewrites a note already shown to
 * projects. Since then the auth module's floors (`floors.ts`) raise these
 * ranges on `anbase upgrade --apply` by themselves.
 */
const BETTER_AUTH_1_7_7_SPECS = [
  `${BETTER_AUTH_PACKAGE}@^${GHSA_965C_FIXED_IN}`,
  `${API_KEY_PACKAGE}@^${GHSA_965C_FIXED_IN}`,
  `${MCP_PACKAGE}@${GHSA_965C_FIXED_IN}`,
  `${OAUTH_PROVIDER_PACKAGE}@${GHSA_965C_FIXED_IN}`,
  `${PASSKEY_PACKAGE}@${GHSA_965C_FIXED_IN}`,
] as const;

function betterAuthUpgradeSpecs(): string {
  return BETTER_AUTH_1_7_7_SPECS.map((spec) => `'${spec}'`).join(" ");
}

/** What a create-once project changes by hand to take each auth release. */
export const AUTH_CHANGES: readonly ModuleChange[] = [
  {
    kind: MODULE_CHANGE_KIND.note,
    version: "0.15.0",
    summary: `Auth CORS covers only ${AUTH_MOUNT}/*, sent links keep a browser navigation on Node, and plugin lists stay typed`,
    steps: [
      `${AUTH_ROUTES_PATH}: stop using ${CORS_PACKAGE} (it answers every route's OPTIONS) and answer CORS inside the ${AUTH_MOUNT}/* handler, allowing only loopback origins when TRUSTED_ORIGINS is empty, as the anbase-auth skill shows; then bun remove ${CORS_PACKAGE} in ${BACKEND_DIR}`,
      `${SENT_LINK_PROXY_PATH}: import createNodeHttpReverseProxy from "${REVERSE_PROXY_PACKAGE}/node" and pass it as proxy instead of createFetchReverseProxy`,
      `${BACKEND_LIB}: end ${AUTH_SIGN_IN_EMAIL_FILE.exported}'s return, the ${AUTH_MCP_FILE.file}.ts plugin list and ${ORGANIZATION_AUDIT_FILE.exported} with as const (${ORGANIZATION_AUDIT_FILE.exported}: as const satisfies readonly BetterAuthPlugin[]), so the session keeps every plugin's fields`,
      `Optional: add ${BACKEND_LIB}/${AUTH_EXTENSION_FILE.file}.ts, ${BACKEND_LIB}/${AUTH_DEFAULTS.extensionFile}.ts and the client pair (${CLIENT_LIB}/${AUTH_CLIENT_EXTENSION_FILE.file}.ts, ${CLIENT_LIB}/${AUTH_DEFAULTS.clientExtensionFile}.ts) by hand from the anbase-auth skill to get the extension point`,
    ],
  },
  {
    kind: MODULE_CHANGE_KIND.note,
    version: "0.17.0",
    summary:
      "Real database transactions, organization names with a length limit, and a legacy personal organization adopted in one transaction",
    steps: [
      `${BACKEND_LIB}/auth.ts: pass transaction: true to drizzleAdapter(database.db, { provider: "pg", transaction: true }); without it adapter.transaction has no BEGIN or rollback. better-auth's own sign-up, account linking and invitation acceptance then run as real transactions too`,
      `${BACKEND_LIB}/auth-organization.ts: add ORGANIZATION_NAME_MAX (auth.organizationNameMaxLength, default ${AUTH_DEFAULTS.organizationNameMaxLength}) and beforeCreateOrganization and beforeUpdateOrganization hooks refusing a longer name with code ORGANIZATION_NAME_TOO_LONG, as the anbase-auth skill shows`,
      "With personalOrgOnSignUp: mark an unmarked personal organization (and, with personalOrgProtection, cancel its pending invitations) inside adapter.transaction; in session.create.before, return early when getCurrentAdapter(context.adapter) is not context.adapter (inside better-auth's own sign-up transaction), log instead of throwing in user.create.after, and cut the personal organization's name to ORGANIZATION_NAME_MAX at a whole character",
      "Optional: auth.codeLength sets emailOTP's otpLength in auth.ts and emailCode.length in auth-config.ts together; auth.mcpCorsOrigins lets browser-based MCP clients call the OAuth endpoints",
    ],
  },
  {
    kind: MODULE_CHANGE_KIND.note,
    version: "0.18.0",
    summary:
      "Optional: rate limits one environment can raise, e.g. for a load test",
    steps: [
      `${BACKEND_LIB}/auth-security.ts: only if an environment needs higher limits. Move rateLimit's window, max and customRules into exported RATE_LIMIT and RATE_LIMIT_RULES, read a whole number from 1 to a ceiling (the auth.rateLimitScaleEnv and auth.rateLimitScaleMax answers name them for a new project) with loadEnv, and spread scaledRateLimit(scale) into rateLimit, multiplying every max and keeping every window, as the anbase-auth skill shows`,
    ],
  },
  {
    kind: MODULE_CHANGE_KIND.note,
    version: "0.20.0",
    summary:
      "With audit and auth.organizations: audit rows for the server-only addMember and the personal organization made at sign-up",
    steps: [
      `${BACKEND_LIB}/${ORGANIZATION_AUDIT_FILE.file}.ts: also match an after hook call with no path by its operationId (addOrganizationMember or addMember) and record it as member.added, and export ${ORGANIZATION_AUDIT_FILE.personal}({ organizationId, userId, headers }), which appends organization.created as the server actor with metadata { userId } and logs a failed write, as the anbase-auth skill shows`,
      `With personalOrgOnSignUp, ${BACKEND_LIB}/${AUTH_ORGANIZATION_FILE.file}.ts: return the created organization's id from createPersonal, and have ensurePersonalOrganization take the hook's headers (endpoint?.headers from user.create.after and session.create.before) and call ${ORGANIZATION_AUDIT_FILE.personal} after it creates one`,
    ],
  },
  {
    kind: MODULE_CHANGE_KIND.note,
    version: "0.23.0",
    summary:
      "Optional, with auth.mcpOAuth: name the OAuth tables, and take an OAuth access token or an API key on one MCP endpoint",
    steps: [
      `${BACKEND_LIB}/${AUTH_MCP_FILE.file}.ts: only before the OAuth tables are migrated, or with a migration of your own. Give mcp(providerOptions) a schema option ({ oauthClient: { modelName, fields }, ... }) and jwt() one for jwks, then regenerate the auth schema and run db:generate, as the anbase-auth skill shows`,
      `With auth.apiKeys too: add ${BACKEND_LIB}/${MCP_AUTH_FILE.file}.ts from the anbase-auth skill and build ${MCP_AUTH_FILE.exported}({ apiKeys: createApiKeyVerifierAdapter(logger) }) at the composition root`,
    ],
  },
  {
    kind: MODULE_CHANGE_KIND.note,
    version: "0.26.0",
    summary:
      "Optional: a per-address limit on sign-in emails, emailed codes and links that revoke each other, and background sends",
    steps: [
      `${BACKEND_LIB}/${AUTH_EMAIL_LIMIT_FILE.file}.ts: with emailCode or emailLink, add the plugin from the anbase-auth skill and spread ${AUTH_EMAIL_LIMIT_FILE.exported} into betterAuth's plugins, so one address can ask for at most auth.signInEmailLimit codes or links per window, refused before better-auth replaces the one already sent`,
      `${BACKEND_LIB}/${AUTH_SIGN_IN_SECRETS_FILE.file}.ts: with emailCode and emailLink, add the plugin from the anbase-auth skill and spread ${AUTH_SIGN_IN_SECRETS_FILE.exported} into betterAuth's plugins, so signing in with a code or link deletes the address's other ones`,
      `${BACKEND_LIB}/auth-security.ts: to send after the response, set advanced.backgroundTasks.handler to a function calling currentWorkerContext()?.waitUntil(task) from @anbase/elysia`,
      "With i18n: pass locale={locale} to AuthPortProvider in the root layout if it is not there",
    ],
  },
  {
    kind: MODULE_CHANGE_KIND.note,
    version: "0.26.1",
    summary:
      "Security: better-auth 1.7.7 stops OAuth state from signing in as another user through the magic link (GHSA-965c-763c-88jm, critical)",
    steps: [
      `${BACKEND_DIR} and ${CLIENT_DIR}: bun add ${betterAuthUpgradeSpecs()}, naming only the @better-auth/* packages that workspace declares, then commit bun.lock`,
      "Deploy every server that shares the verification table together: magic links and OAuth sign-ins started before the upgrade fail once and are started again",
      `${BACKEND_LIB}: code that reads or overrides verification identifiers (verification.storeIdentifier.overrides) now sees magic links under magic-link: and database OAuth state under auth-state:`,
      "Exposed to GHSA-965c-763c-88jm until this upgrade: auth.tokenStorage=plain with emailLink and a social provider configured, or any project generated before auth module 0.11.0 (no storeToken answer at all, so magic links were stored plain); move those first",
      "1.7.7 also fixes GHSA-44jh-23m7-hpcf (low, a rate-limit race on Postgres), which auth.rateLimitStorage=database (the default) reaches",
    ],
  },
];
