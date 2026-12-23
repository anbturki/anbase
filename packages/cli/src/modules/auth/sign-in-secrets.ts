import type { Ctx } from "@anbase/scaffold";
import type { AnswerSpecs } from "../../answers";
import { upgradeApplyLine } from "../answer-flag";
import { BACKEND_DIR } from "../paths";
import { MODULE_WARNING_CODE, warn } from "../warnings";
import { EMAIL_SAFETY_ANSWERS_SINCE } from "./email-limit";
import { AUTH_CONFIG_PATH, AUTH_MODULE_ID } from "./files";
import { AUTH_METHOD, type EnabledMethods } from "./methods";
import { retire } from "./retired-files";
import { choice } from "./security";
import {
  EMAIL_REVOKE_MODE,
  EMAIL_REVOKE_MODES,
  type EmailRevokeMode,
} from "./sets";
import { includeIf } from "./source";

export interface SignInSecretsAnswers {
  emailRevokeSibling?: string;
}

/** A mode that writes the plugin; `off` writes none. */
export type SignInRevocation = Exclude<
  EmailRevokeMode,
  typeof EMAIL_REVOKE_MODE.off
>;

/** The plugin that revokes the other emailed sign-in secrets once one signs in. */
export const AUTH_SIGN_IN_SECRETS_FILE = {
  file: "auth-sign-in-secrets",
  exported: "signInSecretsPlugins",
} as const;

export const AUTH_SIGN_IN_SECRETS_PATH = `${BACKEND_DIR}/src/lib/${AUTH_SIGN_IN_SECRETS_FILE.file}.ts`;

export const SIGN_IN_SECRETS_ANSWER_SPECS: AnswerSpecs = {
  emailRevokeSibling: {
    kind: "choice",
    values: EMAIL_REVOKE_MODES,
    description: `With methods emailCode and emailLink, which sign-in deletes the other sign-in codes and links that address still holds (better-auth spends only the one it is given): all (a code or a link), code (only a code; a link sign-in leaves the code, since a mail scanner may have opened the link) or off. Default: all when the emailed link opens a Continue page (emailLinkMode=confirm with client.sameOriginApiProxy), else code.`,
    // Earlier projects left the other secret valid; they keep that until
    // they choose otherwise.
    recordedBefore: {
      version: EMAIL_SAFETY_ANSWERS_SINCE,
      value: EMAIL_REVOKE_MODE.off,
    },
  },
};

/**
 * The revocation auth.ts wires, or null for none. Only both email methods
 * have a sibling. `linksNeedContinue`: a GET cannot spend the emailed link,
 * so a link sign-in is the recipient's and may revoke the code too.
 */
export function resolveSignInRevocation(
  answers: SignInSecretsAnswers,
  methods: EnabledMethods,
  linksNeedContinue: boolean,
): SignInRevocation | null {
  const derived = linksNeedContinue
    ? EMAIL_REVOKE_MODE.all
    : EMAIL_REVOKE_MODE.code;
  const mode = choice(
    "emailRevokeSibling",
    EMAIL_REVOKE_MODES,
    answers.emailRevokeSibling,
    derived,
  );
  const both =
    methods.has(AUTH_METHOD.emailCode) && methods.has(AUTH_METHOD.emailLink);
  if (!both || mode === EMAIL_REVOKE_MODE.off) return null;
  return mode;
}

export function signInSecretsImport(
  revocation: SignInRevocation | null,
): string {
  return includeIf(
    revocation !== null,
    `import { ${AUTH_SIGN_IN_SECRETS_FILE.exported} } from "./${AUTH_SIGN_IN_SECRETS_FILE.file}";\n`,
  );
}

export function signInSecretsSpread(
  revocation: SignInRevocation | null,
): string {
  return includeIf(
    revocation !== null,
    `    ...${AUTH_SIGN_IN_SECRETS_FILE.exported},\n`,
  );
}

/** better-auth's paths that issue a magic link and that spend a code or a link. */
export const SIGN_IN_SECRET_PATHS = {
  linkIssued: "/sign-in/magic-link",
  codeSpent: "/sign-in/email-otp",
  linkSpent: "/magic-link/verify",
} as const;

/** The verification identifier prefixes the plugin reads and writes. */
export const SIGN_IN_SECRET_IDENTIFIERS = {
  // emailOTP's own key for an address's sign-in code
  // (better-auth email-otp/utils.mjs, toOTPIdentifier("sign-in", email)).
  code: "sign-in-otp-",
  links: "sign-in-links-",
} as const;

function spentPaths(revocation: SignInRevocation): string {
  const paths: string[] = [SIGN_IN_SECRET_PATHS.codeSpent];
  if (revocation === EMAIL_REVOKE_MODE.all) {
    paths.push(SIGN_IN_SECRET_PATHS.linkSpent);
  }
  return paths.map((path) => `"${path}"`).join(", ");
}

/** apps/backend/src/lib/auth-sign-in-secrets.ts for one revocation mode. */
export function signInSecretsSource(revocation: SignInRevocation): string {
  return `import type { AuthContext, BetterAuthPlugin } from "better-auth";
import { createAuthMiddleware } from "better-auth/api";

// better-auth spends only the code or link it is given, so the other one, and
// any earlier one still in the inbox, would stay valid until it expires. Each
// emailed link is remembered under its address, and signing in with a code or
// a link deletes the other sign-in codes and links that address holds.
const LINK_ISSUED = "${SIGN_IN_SECRET_PATHS.linkIssued}";
// The sign-ins that revoke the rest (auth.emailRevokeSibling).
const SECRET_SPENT: ReadonlySet<string> = new Set([${spentPaths(revocation)}]);
// emailOTP keeps an address's sign-in code under this identifier.
const SIGN_IN_CODE = "${SIGN_IN_SECRET_IDENTIFIERS.code}";
const ISSUED_LINKS = "${SIGN_IN_SECRET_IDENTIFIERS.links}";

type Verifications = AuthContext["internalAdapter"];

function linkEmail(value: string): string | null {
  try {
    const parsed: unknown = JSON.parse(value);
    if (typeof parsed !== "object" || parsed === null) return null;
    const email: unknown = Reflect.get(parsed, "email");
    return typeof email === "string" ? email.toLowerCase() : null;
  } catch {
    return null;
  }
}

function linkIds(value: string): string[] {
  const parsed: unknown = JSON.parse(value);
  if (!Array.isArray(parsed)) return [];
  return parsed.filter((id): id is string => typeof id === "string");
}

async function issuedLinks(
  store: Verifications,
  email: string,
): Promise<{ ids: string[]; expiresAt: Date } | null> {
  const row = await store.findVerificationValue(\`\${ISSUED_LINKS}\${email}\`);
  if (row === null || row.expiresAt < new Date()) return null;
  return { ids: linkIds(row.value), expiresAt: row.expiresAt };
}

async function rememberLink(
  store: Verifications,
  email: string,
  link: { identifier: string; expiresAt: Date },
): Promise<void> {
  const earlier = await issuedLinks(store, email);
  const ids = [...(earlier?.ids ?? []), link.identifier];
  const later = earlier !== null && earlier.expiresAt > link.expiresAt;
  const expiresAt = later ? earlier.expiresAt : link.expiresAt;
  const identifier = \`\${ISSUED_LINKS}\${email}\`;
  await store.deleteVerificationByIdentifier(identifier);
  await store.createVerificationValue({
    identifier,
    value: JSON.stringify(ids),
    expiresAt,
  });
}

async function revokeSignInSecrets(store: Verifications, email: string): Promise<void> {
  const address = email.toLowerCase();
  await store.deleteVerificationByIdentifier(\`\${SIGN_IN_CODE}\${address}\`);
  const links = await issuedLinks(store, address);
  for (const id of links?.ids ?? []) {
    await store.deleteVerificationByIdentifier(id);
  }
  await store.deleteVerificationByIdentifier(\`\${ISSUED_LINKS}\${address}\`);
}

const signInSecrets = {
  id: "sign-in-secrets",
  init: () => ({
    options: {
      databaseHooks: {
        verification: {
          create: {
            after: async (row, context) => {
              if (context?.path !== LINK_ISSUED) return;
              const email = linkEmail(row.value);
              if (email === null) return;
              await rememberLink(context.context.internalAdapter, email, row);
            },
          },
        },
      },
    },
  }),
  hooks: {
    after: [
      {
        matcher: (context) => SECRET_SPENT.has(context.path ?? ""),
        handler: createAuthMiddleware(async (ctx) => {
          const email = ctx.context.newSession?.user.email;
          if (email === undefined) return;
          try {
            await revokeSignInSecrets(ctx.context.internalAdapter, email);
          } catch (error) {
            ctx.context.logger.error("could not revoke the other sign-in codes and links", error);
          }
        }),
      },
    ],
  },
} satisfies BetterAuthPlugin;

export const ${AUTH_SIGN_IN_SECRETS_FILE.exported} = [signInSecrets] as const;
`;
}

const REVOCATIONS: readonly SignInRevocation[] = [
  EMAIL_REVOKE_MODE.all,
  EMAIL_REVOKE_MODE.code,
];

/** Wholly anbase's; the project's own plugins live in the extension file. */
export async function writeSignInSecrets(
  ctx: Ctx,
  revocation: SignInRevocation | null,
): Promise<void> {
  if (revocation === null) {
    await retireSignInSecrets(ctx);
    return;
  }
  await ctx.write(AUTH_SIGN_IN_SECRETS_PATH, signInSecretsSource(revocation), {
    overwrite: true,
  });
}

async function authStillSpreads(ctx: Ctx): Promise<boolean> {
  if (!(await ctx.exists(AUTH_CONFIG_PATH))) return false;
  const auth = await ctx.read(AUTH_CONFIG_PATH);
  return auth.includes(AUTH_SIGN_IN_SECRETS_FILE.exported);
}

/** Turned off, the file goes once auth.ts stops spreading it, as the passkey file does. */
async function retireSignInSecrets(ctx: Ctx): Promise<void> {
  if (!(await ctx.exists(AUTH_SIGN_IN_SECRETS_PATH))) return;
  if (await authStillSpreads(ctx)) {
    warn(
      ctx,
      MODULE_WARNING_CODE.FILE_IN_USE,
      `${AUTH_CONFIG_PATH} still spreads ${AUTH_SIGN_IN_SECRETS_FILE.exported}, so ${AUTH_SIGN_IN_SECRETS_PATH} was kept; run ${upgradeApplyLine(AUTH_MODULE_ID)} to turn it off.`,
      `Run ${upgradeApplyLine(AUTH_MODULE_ID)} to turn it off.`,
    );
    return;
  }
  await retire(
    ctx,
    AUTH_SIGN_IN_SECRETS_PATH,
    {
      recorded: () => REVOCATIONS.map(signInSecretsSource),
      fromFile: () => REVOCATIONS.map(signInSecretsSource),
    },
    "auth.emailRevokeSibling is off, so nothing imports it",
  );
}
