import type { Answers } from "@anbase/scaffold";
import {
  API_KEY_ORG_BINDING,
  COOKIE_SAME_SITE,
  EMAIL_DELIVERY,
  EMAIL_LINK_MODE,
  EMAIL_LOCALE,
  PASSKEY_ATTACHMENT,
  PASSKEY_USER_VERIFICATION,
  RATE_LIMIT_MODE,
  RATE_LIMIT_STORAGE,
  SECURE_COOKIE_MODE,
  SIGN_UP_POLICY,
  TOKEN_STORAGE,
} from "./sets";

const SECONDS_PER_MINUTE = 60;
export const SECONDS_PER_DAY = 86_400;

/**
 * Every static default of the auth module's answers. Where better-auth has
 * a default of its own, this is it: organization/types.d.ts
 * (invitationExpiresIn 48 hours, membershipLimit 100, no organizationLimit),
 * @better-auth/api-key's keyExpiration.maxExpiresIn of 365 days,
 * context/create-context.mjs (rate limit window 10 s, max 100) and
 * @better-auth/core utils/ip.mjs DEFAULT_IP_HEADERS.
 */
export const AUTH_DEFAULTS = {
  organizations: false,
  roles: "owner,admin,member",
  rolePermissionSets: "",
  rolePermissions: "",
  invitations: true,
  invitationExpiresInSeconds: 2 * SECONDS_PER_DAY,
  membershipLimit: 100,
  organizationLimit: 0,
  // anbase's own: the invitation email refuses a longer name.
  organizationNameMaxLength: 100,
  // The English noun follows auth.modelNames.organization automatically
  // (not a translation); Arabic has no mechanical equivalent, so it is its
  // own answer.
  organizationNounAr: "مؤسسة",
  personalOrgOnSignUp: false,
  personalOrgProtection: true,
  apiKeys: false,
  apiKeyScopes: "",
  apiKeyDefaultScopes: "",
  apiKeyOrgBinding: API_KEY_ORG_BINDING.organization,
  apiKeyMaxExpiryDays: 365,
  apiKeyLastUsedThrottleSeconds: 5 * SECONDS_PER_MINUTE,
  tokenStorage: TOKEN_STORAGE.hashed,
  rateLimit: RATE_LIMIT_MODE.always,
  rateLimitStorage: RATE_LIMIT_STORAGE.database,
  rateLimitWindowSeconds: 10,
  rateLimitMax: 100,
  rateLimitRules: "",
  // Empty: no variable is read, and the limits apply exactly as the answers set them.
  rateLimitScaleEnv: "",
  rateLimitScaleMax: 1000,
  ipAddressHeaders: "x-forwarded-for",
  trustedProxies: "",
  secureCookies: SECURE_COOKIE_MODE.production,
  cookieSameSite: COOKIE_SAME_SITE.lax,
  emailDelivery: EMAIL_DELIVERY.separate,
  emailLinkMode: EMAIL_LINK_MODE.confirm,
  // better-auth's own for both plugins (magic-link/index.mjs, email-otp/index.mjs).
  emailExpiresInSeconds: 5 * SECONDS_PER_MINUTE,
  emailCodeInSubject: false,
  // @anbase/email's own default: light plus a prefers-color-scheme dark block.
  emailDarkMode: true,
  // Empty: @anbase/email's own plain-text wording.
  emailTextLink: "",
  emailTextCode: "",
  // better-auth's emailOTP otpLength (email-otp/index.mjs) and @anbase/auth-ui's emailCode.length.
  codeLength: 6,
  emailLocale: EMAIL_LOCALE.en,
  // Supabase Auth's per-user floor is one sign-in email per 60 seconds; five
  // an hour leaves room for typos and a resend without letting anyone flood
  // an inbox from many IPs.
  signInEmailLimit: 5,
  signInEmailWindowSeconds: 60 * SECONDS_PER_MINUTE,
  backgroundTasks: false,
  // Empty: better-auth's own model and field names.
  modelNames: "",
  fieldNames: "",
  tableNamePrefix: "",
  additionalFields: "",
  signUp: SIGN_UP_POLICY.open,
  admin: false,
  passkey: false,
  // Empty: the app name.
  passkeyRpName: "",
  // better-auth's own for registration (authenticatorSelection) and
  // passkeys.dev's advice for sign-in.
  passkeyUserVerification: PASSKEY_USER_VERIFICATION.preferred,
  passkeyAttachment: PASSKEY_ATTACHMENT.any,
  passkeyRequireVerifiedEmail: true,
  extensionFile: "auth-app",
  extensionExport: "appAuth",
  clientExtensionFile: "auth-client-app",
  clientExtensionExport: "appAuthClient",
} as const satisfies Answers;

export const AUTH_LIMITS = {
  invitationExpiresInSeconds: {
    min: 5 * SECONDS_PER_MINUTE,
    max: 30 * SECONDS_PER_DAY,
  },
  membershipLimit: { min: 1, max: 1_000_000 },
  organizationLimit: { min: 0, max: 1_000_000 },
  organizationNameMaxLength: { min: 1, max: 1000 },
  // GitHub caps a fine-grained token at 366 days; longer defeats the point of
  // making every key expire.
  apiKeyMaxExpiryDays: { min: 1, max: 366 },
  apiKeyLastUsedThrottleSeconds: { min: 0, max: SECONDS_PER_DAY },
  rateLimitWindowSeconds: { min: 1, max: SECONDS_PER_DAY },
  rateLimitMax: { min: 1, max: 1_000_000 },
  rateLimitScaleMax: { min: 1, max: 100_000 },
  // A sign-in secret sitting in an inbox longer than an hour is a liability.
  emailExpiresInSeconds: {
    min: SECONDS_PER_MINUTE,
    max: 60 * SECONDS_PER_MINUTE,
  },
  // NIST SP 800-63B 5.1.3.2: an out-of-band secret has at least 20 bits, six digits.
  codeLength: { min: 6, max: 12 },
  // 0 turns the per-address limit off.
  signInEmailLimit: { min: 0, max: 1000 },
  signInEmailWindowSeconds: { min: SECONDS_PER_MINUTE, max: SECONDS_PER_DAY },
  mcpCorsMaxAgeSeconds: { min: 0, max: SECONDS_PER_DAY },
} as const;
