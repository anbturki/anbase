import {
  type AfterHook,
  type BeforeHook,
  defineExtensionPoints,
  type ErrorHook,
  type ExtensionPlugin,
  type Extensions,
  type HooksOf,
  hookPoints,
  type Override,
  type OverridesOf,
  overridePoints,
} from "@anbase/extend";
import type { SendEmailInput, SendEmailResult } from "./email-port";

export const EMAIL_OPERATIONS = ["send"] as const;
export type EmailOperation = (typeof EMAIL_OPERATIONS)[number];
export const EMAIL_OPERATION = {
  send: "send",
} as const satisfies Record<EmailOperation, EmailOperation>;

export interface EmailHookContext {
  /**
   * The provider that selected the adapter: a built-in one (`EmailProvider`)
   * or a project adapter's name; null for a port passed in without one.
   */
  readonly provider: string | null;
}

export interface EmailHookSignatures {
  beforeSend: BeforeHook<SendEmailInput, EmailHookContext>;
  afterSend: AfterHook<SendEmailInput, SendEmailResult, EmailHookContext>;
  onError: ErrorHook<EmailOperation, EmailHookContext>;
}

export interface EmailOverrideSignatures {
  send: Override<SendEmailInput, SendEmailResult>;
}

export const EMAIL_HOOK_POINTS = hookPoints<EmailHookSignatures>()([
  "beforeSend",
  "afterSend",
  "onError",
]);
export type EmailHookPoint = (typeof EMAIL_HOOK_POINTS)[number];

export const EMAIL_OVERRIDE_POINTS = overridePoints<EmailOverrideSignatures>()([
  "send",
]);
export type EmailOverridePoint = (typeof EMAIL_OVERRIDE_POINTS)[number];

export type EmailHooks = HooksOf<EmailHookSignatures>;
export type EmailOverrides = OverridesOf<EmailOverrideSignatures>;
export type EmailPlugin = ExtensionPlugin<EmailHooks, EmailOverrides>;
export type EmailExtensions = Extensions<EmailHooks, EmailOverrides>;

/** A project extension's `adapters` (see `EmailProjectExtension`), passed through untouched. */
export const EMAIL_EXTENSION_EXTRA_KEYS = ["adapters"] as const;

export const EMAIL_EXTENSION_POINTS = defineExtensionPoints({
  package: "@anbase/email",
  options: {
    defaults: [
      "CLOUDFLARE_EMAIL_DEFAULTS",
      "EMAIL_IDEMPOTENCY_DEFAULTS",
      "EMAIL_RENDER_DEFAULTS",
      "MEMORY_IDEMPOTENCY_STORE_DEFAULTS",
      "SIGN_IN_EMAIL_DEFAULTS",
    ],
  },
  adapters: {
    ports: [
      {
        port: "EmailPort",
        registry: "EMAIL_PROVIDERS",
        factory: "createEmailPort",
      },
      { port: "EmailIdempotencyStore", factory: "withEmailIdempotency" },
    ],
  },
  hooks: {
    operations: EMAIL_OPERATIONS,
    points: EMAIL_HOOK_POINTS,
    entry: "extendEmailPort",
  },
  overrides: { points: EMAIL_OVERRIDE_POINTS, entry: "extendEmailPort" },
  plugins: { entry: "extendEmailPort" },
  legacy: [
    {
      option: "onRecordError",
      entry: "withEmailIdempotency",
      rung: "overrides",
    },
  ],
});
