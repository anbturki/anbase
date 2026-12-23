import { PASSKEY_PACKAGE } from "./better-auth";
import { AUTH_PASSKEY_FILE } from "./files";
import type { PasskeyPlan } from "./passkey-answers";
import { includeIf } from "./source";

export const PASSKEY_CLIENT = "passkeyClient";

/** The AuthPort group's key, and how the generated port opens it. */
export const PASSKEY_PORT_GROUP = "passkey";
export const PASSKEY_PORT_GROUP_OPENING = `${PASSKEY_PORT_GROUP}: {`;

/** Keys of @anbase/auth-ui's PASSKEY_ERROR_CODES, which the generated port imports. */
export const PASSKEY_PORT_CODE_KEYS = {
  cancelled: "cancelled",
  aborted: "aborted",
} as const;

const AUTH_UI_CODES = "PASSKEY_ERROR_CODES";

/**
 * What @better-auth/passkey's client (1.7.6 client.mjs) and
 * @simplewebauthn/browser (identifyAuthenticationError,
 * identifyRegistrationError) answer when the user dismisses the prompt or it
 * times out (NotAllowedError), and when another ceremony aborts this one.
 */
export const PASSKEY_LIBRARY_CODES = {
  AUTH_CANCELLED: PASSKEY_PORT_CODE_KEYS.cancelled,
  ERROR_PASSTHROUGH_SEE_CAUSE_PROPERTY: PASSKEY_PORT_CODE_KEYS.cancelled,
  ERROR_CEREMONY_ABORTED: PASSKEY_PORT_CODE_KEYS.aborted,
} as const;

export function passkeyConfigImport(plan: PasskeyPlan | null): string {
  return includeIf(
    plan !== null,
    `import { ${AUTH_PASSKEY_FILE.exported} } from "./${AUTH_PASSKEY_FILE.file}";\n`,
  );
}

export function passkeyPluginSpread(plan: PasskeyPlan | null): string {
  return includeIf(plan !== null, `    ...${AUTH_PASSKEY_FILE.exported},\n`);
}

export function passkeyClientImport(plan: PasskeyPlan | null): string {
  return includeIf(
    plan !== null,
    `import { ${PASSKEY_CLIENT} } from "${PASSKEY_PACKAGE}/client";\n`,
  );
}

export function passkeyClientCalls(plan: PasskeyPlan | null): string[] {
  return plan === null ? [] : [PASSKEY_CLIENT];
}

const LIBRARY_CODE_ENTRIES = Object.entries(PASSKEY_LIBRARY_CODES)
  .map(([library, key]) => `  ${library}: ${AUTH_UI_CODES}.${key},\n`)
  .join("");

const PASSKEY_HELPERS = `
// The browser's own words for a dismissed prompt and for a ceremony another
// one aborted, as the codes the screens understand.
const PASSKEY_PORT_CODES: Readonly<Record<string, string>> = {
${LIBRARY_CODE_ENTRIES}};

function toPasskeyResult(res: {
  error: { message?: string; code?: string } | null;
}): { error: { message: string; code?: string } | null } {
  const result = toResult(res);
  const code = result.error?.code ?? "";
  if (!result.error || !Object.hasOwn(PASSKEY_PORT_CODES, code)) return result;
  return { error: { ...result.error, code: PASSKEY_PORT_CODES[code] } };
}

function toPasskeySummary(passkey: {
  id: string;
  name?: string | null;
  createdAt: Date | string;
  backedUp: boolean;
}): PasskeySummary {
  return {
    id: passkey.id,
    name: passkey.name ?? null,
    createdAt: new Date(passkey.createdAt),
    backedUp: passkey.backedUp,
  };
}
`;

const PASSKEY_GROUP_SOURCE = `  ${PASSKEY_PORT_GROUP_OPENING}
    signIn: async ({ autoFill }) =>
      toPasskeyResult(await authClient.signIn.passkey({ autoFill })),
    register: async ({ name }) =>
      toPasskeyResult(await authClient.passkey.addPasskey({ name })),
    list: async () => {
      const res = await authClient.passkey.listUserPasskeys();
      return {
        passkeys: (res.data ?? []).map(toPasskeySummary),
        error: toResult(res).error,
      };
    },
    remove: async ({ id }) =>
      toResult(await authClient.passkey.deletePasskey({ id })),
  },
`;

export function passkeyPortHelpers(plan: PasskeyPlan | null): string {
  return includeIf(plan !== null, PASSKEY_HELPERS);
}

export function passkeyPortGroup(plan: PasskeyPlan | null): string {
  return includeIf(plan !== null, PASSKEY_GROUP_SOURCE);
}

/** The @anbase/auth-ui types the generated port imports, in import order. */
/** The generated port's import from @anbase/auth-ui. */
export function authPortImport(
  organizations: boolean,
  plan: PasskeyPlan | null,
): string {
  if (plan === null) {
    const types = organizations
      ? "ActiveOrganizationState, AuthPort"
      : "AuthPort";
    return `import type { ${types} } from "@anbase/auth-ui";`;
  }
  const names: string[] = [];
  if (organizations) names.push("type ActiveOrganizationState");
  names.push("type AuthPort", AUTH_UI_CODES, "type PasskeySummary");
  return `import { ${names.join(", ")} } from "@anbase/auth-ui";`;
}
