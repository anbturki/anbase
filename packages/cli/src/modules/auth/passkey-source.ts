import { sharedConfigSpecifier } from "../paths";
import { PASSKEY_PACKAGE } from "./better-auth";
import { AUTH_PASSKEY_RP_ID_ENV } from "./env";
import { AUTH_PASSKEY_FILE } from "./files";
import type { PasskeyPlan } from "./passkey-answers";
import { PASSKEY_ATTACHMENT, PASSKEY_USER_VERIFICATION } from "./sets";
import { includeIf } from "./source";

/** @better-auth/passkey's endpoints the policy hooks (routes.ts in 1.7.6). */
export const PASSKEY_PATHS = {
  registerOptions: "/passkey/generate-register-options",
  verifyRegistration: "/passkey/verify-registration",
  authenticateOptions: "/passkey/generate-authenticate-options",
} as const;

/** The refusals the generated policy answers with: a stable code and English copy. */
export const PASSKEY_REFUSALS = {
  emailNotVerified: {
    code: "PASSKEY_EMAIL_NOT_VERIFIED",
    message: "Verify your email address before adding a passkey.",
  },
  userNotVerified: {
    code: "PASSKEY_USER_NOT_VERIFIED",
    message: "This passkey did not verify you on the device.",
  },
} as const;

// Used when TRUSTED_ORIGINS is empty: no browser page outside localhost
// accepts it, and the empty origin list refuses every ceremony anyway.
const FALLBACK_RP_ID = "localhost";

function requiresUserVerification(plan: PasskeyPlan): boolean {
  return plan.userVerification === PASSKEY_USER_VERIFICATION.required;
}

function attachmentLine(plan: PasskeyPlan): string {
  return includeIf(
    plan.attachment !== PASSKEY_ATTACHMENT.any,
    `      authenticatorAttachment: "${plan.attachment}",\n`,
  );
}

function header(plan: PasskeyPlan, scope: string): string {
  const hooks = plan.requireVerifiedEmail || requiresUserVerification(plan);
  const middleware = plan.requireVerifiedEmail
    ? "createAuthMiddleware, getSessionFromCtx"
    : "createAuthMiddleware";
  const betterAuthImport = hooks
    ? "APIError, type BetterAuthPlugin"
    : "APIError";
  return `import { blankAsUnset, loadEnv } from "@anbase/env";
import { passkey } from "${PASSKEY_PACKAGE}";
import { config } from "${sharedConfigSpecifier(scope)}";
import { ${betterAuthImport} } from "better-auth";
${includeIf(hooks, `import { ${middleware} } from "better-auth/api";\n`)}import { z } from "zod";

// anbase regenerates this file from the auth.passkey* answers; your own
// plugins go in the auth extension file.
`;
}

function relyingParty(plan: PasskeyPlan): string {
  return `const RP_NAME = ${JSON.stringify(plan.rpName)};
const FALLBACK_RP_ID = "${FALLBACK_RP_ID}";
// required: a passkey answer the device did not verify (no UV flag) is refused.
const REQUIRE_USER_VERIFICATION: boolean = ${requiresUserVerification(plan)};

// WebAuthn takes a domain as the RP ID, never an IP address (Level 3 section 4).
const RP_ID = /^[a-z0-9-]+(\\.[a-z0-9-]+)*$/;
const IP_ADDRESS = /^\\d+(\\.\\d+){3}$/;
const SINGLE_LABEL_RP_ID = "localhost";

const RP_ID_SCHEMA = z
  .string()
  .toLowerCase()
  .regex(RP_ID, "a passkey RP ID is a lowercase host name (punycode for an internationalised domain), with no port or trailing dot")
  .refine((value) => !IP_ADDRESS.test(value), "an IP address cannot be a passkey RP ID")
  .refine(
    (value) => value === SINGLE_LABEL_RP_ID || value.includes("."),
    \`a single-label host name other than \${SINGLE_LABEL_RP_ID} cannot be a passkey RP ID\`,
  );

const env = loadEnv(
  z.object({
    ${AUTH_PASSKEY_RP_ID_ENV}: blankAsUnset(RP_ID_SCHEMA),
  }),
);
`;
}

function origins(): string {
  return `
// The browser runs every ceremony on the web app, so the origins it may report
// are the trusted web origins. Left unset, better-auth would expect whatever
// Origin header the request carries (@better-auth/passkey routes). An app
// scheme (myapp://) or a wildcard entry is no WebAuthn origin.
const WEB_PROTOCOLS: readonly string[] = ["http:", "https:"];

const TRUSTED = config.cors.origins
  .filter((origin) => URL.canParse(origin))
  .map((origin) => new URL(origin))
  .filter((url) => WEB_PROTOCOLS.includes(url.protocol) && !url.hostname.includes("*"))
  .map((url) => url.origin);

// The host of the first trusted origin, checked as AUTH_PASSKEY_RP_ID is.
function defaultRpId(): string {
  const first = TRUSTED[0];
  if (first === undefined) return FALLBACK_RP_ID;
  const host = new URL(first).hostname;
  const parsed = RP_ID_SCHEMA.safeParse(host);
  if (parsed.success) return parsed.data;
  const reason = parsed.error.issues[0]?.message ?? "not a host name";
  throw new Error(\`TRUSTED_ORIGINS starts with \${first}: \${reason}; set ${AUTH_PASSKEY_RP_ID_ENV}.\`);
}

// WebAuthn's RP ID is a host name equal to, or a registrable suffix of, the
// page's host (Level 3 section 4): AUTH_PASSKEY_RP_ID=example.com shares
// passkeys between example.com and app.example.com.
const RP_ID_VALUE = env.${AUTH_PASSKEY_RP_ID_ENV} ?? defaultRpId();

function coveredByRpId(origin: string): boolean {
  const host = new URL(origin).hostname;
  return host === RP_ID_VALUE || host.endsWith(\`.\${RP_ID_VALUE}\`);
}

// A trusted origin on another domain can never run a ceremony for this RP ID.
const PASSKEY_ORIGINS = TRUSTED.filter(coveredByRpId);

if (TRUSTED.length && !PASSKEY_ORIGINS.length) {
  throw new Error(
    \`${AUTH_PASSKEY_RP_ID_ENV} \${RP_ID_VALUE} covers none of TRUSTED_ORIGINS (\${TRUSTED.join(", ")}); set it to a host name they end with, or leave it empty.\`,
  );
}
`;
}

function refusalEntries(): string {
  return Object.entries(PASSKEY_REFUSALS)
    .map(
      ([key, refusal]) =>
        `  ${key}: {\n    code: ${JSON.stringify(refusal.code)},\n    message: ${JSON.stringify(refusal.message)},\n  },\n`,
    )
    .join("");
}

const CHECK_USER_VERIFIED = `
const REFUSED = {
${refusalEntries()}} as const;

// A signed-in user adding a passkey is forbidden (403); someone signing in
// with one is not authenticated (401).
function checkUserVerified(
  userVerified: boolean | undefined,
  status: "FORBIDDEN" | "UNAUTHORIZED",
): void {
  if (REQUIRE_USER_VERIFICATION && userVerified !== true) {
    throw new APIError(status, REFUSED.userNotVerified);
  }
}
`;

// A passkey only joins an account that exists and owns a proven address.
const EMAIL_CHECK = `      {
        matcher: (context) =>
          context.path === "${PASSKEY_PATHS.registerOptions}" ||
          context.path === "${PASSKEY_PATHS.verifyRegistration}",
        handler: createAuthMiddleware(async (context) => {
          const session = await getSessionFromCtx(context);
          if (!session) return;
          if (session.user.emailVerified !== true) {
            throw new APIError("FORBIDDEN", REFUSED.emailNotVerified);
          }
        }),
      },
`;

// @better-auth/passkey 1.7.6 always asks for "preferred" when signing in
// (generateAuthenticationOptions in its routes), whatever authenticatorSelection says.
const UV_OPTIONS = `      {
        matcher: (context) => context.path === "${PASSKEY_PATHS.authenticateOptions}",
        handler: createAuthMiddleware(async (context) => {
          const returned: unknown = context.context.returned;
          if (typeof returned !== "object" || returned === null || !("challenge" in returned)) return;
          return context.json({ ...returned, userVerification: "required" });
        }),
      },
`;

function policy(plan: PasskeyPlan): string {
  const before = includeIf(
    plan.requireVerifiedEmail,
    `    before: [\n${EMAIL_CHECK}    ],\n`,
  );
  const after = includeIf(
    requiresUserVerification(plan),
    `    after: [\n${UV_OPTIONS}    ],\n`,
  );
  if (before === "" && after === "") return "";
  return `
// A passkey never creates a user, so auth.signUp keeps deciding who joins.
// Without a session better-auth's own middleware answers 401.
const passkeyPolicy = {
  id: "passkey-policy",
  hooks: {
${before}${after}  },
} satisfies BetterAuthPlugin;
`;
}

function plugin(plan: PasskeyPlan, withPolicy: boolean): string {
  return `
// Attestation stays "none" (@better-auth/passkey sets it): the server learns
// nothing about the device model, as passkeys.dev advises. residentKey
// "required" makes every passkey discoverable, which autofill needs.
export const ${AUTH_PASSKEY_FILE.exported} = [
  passkey({
    rpID: RP_ID_VALUE,
    rpName: RP_NAME,
    origin: PASSKEY_ORIGINS,
    authenticatorSelection: {
      residentKey: "required",
      userVerification: "${plan.userVerification}",
${attachmentLine(plan)}    },
    registration: {
      requireSession: true,
      afterVerification: ({ verification }) => {
        checkUserVerified(verification.registrationInfo?.userVerified, "FORBIDDEN");
      },
    },
    authentication: {
      afterVerification: ({ verification }) => {
        checkUserVerified(verification.authenticationInfo.userVerified, "UNAUTHORIZED");
      },
    },
  }),
${includeIf(withPolicy, "  passkeyPolicy,\n")}] as const;
`;
}

/** The passkey plugin and its policy, spread into betterAuth() by auth.ts. */
export function passkeySource(plan: PasskeyPlan, scope: string): string {
  const policySource = policy(plan);
  return `${header(plan, scope)}${relyingParty(plan)}${origins()}${CHECK_USER_VERIFIED}${policySource}${plugin(plan, policySource !== "")}`;
}
