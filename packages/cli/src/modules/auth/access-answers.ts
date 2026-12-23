import type { ProjectView } from "@anbase/scaffold";
import type { AnswerSpecs } from "../../answers";
import { CLOUDFLARE_WORKERS_MODULE_ID } from "../workers/module-id";
import { AUTH_DEFAULTS } from "./defaults";
import { AUTH_METHOD, type EnabledMethods } from "./methods";
import { type PasskeyAnswers, resolvePasskey } from "./passkey-answers";
import {
  SENT_LINK_TRANSPORT,
  SENT_LINK_TRANSPORTS,
  type SentLinkTransport,
  SIGN_UP_POLICIES,
  SIGN_UP_POLICY,
  type SignUpPolicy,
} from "./sets";

export interface AccessAnswers {
  sentLinkTransport?: SentLinkTransport;
  signUp?: SignUpPolicy;
  admin?: boolean;
}

/** Derived, so it records nothing: adding cloudflare-workers later moves it. */
const DEFAULT_TRANSPORT = {
  node: SENT_LINK_TRANSPORT.nodeHttp,
  workers: SENT_LINK_TRANSPORT.fetch,
} as const satisfies Record<string, SentLinkTransport>;

export const ACCESS_ANSWER_SPECS: AnswerSpecs = {
  sentLinkTransport: {
    kind: "choice",
    values: SENT_LINK_TRANSPORTS,
    description: `How the web app forwards a published auth link to the api: node-http keeps a browser navigation's sec-fetch-mode, which Node's fetch rewrites to cors (better-auth then answers JSON instead of redirecting); fetch uses the runtime's global fetch; service-binding reaches the api over cloudflare-workers.apiBinding on Workers (node-http under next dev) (default: ${DEFAULT_TRANSPORT.workers} with cloudflare-workers applied, else ${DEFAULT_TRANSPORT.node}).`,
  },
  signUp: {
    kind: "choice",
    values: SIGN_UP_POLICIES,
    description: `Who may create an account, by any sign-in method: open, anyone; invite, an address with a pending organization invitation or one the auth extension file's allowSignUp accepts; closed, nobody but an admin creating the user (default: ${AUTH_DEFAULTS.signUp}).`,
    default: AUTH_DEFAULTS.signUp,
  },
  admin: {
    kind: "boolean",
    description: `Adds better-auth's admin plugin (user roles, ban, impersonation, admin-only user management), an adminGuard for the project's own routes and a bun run auth:make-admin <email> script (default: ${AUTH_DEFAULTS.admin}).`,
    default: AUTH_DEFAULTS.admin,
  },
};

function isOneOf<T extends string>(
  values: readonly T[],
  value: unknown,
): value is T {
  return values.some((candidate) => candidate === value);
}

export function resolveSentLinkTransport(
  answers: AccessAnswers,
  project: Pick<ProjectView, "manifest">,
): SentLinkTransport {
  const onWorkers =
    project.manifest.modules[CLOUDFLARE_WORKERS_MODULE_ID] !== undefined;
  const fallback = onWorkers
    ? DEFAULT_TRANSPORT.workers
    : DEFAULT_TRANSPORT.node;
  const value = answers.sentLinkTransport ?? fallback;
  if (isOneOf(SENT_LINK_TRANSPORTS, value)) return value;
  throw new Error(
    `auth: sentLinkTransport must be one of ${SENT_LINK_TRANSPORTS.join(", ")}, not ${String(value)}.`,
  );
}

export function resolveSignUp(answers: AccessAnswers): SignUpPolicy {
  const value = answers.signUp ?? AUTH_DEFAULTS.signUp;
  if (isOneOf(SIGN_UP_POLICIES, value)) return value;
  throw new Error(
    `auth: signUp must be one of ${SIGN_UP_POLICIES.join(", ")}, not ${String(value)}.`,
  );
}

export function restrictsSignUp(answers: AccessAnswers): boolean {
  return resolveSignUp(answers) !== SIGN_UP_POLICY.open;
}

// Self-service password sign-up is off under a restricted policy, so
// invite with password alone would admit nobody but admins.
const SIGN_IN_PROVING_METHODS = [
  AUTH_METHOD.emailCode,
  AUTH_METHOD.emailLink,
  AUTH_METHOD.google,
] as const;

/** Refuses invite with no sign-in method that can create an account for an invited address. */
export function checkInviteMethods(
  answers: AccessAnswers,
  methods: EnabledMethods,
): void {
  if (resolveSignUp(answers) !== SIGN_UP_POLICY.invite) return;
  if (SIGN_IN_PROVING_METHODS.some((method) => methods.has(method))) return;
  throw new Error(
    "auth: signUp=invite turns off self-service password sign-up, and methods has no email code, email link or Google sign-in for an invited address to join with. Add one (--answer auth.methods=password,emailCode), or keep methods=password and create users with an admin (auth.admin=true, /admin/create-user).",
  );
}

export function resolveAdmin(answers: AccessAnswers): boolean {
  return answers.admin ?? AUTH_DEFAULTS.admin;
}

/** The admin plugin's user and session columns, or the passkey plugin's table, are in the schema. */
export function addsPluginSchema(
  answers: AccessAnswers & PasskeyAnswers,
  appName: string,
): boolean {
  return resolveAdmin(answers) || resolvePasskey(answers, appName) !== null;
}
