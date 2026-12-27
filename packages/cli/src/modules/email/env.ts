import type { EnvVar } from "@anbase/scaffold";

/**
 * `@anbase/email`'s provider ids the generated file selects between. Written
 * out, not imported: the CLI may bundle only data-only `@anbase/*` subpaths
 * (`BUNDLED_ANBASE_SPECIFIERS`), and the email root loads pino. The
 * generated switch is typed against `EmailConfig`, so a drifted id fails
 * the runtime test's `tsc` over the rendered file.
 */
export const EMAIL_PROVIDER = {
  logging: "logging",
  cloudflare: "cloudflare",
  cloudflareBinding: "cloudflare-binding",
} as const;

export const EMAIL_DEFAULTS = {
  provider: EMAIL_PROVIDER.logging,
} as const;

export const EMAIL_PROVIDER_ENV = "EMAIL_PROVIDER";
export const EMAIL_FROM_ADDRESS_ENV = "EMAIL_FROM_ADDRESS";
export const EMAIL_FROM_NAME_ENV = "EMAIL_FROM_NAME";
export const CLOUDFLARE_ACCOUNT_ID_ENV = "CLOUDFLARE_ACCOUNT_ID";
export const CLOUDFLARE_EMAIL_API_TOKEN_ENV = "CLOUDFLARE_EMAIL_API_TOKEN";

export const EMAIL_ENV: Record<string, EnvVar> = {
  [EMAIL_PROVIDER_ENV]: {
    description: `${EMAIL_PROVIDER.cloudflare} to deliver through the REST API, ${EMAIL_PROVIDER.cloudflareBinding} through the backend Worker's send_email binding, ${EMAIL_PROVIDER.logging} to only record the send`,
    value: EMAIL_DEFAULTS.provider,
  },
  [EMAIL_FROM_ADDRESS_ENV]: {
    description: "Address transactional mail is sent from",
    value: "",
  },
  [EMAIL_FROM_NAME_ENV]: {
    description: "Display name shown beside the from address",
    value: "",
  },
  [CLOUDFLARE_ACCOUNT_ID_ENV]: {
    description: "Cloudflare account id owning the sending domain",
    value: "",
  },
  [CLOUDFLARE_EMAIL_API_TOKEN_ENV]: {
    description: "API token permitted to send through Email Service",
    value: "",
  },
  EMAIL_TIMEOUT_MS: {
    description:
      "Milliseconds a REST send may wait for Cloudflare; blank uses @anbase/email's default",
    value: "",
  },
};

export const EMAIL_KEYS: readonly string[] = Object.keys(EMAIL_ENV);
