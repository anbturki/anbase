import { sharedConfigSpecifier } from "../paths";
import { includeIf } from "./source";

export const EMAIL_PACKAGE = "@anbase/email";

const RENDERED_EMAIL_TYPE = "RenderedEmail";
const RENDERED_EMAIL_IMPORT = `import type { ${RENDERED_EMAIL_TYPE} } from "${EMAIL_PACKAGE}";\n`;

// The one copy of the message a lone code (email verification, a password
// reset) goes out with, wherever emailOTP is configured.
const VERIFICATION_CODE_SUBJECT = "Your verification code";
const VERIFICATION_CODE_HTML = `<p>Your code is <strong>\${otp}</strong>.</p>`;

/** emailOTP's `sendVerificationOTP` callback, its first line indented by `indent` spaces. */
export function sendVerificationCodeSource(indent: number): string {
  const pad = " ".repeat(indent);
  return `${pad}sendVerificationOTP: async ({ email, otp }) =>
${pad}  sendAuthEmail(
${pad}    email,
${pad}    "${VERIFICATION_CODE_SUBJECT}",
${pad}    \`${VERIFICATION_CODE_HTML}\`,
${pad}  ),
`;
}

/** The rendered messages auth sends; the stub logs the kind, never the subject a code may be in. */
export const AUTH_EMAIL_KINDS = ["sign-in", "invitation"] as const;
export type AuthEmailKind = (typeof AUTH_EMAIL_KINDS)[number];
export const AUTH_EMAIL_KIND = {
  signIn: "sign-in",
  invitation: "invitation",
} as const satisfies Record<string, AuthEmailKind>;

const KIND_SET = `
export const AUTH_EMAIL_KINDS = [${AUTH_EMAIL_KINDS.map((kind) => `"${kind}"`).join(", ")}] as const;
export type AuthEmailKind = (typeof AUTH_EMAIL_KINDS)[number];
export const AUTH_EMAIL_KIND = {
${Object.entries(AUTH_EMAIL_KIND)
  .map(([key, kind]) => `  ${key}: "${kind}",\n`)
  .join("")}} as const satisfies Record<string, AuthEmailKind>;
`;

const DELIVER_STUB = `${KIND_SET}
export async function deliverAuthEmail(
  kind: AuthEmailKind,
  _to: string,
  _message: ${RENDERED_EMAIL_TYPE},
): Promise<void> {
  logger.warn(
    { kind, transport: "none" },
    "auth email not sent: no transport wired; run anbase add email",
  );
}
`;

const DELIVER_REAL = `${KIND_SET}
export async function deliverAuthEmail(
  _kind: AuthEmailKind,
  to: string,
  message: ${RENDERED_EMAIL_TYPE},
): Promise<void> {
  await email.send({ to, ...message });
}
`;

// The OTP/magic-link callbacks in auth.ts always import this file - never a
// hasEmail branch inlined into auth.ts itself. auth.ts is user-customizable
// (writeUnlessCustomised skips a rewrite the moment it differs from the last
// generated version), so a sibling hook that fired when `email` showed up
// later would silently no-op instead of wiring anything. This small,
// wholly-owned file is safe to overwrite instead.
export function authEmailStub(scope: string, rendered: boolean): string {
  return `${includeIf(rendered, RENDERED_EMAIL_IMPORT)}import { createLogger } from "@anbase/logger";
import { config } from "${sharedConfigSpecifier(scope)}";

const logger = createLogger({ name: "auth-email", level: config.log.level });

export async function sendAuthEmail(
  _to: string,
  subject: string,
  _html: string,
): Promise<void> {
  logger.warn(
    { subject, transport: "none" },
    "auth email not sent: no transport wired; run anbase add email",
  );
}
${includeIf(rendered, DELIVER_STUB)}`;
}

export function authEmailReal(rendered: boolean): string {
  return `${includeIf(rendered, RENDERED_EMAIL_IMPORT)}import { email } from "./email";

export async function sendAuthEmail(
  to: string,
  subject: string,
  html: string,
): Promise<void> {
  await email.send({ to, subject, html });
}
${includeIf(rendered, DELIVER_REAL)}`;
}
