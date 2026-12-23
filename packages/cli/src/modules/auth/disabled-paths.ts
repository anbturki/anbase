import { AUTH_METHOD, type EnabledMethods } from "./methods";

// better-auth's email and password routes (api/routes: sign-in, sign-up,
// password). With password sign-in left out they answer 400; listed in
// disabledPaths the router answers 404 before any handler runs (api/index.mjs).
// /reset-password/:token needs no entry: disabledPaths matches whole paths,
// and without request-password-reset no token is ever issued.
const PASSWORD_PATHS = [
  "/sign-in/email",
  "/sign-up/email",
  "/request-password-reset",
  "/reset-password",
  "/verify-password",
  "/change-password",
] as const;

// emailOTP's reset endpoints store a password without checking
// emailAndPassword.enabled (better-auth 1.7.5 plugins/email-otp/routes.mjs),
// so a passwordless app would still write account.password - a core column
// better-auth always generates and cannot omit.
const EMAIL_OTP_PASSWORD_PATHS = [
  "/email-otp/request-password-reset",
  "/forget-password/email-otp",
  "/email-otp/reset-password",
] as const;

// With the code and link in one message, the magic-link endpoint is the one
// way to ask for a sign-in code, so every sign-in email carries both.
const COMBINED_EMAIL_PATHS = ["/email-otp/send-verification-otp"] as const;

function passwordPaths(methods: EnabledMethods): readonly string[] {
  if (methods.has(AUTH_METHOD.password)) return [];
  if (!methods.has(AUTH_METHOD.emailCode)) return PASSWORD_PATHS;
  return [...PASSWORD_PATHS, ...EMAIL_OTP_PASSWORD_PATHS];
}

/** The paths the generated auth.ts lists in `disabledPaths`. */
export function disabledPaths(
  methods: EnabledMethods,
  combinedEmail: boolean,
): string[] {
  const combined = combinedEmail ? COMBINED_EMAIL_PATHS : [];
  return [...passwordPaths(methods), ...combined];
}

/**
 * The generated `disabledPaths` field of auth.ts, or nothing when no path is
 * disabled; `spreads` names lists another generated file exports.
 */
export function disabledPathsField(
  methods: EnabledMethods,
  combinedEmail: boolean,
  spreads: readonly string[] = [],
): string {
  const paths = disabledPaths(methods, combinedEmail);
  if (!paths.length && !spreads.length) return "";
  if (!paths.length) {
    const inline = spreads.map((name) => `...${name}`).join(", ");
    return `  disabledPaths: [${inline}],\n`;
  }
  const lines = paths.map((path) => `    "${path}",\n`).join("");
  const spreadLines = spreads.map((name) => `    ...${name},\n`).join("");
  return `  disabledPaths: [\n${lines}${spreadLines}  ],\n`;
}
