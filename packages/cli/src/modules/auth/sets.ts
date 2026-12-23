/** The auth module's closed answer values, each with a map naming them. */

/**
 * What an organization key acts for: the organization itself, or the user
 * who made it within that organization (refused once they leave it).
 */
export const API_KEY_ORG_BINDINGS = ["organization", "member"] as const;
export type ApiKeyOrgBinding = (typeof API_KEY_ORG_BINDINGS)[number];
export const API_KEY_ORG_BINDING = {
  organization: "organization",
  member: "member",
} as const satisfies Record<ApiKeyOrgBinding, ApiKeyOrgBinding>;

/** Values better-auth takes for emailOTP's storeOTP and magicLink's storeToken. */
export const TOKEN_STORAGES = ["hashed", "plain"] as const;
export type TokenStorage = (typeof TOKEN_STORAGES)[number];
export const TOKEN_STORAGE = {
  hashed: "hashed",
  plain: "plain",
} as const satisfies Record<TokenStorage, TokenStorage>;

export const OTP_STORAGES = [
  TOKEN_STORAGE.hashed,
  "encrypted",
  TOKEN_STORAGE.plain,
] as const;
export type OtpStorage = (typeof OTP_STORAGES)[number];

export const RATE_LIMIT_MODES = ["always", "production", "off"] as const;
export type RateLimitMode = (typeof RATE_LIMIT_MODES)[number];
export const RATE_LIMIT_MODE = {
  always: "always",
  production: "production",
  off: "off",
} as const satisfies Record<RateLimitMode, RateLimitMode>;

/** better-auth's rateLimit.storage values that need nothing beyond the database. */
export const RATE_LIMIT_STORAGES = ["database", "memory"] as const;
export type RateLimitStorage = (typeof RATE_LIMIT_STORAGES)[number];
export const RATE_LIMIT_STORAGE = {
  database: "database",
  memory: "memory",
} as const satisfies Record<RateLimitStorage, RateLimitStorage>;

/** One message per email method, or one message carrying the code and the link. */
export const EMAIL_DELIVERIES = ["separate", "combined"] as const;
export type EmailDelivery = (typeof EMAIL_DELIVERIES)[number];
export const EMAIL_DELIVERY = {
  separate: "separate",
  combined: "combined",
} as const satisfies Record<EmailDelivery, EmailDelivery>;

/** Whether an emailed sign-in link opens a page the user must submit, or spends its token on the first GET. */
export const EMAIL_LINK_MODES = ["confirm", "direct"] as const;
export type EmailLinkMode = (typeof EMAIL_LINK_MODES)[number];
export const EMAIL_LINK_MODE = {
  confirm: "confirm",
  direct: "direct",
} as const satisfies Record<EmailLinkMode, EmailLinkMode>;

/**
 * Which sign-in does away with an address's other emailed codes and links:
 * any (all), only a code one (code; a mail scanner may spend a link), or none.
 */
export const EMAIL_REVOKE_MODES = ["all", "code", "off"] as const;
export type EmailRevokeMode = (typeof EMAIL_REVOKE_MODES)[number];
export const EMAIL_REVOKE_MODE = {
  all: "all",
  code: "code",
  off: "off",
} as const satisfies Record<EmailRevokeMode, EmailRevokeMode>;

/** The languages @anbase/email ships the sign-in and invitation messages in. */
export const EMAIL_LOCALES = ["en", "ar"] as const;
export type EmailLocale = (typeof EMAIL_LOCALES)[number];
export const EMAIL_LOCALE = {
  en: "en",
  ar: "ar",
} as const satisfies Record<EmailLocale, EmailLocale>;

/**
 * @anbase/email's `colorSchemes` option at emailDarkMode=false: the one text
 * both emitted and matched back, so the two stay the same literal.
 */
export const LIGHT_ONLY_COLOR_SCHEMES = 'colorSchemes: ["light"]';

export const SECURE_COOKIE_MODES = ["always", "production", "auto"] as const;
export type SecureCookieMode = (typeof SECURE_COOKIE_MODES)[number];
export const SECURE_COOKIE_MODE = {
  always: "always",
  production: "production",
  auto: "auto",
} as const satisfies Record<SecureCookieMode, SecureCookieMode>;

/**
 * How the web app's sent-link forwarder reaches the api. node:http sends a
 * browser navigation's sec-fetch-mode as it came; Node's global fetch
 * overwrites it with cors; a Worker reaches the api over a service binding.
 */
export const SENT_LINK_TRANSPORTS = [
  "node-http",
  "fetch",
  "service-binding",
] as const;
export type SentLinkTransport = (typeof SENT_LINK_TRANSPORTS)[number];
export const SENT_LINK_TRANSPORT = {
  nodeHttp: "node-http",
  fetch: "fetch",
  serviceBinding: "service-binding",
} as const satisfies Record<string, SentLinkTransport>;

/** Who may create an account: anyone, only invited or allowed addresses, or nobody but an admin. */
export const SIGN_UP_POLICIES = ["open", "invite", "closed"] as const;
export type SignUpPolicy = (typeof SIGN_UP_POLICIES)[number];
export const SIGN_UP_POLICY = {
  open: "open",
  invite: "invite",
  closed: "closed",
} as const satisfies Record<SignUpPolicy, SignUpPolicy>;

export const COOKIE_SAME_SITES = ["lax", "strict", "none"] as const;
export type CookieSameSite = (typeof COOKIE_SAME_SITES)[number];
export const COOKIE_SAME_SITE = {
  lax: "lax",
  strict: "strict",
  none: "none",
} as const satisfies Record<CookieSameSite, CookieSameSite>;

/**
 * WebAuthn's userVerification (Level 3 section 5.8.6): preferred asks for it
 * where the authenticator can; required also refuses a response without the
 * UV flag.
 */
export const PASSKEY_USER_VERIFICATIONS = ["preferred", "required"] as const;
export type PasskeyUserVerification =
  (typeof PASSKEY_USER_VERIFICATIONS)[number];
export const PASSKEY_USER_VERIFICATION = {
  preferred: "preferred",
  required: "required",
} as const satisfies Record<PasskeyUserVerification, PasskeyUserVerification>;

/** Which authenticators may hold a new passkey: any, this device's own, or a roaming one (a phone, a security key). */
export const PASSKEY_ATTACHMENTS = [
  "any",
  "platform",
  "cross-platform",
] as const;
export type PasskeyAttachment = (typeof PASSKEY_ATTACHMENTS)[number];
export const PASSKEY_ATTACHMENT = {
  any: "any",
  platform: "platform",
  crossPlatform: "cross-platform",
} as const satisfies Record<string, PasskeyAttachment>;
