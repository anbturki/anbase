import { randomBytes } from "node:crypto";
import type { Manifest } from "@anbase/scaffold";
import {
  BETTER_AUTH_SECRET_ENV,
  GOOGLE_CLIENT_ID_ENV,
  GOOGLE_CLIENT_SECRET_ENV,
} from "../modules/auth/env";
import { AUTH_MODULE_ID } from "../modules/auth/files";
import { AUTH_METHOD, enabledMethods } from "../modules/auth/methods";
import {
  CLOUDFLARE_ACCOUNT_ID_ENV,
  CLOUDFLARE_EMAIL_API_TOKEN_ENV,
  EMAIL_FROM_ADDRESS_ENV,
  EMAIL_FROM_NAME_ENV,
  EMAIL_PROVIDER,
  EMAIL_PROVIDER_ENV,
} from "../modules/email/env";
import { EMAIL_MODULE_ID } from "../modules/email/module-id";
import { CREDENTIAL_PROVIDER, type CredentialProvider } from "./credentials";
import type { EnvFile } from "./env-file";

export interface SetupInput {
  readonly key: string;
  readonly message: string;
  /** Masked when typed, and never taken from a flag, which shell history keeps. */
  readonly secret: boolean;
  /** Enter skips it even when the rest of its group is given. */
  readonly optional?: boolean;
  readonly format?: { readonly pattern: RegExp; readonly name: string };
}

/** Optional values that only work together: skipping `lead` skips them all. */
export interface SetupGroup {
  readonly title: string;
  /** Who checks the values; unset when nothing in them is a credential. */
  readonly provider?: CredentialProvider;
  readonly lead: SetupInput;
  readonly rest: readonly SetupInput[];
  /** Values that turn the feature on, written with the group. */
  readonly enables?: Readonly<Record<string, string>>;
  applies(manifest: Manifest, env: EnvFile): boolean;
}

/** A value setup generates when nothing gives one. */
export interface SetupSecret {
  readonly key: string;
  generate(): string;
  applies(manifest: Manifest): boolean;
}

export function isApplied(manifest: Manifest, module: string): boolean {
  return manifest.modules[module] !== undefined;
}

const SECRET_BYTES = 32;

export const SETUP_SECRETS: readonly SetupSecret[] = [
  {
    key: BETTER_AUTH_SECRET_ENV,
    generate: () => randomBytes(SECRET_BYTES).toString("hex"),
    applies: (manifest) => isApplied(manifest, AUTH_MODULE_ID),
  },
];

const GOOGLE: SetupGroup = {
  title: "Google sign-in",
  provider: CREDENTIAL_PROVIDER.google,
  lead: {
    key: GOOGLE_CLIENT_ID_ENV,
    message: "Google client ID, for Google sign-in (Enter to skip)",
    secret: false,
  },
  rest: [
    {
      key: GOOGLE_CLIENT_SECRET_ENV,
      message: "Google client secret",
      secret: true,
    },
  ],
  applies(manifest) {
    const auth = manifest.modules[AUTH_MODULE_ID];
    if (auth === undefined) return false;
    return enabledMethods(auth.answers ?? {}).has(AUTH_METHOD.google);
  },
};

const FROM_ADDRESS: SetupInput = {
  key: EMAIL_FROM_ADDRESS_ENV,
  message:
    "Address to send mail from, through Cloudflare (Enter to only log mail)",
  secret: false,
  format: { pattern: /^[^\s@]+@[^\s@]+\.[^\s@]+$/, name: "an email address" },
};

const FROM_NAME: SetupInput = {
  key: EMAIL_FROM_NAME_ENV,
  message: "Name shown beside that address (Enter to skip)",
  secret: false,
  optional: true,
};

function sendsThroughBinding(env: EnvFile): boolean {
  return env.get(EMAIL_PROVIDER_ENV) === EMAIL_PROVIDER.cloudflareBinding;
}

const EMAIL: SetupGroup = {
  title: "Mail through Cloudflare",
  provider: CREDENTIAL_PROVIDER.cloudflare,
  lead: FROM_ADDRESS,
  rest: [
    {
      key: CLOUDFLARE_ACCOUNT_ID_ENV,
      message: "Cloudflare account ID",
      secret: false,
      format: { pattern: /^[0-9a-f]{32}$/i, name: "32 hexadecimal characters" },
    },
    {
      key: CLOUDFLARE_EMAIL_API_TOKEN_ENV,
      message: "Cloudflare API token that may send email",
      secret: true,
    },
    FROM_NAME,
  ],
  enables: { [EMAIL_PROVIDER_ENV]: EMAIL_PROVIDER.cloudflare },
  applies: (manifest, env) =>
    isApplied(manifest, EMAIL_MODULE_ID) && !sendsThroughBinding(env),
};

/** The Worker's binding sends without an account ID or token. */
const EMAIL_BINDING: SetupGroup = {
  title: "Mail through the Worker's binding",
  lead: {
    ...FROM_ADDRESS,
    message: "Address to send mail from (Enter to skip)",
  },
  rest: [FROM_NAME],
  applies: (manifest, env) =>
    isApplied(manifest, EMAIL_MODULE_ID) && sendsThroughBinding(env),
};

export const SETUP_GROUPS: readonly SetupGroup[] = [
  GOOGLE,
  EMAIL,
  EMAIL_BINDING,
];

export function groupInputs(group: SetupGroup): readonly SetupInput[] {
  return [group.lead, ...group.rest];
}
