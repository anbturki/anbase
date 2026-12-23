import {
  AUTH_EXTENSION_FILE,
  AUTH_SERVER_TRUST_FILE,
  AUTH_SIGN_UP_FILE,
} from "./files";
import { PENDING_INVITATION_STATUS } from "./organization-endpoints";
import { AUTH_MODEL } from "./schema-models";
import { SIGN_UP_POLICY, type SignUpPolicy } from "./sets";
import { includeIf } from "./source";

/** better-auth's admin plugin creates users at this path (plugins/admin/routes.mjs). */
export const ADMIN_CREATE_USER_PATH = "/admin/create-user";

export type RestrictedSignUp = Exclude<
  SignUpPolicy,
  typeof SIGN_UP_POLICY.open
>;

export interface SignUpSourceOptions {
  readonly policy: RestrictedSignUp;
  /** The organization plugin's invitations exist, so a pending one admits its address. */
  readonly invitations: boolean;
  /** The password method is on: its self-service sign-up is turned off. */
  readonly password: boolean;
}

/** The refusal each policy answers with: a stable code a client branches on, and English copy. */
export const SIGN_UP_REFUSALS = {
  [SIGN_UP_POLICY.invite]: {
    code: "SIGN_UP_INVITE_ONLY",
    message: "Sign-up is by invitation only.",
  },
  [SIGN_UP_POLICY.closed]: {
    code: "SIGN_UP_CLOSED",
    message: "Sign-up is closed.",
  },
} as const satisfies Record<
  RestrictedSignUp,
  { code: string; message: string }
>;

/**
 * Wholly generated: a user is created outside a request only inside
 * asTrustedServer, never because a call simply has no endpoint context.
 */
export function serverTrustSource(): string {
  return `import { AsyncLocalStorage } from "node:async_hooks";

const trusted = new AsyncLocalStorage<true>();

/**
 * Runs \`work\` as trusted server code: a seed script or an operator command
 * may create users inside it whatever auth.signUp allows. Never call it with
 * input from a request.
 */
export function ${AUTH_SERVER_TRUST_FILE.run}<T>(work: () => Promise<T>): Promise<T> {
  return trusted.run(true, work);
}

export function ${AUTH_SERVER_TRUST_FILE.check}(): boolean {
  return trusted.getStore() === true;
}
`;
}

const INVITATION_CHECK = `
const INVITATION_MODEL = "${AUTH_MODEL.invitation}";
const PENDING_INVITATION = "${PENDING_INVITATION_STATUS}";

interface InvitationRow {
  readonly expiresAt: Date | string;
}

async function hasPendingInvitation(
  context: GenericEndpointContext | null,
  email: string,
): Promise<boolean> {
  if (!context) return false;
  const invitations = await context.context.adapter.findMany<InvitationRow>({
    model: INVITATION_MODEL,
    where: [
      { field: "email", value: email },
      { field: "status", value: PENDING_INVITATION },
    ],
  });
  const now = Date.now();
  return invitations.some((invitation) => new Date(invitation.expiresAt).getTime() > now);
}
`;

function inviteCheck(invitations: boolean): string {
  const invited = includeIf(
    invitations,
    "  if (await hasPendingInvitation(context, email)) return true;\n",
  );
  return `${includeIf(invitations, INVITATION_CHECK)}
const extension: ${AUTH_EXTENSION_FILE.type} = ${AUTH_EXTENSION_FILE.exported};

async function mayJoin(
  context: GenericEndpointContext | null,
  email: string,
): Promise<boolean> {
${invited}  return (await extension.allowSignUp?.(email)) === true;
}
`;
}

// The admin endpoint checks the caller's permission before it creates the
// user; a call there without a session is server code, which needs
// asTrustedServer like any other.
const ADMIN_CHECK = `
async function adminCreatesUser(context: GenericEndpointContext | null): Promise<boolean> {
  if (!context || context.path !== ADMIN_CREATE_USER_PATH) return false;
  return (await getSessionFromCtx(context)) !== null;
}
`;

// Only a proven address counts: codes and links create their user verified,
// while a social provider passes on its own email_verified, which can be
// false (oauth2/link-account.mjs), and an unproven address must not claim
// an invitation or satisfy allowSignUp.
const INVITE_ADMITS = `              const proven = user.emailVerified === true;
              if (proven && (await mayJoin(context, user.email.toLowerCase()))) return;
`;

// Self-service password sign-up never proves the address it is given, so
// anyone could claim an invited or allowed one and set its password before
// its owner (api/routes/sign-up.mjs honours disableSignUp). Existing users
// keep signing in with a password; new ones join by code, link or Google.
const PASSWORD_SIGN_UP_OFF =
  "      emailAndPassword: { enabled: true, disableSignUp: true },\n";

function imports(options: SignUpSourceOptions): string {
  const invite = options.policy === SIGN_UP_POLICY.invite;
  const extensionImport = `import { type ${AUTH_EXTENSION_FILE.type}, ${AUTH_EXTENSION_FILE.exported} } from "./${AUTH_EXTENSION_FILE.file}";\n`;
  return `import { APIError, type BetterAuthPlugin, type GenericEndpointContext } from "better-auth";
import { getSessionFromCtx } from "better-auth/api";
${includeIf(invite, extensionImport)}import { ${AUTH_SERVER_TRUST_FILE.check} } from "./${AUTH_SERVER_TRUST_FILE.file}";
`;
}

function pluginSource(options: SignUpSourceOptions): string {
  const invite = options.policy === SIGN_UP_POLICY.invite;
  const params = invite ? "user, context" : "_user, context";
  return `const signUpPolicy = {
  id: "sign-up-policy",
  init: () => ({
    options: {
${includeIf(options.password, PASSWORD_SIGN_UP_OFF)}      databaseHooks: {
        user: {
          create: {
            before: async (${params}) => {
              if (${AUTH_SERVER_TRUST_FILE.check}()) return;
              if (await adminCreatesUser(context)) return;
${includeIf(invite, INVITE_ADMITS)}              throw new APIError("FORBIDDEN", SIGN_UP_REFUSED);
            },
          },
        },
      },
    },
  }),
} satisfies BetterAuthPlugin;
`;
}

/**
 * Every sign-in method creates its user through the adapter's create hook, so
 * one database hook polices them all: password, code, link and social.
 * Anything not positively allowed is refused.
 */
export function signUpSource(options: SignUpSourceOptions): string {
  const invite = options.policy === SIGN_UP_POLICY.invite;
  const refusal = SIGN_UP_REFUSALS[options.policy];
  return `${imports(options)}
// anbase regenerates this file from auth.signUp; your own rules go in the
// auth extension file (allowSignUp).
const ADMIN_CREATE_USER_PATH = "${ADMIN_CREATE_USER_PATH}";

const SIGN_UP_REFUSED = {
  code: "${refusal.code}",
  message: "${refusal.message}",
} as const;
${ADMIN_CHECK}${includeIf(invite, inviteCheck(options.invitations))}
${pluginSource(options)}
export const ${AUTH_SIGN_UP_FILE.exported} = [signUpPolicy] as const;
`;
}

/** Every source this file could have been generated as, for retiring an unedited one. */
export function signUpCandidates(): string[] {
  const policies: readonly RestrictedSignUp[] = [
    SIGN_UP_POLICY.invite,
    SIGN_UP_POLICY.closed,
  ];
  const flags = [false, true] as const;
  return policies.flatMap((policy) =>
    flags.flatMap((invitations) =>
      flags.map((password) => signUpSource({ policy, invitations, password })),
    ),
  );
}
