import type { AnswerSpecs } from "../../answers";
import { AUTH_DEFAULTS } from "./defaults";
import {
  PASSKEY_ATTACHMENTS,
  PASSKEY_USER_VERIFICATIONS,
  type PasskeyAttachment,
  type PasskeyUserVerification,
} from "./sets";

export interface PasskeyAnswers {
  passkey?: boolean;
  passkeyRpName?: string;
  passkeyUserVerification?: PasskeyUserVerification;
  passkeyAttachment?: PasskeyAttachment;
  passkeyRequireVerifiedEmail?: boolean;
}

export interface PasskeyPlan {
  readonly rpName: string;
  readonly userVerification: PasskeyUserVerification;
  readonly attachment: PasskeyAttachment;
  readonly requireVerifiedEmail: boolean;
}

// Written into a string literal through JSON.stringify, so only control
// characters are refused; WebAuthn clients may truncate an rp.name past 64
// bytes (Level 3 section 6.4.1).
const RP_NAME_MAX = 64;
const RP_NAME = new RegExp(`^[^\\p{Cc}]{0,${RP_NAME_MAX}}$`, "u");

export const PASSKEY_ANSWER_SPECS: AnswerSpecs = {
  passkey: {
    kind: "boolean",
    description: `Adds passkey sign-in (@better-auth/passkey): a signed-in user with a verified email adds passkeys and signs in with them later, with autofill where the browser supports it. A passkey never creates an account, so auth.signUp still decides who joins. The relying party is the web app: its origins are TRUSTED_ORIGINS and its ID their host name, or AUTH_PASSKEY_RP_ID (default: ${AUTH_DEFAULTS.passkey}).`,
    default: AUTH_DEFAULTS.passkey,
  },
  passkeyRpName: {
    kind: "text",
    pattern: RP_NAME,
    format: `up to ${RP_NAME_MAX} characters`,
    description:
      "The name the browser shows when it asks the user to create or use a passkey (default: empty, the app name).",
    default: AUTH_DEFAULTS.passkeyRpName,
  },
  passkeyUserVerification: {
    kind: "choice",
    values: PASSKEY_USER_VERIFICATIONS,
    description: `WebAuthn userVerification: preferred asks for the device's face, fingerprint or PIN where it has one; required also refuses a passkey answer the device did not verify, so a security key without a PIN cannot sign in (default: ${AUTH_DEFAULTS.passkeyUserVerification}).`,
    default: AUTH_DEFAULTS.passkeyUserVerification,
  },
  passkeyAttachment: {
    kind: "choice",
    values: PASSKEY_ATTACHMENTS,
    description: `A hint to the browser for which authenticator should hold a new passkey: any, platform (this device's own) or cross-platform (a phone or a security key); the server does not check it (default: ${AUTH_DEFAULTS.passkeyAttachment}).`,
    default: AUTH_DEFAULTS.passkeyAttachment,
  },
  passkeyRequireVerifiedEmail: {
    kind: "boolean",
    description: `Adds a passkey only for a user whose email address is verified. false lets a signed-in user with an unproven address add one, which is only safe when nothing creates a session for an unproven address: with the password method, someone can sign up as another person's address, add a passkey, and keep signing in with it after the owner proves the address by code or link and resets the password (default: ${AUTH_DEFAULTS.passkeyRequireVerifiedEmail}).`,
    default: AUTH_DEFAULTS.passkeyRequireVerifiedEmail,
  },
};

function isOneOf<T extends string>(
  values: readonly T[],
  value: unknown,
): value is T {
  return values.some((candidate) => candidate === value);
}

function choice<T extends string>(
  key: string,
  values: readonly T[],
  value: unknown,
): T {
  if (isOneOf(values, value)) return value;
  throw new Error(
    `auth: ${key} must be one of ${values.join(", ")}, not ${String(value)}.`,
  );
}

function flag(key: string, value: unknown): boolean {
  if (typeof value === "boolean") return value;
  throw new Error(`auth: ${key} must be true or false, not ${String(value)}.`);
}

function rpName(value: unknown, appName: string): string {
  const name = value ?? AUTH_DEFAULTS.passkeyRpName;
  if (typeof name !== "string" || !RP_NAME.test(name)) {
    throw new Error(
      `auth: passkeyRpName takes up to ${RP_NAME_MAX} characters with no control characters, not ${JSON.stringify(name)}.`,
    );
  }
  return name === "" ? appName : name;
}

/** The passkey answers as a manifest holds them: any value, checked on resolve. */
export type RecordedPasskeyAnswers = {
  readonly [K in keyof PasskeyAnswers]?: unknown;
};

/** Null while passkeys are off; answers come back untyped from the manifest, so each is checked. */
export function resolvePasskey(
  answers: RecordedPasskeyAnswers,
  appName: string,
): PasskeyPlan | null {
  if (!flag("passkey", answers.passkey ?? AUTH_DEFAULTS.passkey)) return null;
  return {
    rpName: rpName(answers.passkeyRpName, appName),
    userVerification: choice(
      "passkeyUserVerification",
      PASSKEY_USER_VERIFICATIONS,
      answers.passkeyUserVerification ?? AUTH_DEFAULTS.passkeyUserVerification,
    ),
    attachment: choice(
      "passkeyAttachment",
      PASSKEY_ATTACHMENTS,
      answers.passkeyAttachment ?? AUTH_DEFAULTS.passkeyAttachment,
    ),
    requireVerifiedEmail: flag(
      "passkeyRequireVerifiedEmail",
      answers.passkeyRequireVerifiedEmail ??
        AUTH_DEFAULTS.passkeyRequireVerifiedEmail,
    ),
  };
}
