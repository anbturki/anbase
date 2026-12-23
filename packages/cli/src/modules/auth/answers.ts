import type { AnswerSpecs } from "../../answers";
import {
  API_KEY_ORG_BINDING_SPEC,
  resolveApiKeyOrgBinding,
} from "./api-key-binding";
import { AUTH_DEFAULTS, AUTH_LIMITS } from "./defaults";
import type { RoleStatements } from "./organization-statements";
import {
  assertCustomGrantsRanked,
  ROLE_PERMISSIONS_SPEC,
  resolveRolePermissions,
} from "./role-grants";
import {
  type PermissionSet,
  ROLE_NAME as ROLE,
  ROLE_PERMISSION_SETS_SPEC,
  resolvePermissionSets,
} from "./role-permissions";
import type { ApiKeyOrgBinding } from "./sets";

const ROLE_PATTERN = new RegExp(`^${ROLE}$`);
const ROLE_LIST = new RegExp(`^${ROLE}(?:,${ROLE})*$`);
const ROLE_FORMAT = "a lowercase role name (letters, digits, _ -)";
const ROLE_LIST_FORMAT = `a comma-separated list of role names, highest first (${ROLE_FORMAT})`;

const SCOPE = "[a-z][a-z0-9_:.-]{0,63}";
const OPTIONAL_SCOPE_LIST = new RegExp(`^(?:${SCOPE}(?:,${SCOPE})*)?$`);
const SCOPE_LIST_FORMAT =
  "empty or a comma-separated list of scopes (lowercase letters, digits, _ : . -)";

const PREFIX_BODY_MAX = 15;
const API_KEY_PREFIX = new RegExp(`^[a-z][a-z0-9]{0,${PREFIX_BODY_MAX}}_$`);
const API_KEY_PREFIX_FORMAT = `a lowercase word of at most ${PREFIX_BODY_MAX + 1} letters and digits, starting with a letter and ending in "_", such as acme_`;
const FALLBACK_API_KEY_PREFIX = "key_";

export const NOUN_MAX = 80;
// No " or \: both are JSON.stringify-escaped in the generated file (" to \",
// \ to \\), which the invitation-email-source.ts upgrade regex (stopping at
// the first literal ") would then fail to round-trip. No { or }: the
// placeholder replacer would read them as {organization}/{inviter}/{role}.
// No C0/C1 control characters or bidi override/isolate characters (Trojan
// Source, CVE-2021-42574); ZWNJ/ZWJ (U+200C/U+200D) stay, for Arabic script.
// Exported so invitation-email-source.ts's upgrade-detection regex accepts
// only values this answer could actually have produced.
export const NOUN_CHAR_CLASS =
  '[^\\x00-\\x1f\\x7f-\\x9f"\\\\{}\\u200e\\u200f\\u202a-\\u202e\\u2066-\\u2069]';
// Not only whitespace.
const NOUN = new RegExp(`^(?!\\s*$)${NOUN_CHAR_CLASS}{1,${NOUN_MAX}}$`, "u");
const NOUN_FORMAT = `1-${NOUN_MAX} characters, not only whitespace, no " \\ { } control or bidi override characters`;

export interface OrganizationAnswers {
  organizations?: boolean;
  roles?: string;
  creatorRole?: string;
  rolePermissionSets?: string;
  rolePermissions?: string;
  invitations?: boolean;
  invitationExpiresInSeconds?: number;
  membershipLimit?: number;
  organizationLimit?: number;
  organizationNameMaxLength?: number;
  organizationNounAr?: string;
  personalOrgOnSignUp?: boolean;
  personalOrgProtection?: boolean;
}

export interface ApiKeyAnswers {
  apiKeys?: boolean;
  apiKeyPrefix?: string;
  apiKeyScopes?: string;
  apiKeyDefaultScopes?: string;
  apiKeyOrgScoped?: boolean;
  apiKeyOrgBinding?: string;
  apiKeyMaxExpiryDays?: number;
  apiKeyLastUsedThrottleSeconds?: number;
}

export const OPTION_ANSWER_SPECS: AnswerSpecs = {
  organizations: {
    kind: "boolean",
    description:
      "Organizations on better-auth's organization plugin: members, ordered roles, invitations and a membership guard (default: false).",
    default: AUTH_DEFAULTS.organizations,
  },
  roles: {
    kind: "text",
    pattern: ROLE_LIST,
    format: ROLE_LIST_FORMAT,
    description: `Organization roles, highest first; by rank the first gets better-auth's owner permissions, the last its member permissions, any between its admin ones, unless rolePermissionSets says otherwise (default: ${AUTH_DEFAULTS.roles}).`,
    default: AUTH_DEFAULTS.roles,
  },
  creatorRole: {
    kind: "text",
    pattern: ROLE_PATTERN,
    format: ROLE_FORMAT,
    description:
      "Role given to whoever creates an organization; must be the first (highest) of roles, the one better-auth protects (default: the first role).",
  },
  rolePermissionSets: ROLE_PERMISSION_SETS_SPEC,
  rolePermissions: ROLE_PERMISSIONS_SPEC,
  invitations: {
    kind: "boolean",
    description:
      "Email invitations to join an organization, accepted on a web page under publishedPrefix (default: true).",
    default: AUTH_DEFAULTS.invitations,
  },
  invitationExpiresInSeconds: {
    kind: "integer",
    ...AUTH_LIMITS.invitationExpiresInSeconds,
    description: `Seconds an invitation stays valid (default: ${AUTH_DEFAULTS.invitationExpiresInSeconds}).`,
    default: AUTH_DEFAULTS.invitationExpiresInSeconds,
  },
  membershipLimit: {
    kind: "integer",
    ...AUTH_LIMITS.membershipLimit,
    description: `Most members one organization may have (default: ${AUTH_DEFAULTS.membershipLimit}).`,
    default: AUTH_DEFAULTS.membershipLimit,
  },
  organizationLimit: {
    kind: "integer",
    ...AUTH_LIMITS.organizationLimit,
    description:
      "Most organizations one user may belong to before creating another is refused; better-auth counts every membership, a personal organization included. 0 means no limit, better-auth's own default (default: 0).",
    default: AUTH_DEFAULTS.organizationLimit,
  },
  organizationNameMaxLength: {
    kind: "integer",
    ...AUTH_LIMITS.organizationNameMaxLength,
    description: `Most characters an organization name may have: creating or renaming one with a longer name is refused with the code ORGANIZATION_NAME_TOO_LONG, and the invitation email takes names up to it (default: ${AUTH_DEFAULTS.organizationNameMaxLength}).`,
    default: AUTH_DEFAULTS.organizationNameMaxLength,
  },
  organizationNounAr: {
    kind: "text",
    pattern: NOUN,
    format: NOUN_FORMAT,
    description: `The Arabic word for an organization in the invitation email's emailLocale=ar copy; the English copy follows modelNames.organization instead, since that renaming has no mechanical Arabic equivalent (default: ${AUTH_DEFAULTS.organizationNounAr}).`,
    default: AUTH_DEFAULTS.organizationNounAr,
  },
  personalOrgOnSignUp: {
    kind: "boolean",
    description:
      "Create a personal organization, with the user as creatorRole and marked by a personalOwnerId column, for every new user; a sign-in repairs a missing one, and deleting the user deletes it (default: false).",
    default: AUTH_DEFAULTS.personalOrgOnSignUp,
  },
  personalOrgProtection: {
    kind: "boolean",
    description:
      "With personalOrgOnSignUp: refuse inviting or adding anyone to a personal organization, deleting it, and its owner leaving it (default: true).",
    default: AUTH_DEFAULTS.personalOrgProtection,
  },
  apiKeys: {
    kind: "boolean",
    description:
      "API keys on @better-auth/api-key: hashed at rest, always expiring, checksummed, verified by an ApiKeyVerifierPort (default: false).",
    default: AUTH_DEFAULTS.apiKeys,
  },
  apiKeyPrefix: {
    kind: "text",
    pattern: API_KEY_PREFIX,
    format: API_KEY_PREFIX_FORMAT,
    description:
      'Prefix every API key starts with (default: the app name, lowercase letters and digits only, plus "_").',
  },
  apiKeyScopes: {
    kind: "text",
    pattern: OPTIONAL_SCOPE_LIST,
    format: SCOPE_LIST_FORMAT,
    description:
      "Scopes a key may carry. Empty means keys carry no scopes (default: empty).",
    default: AUTH_DEFAULTS.apiKeyScopes,
  },
  apiKeyDefaultScopes: {
    kind: "text",
    pattern: OPTIONAL_SCOPE_LIST,
    format: SCOPE_LIST_FORMAT,
    description:
      "Scopes a key made without naming any gets, as every key made in the browser is; each one of apiKeyScopes. Narrower or wider keys come from a server route (default: empty, least privilege).",
    default: AUTH_DEFAULTS.apiKeyDefaultScopes,
  },
  apiKeyOrgScoped: {
    kind: "boolean",
    description:
      "Organization-owned keys besides user-owned ones; needs organizations (default: the organizations answer).",
  },
  apiKeyOrgBinding: API_KEY_ORG_BINDING_SPEC,
  apiKeyMaxExpiryDays: {
    kind: "integer",
    ...AUTH_LIMITS.apiKeyMaxExpiryDays,
    description: `Longest lifetime of a key, in days; a key made without an expiry gets this one (default: ${AUTH_DEFAULTS.apiKeyMaxExpiryDays}).`,
    default: AUTH_DEFAULTS.apiKeyMaxExpiryDays,
  },
  apiKeyLastUsedThrottleSeconds: {
    kind: "integer",
    ...AUTH_LIMITS.apiKeyLastUsedThrottleSeconds,
    description: `A key's last use is written at most once per this many seconds; 0 writes every use (default: ${AUTH_DEFAULTS.apiKeyLastUsedThrottleSeconds}).`,
    default: AUTH_DEFAULTS.apiKeyLastUsedThrottleSeconds,
  },
};

export interface OrganizationPlan {
  readonly roles: readonly string[];
  readonly creatorRole: string;
  readonly permissionSets: readonly PermissionSet[];
  /** Roles given their own permissions (auth.rolePermissions), in place of their set. */
  readonly rolePermissions: ReadonlyMap<string, RoleStatements>;
  readonly invitations: boolean;
  readonly invitationExpiresInSeconds: number;
  readonly membershipLimit: number;
  readonly organizationLimit: number;
  readonly organizationNameMaxLength: number;
  readonly organizationNounAr: string;
  readonly personalOrgOnSignUp: boolean;
  readonly personalOrgProtection: boolean;
}

export interface ApiKeyPlan {
  readonly prefix: string;
  readonly scopes: readonly string[];
  readonly defaultScopes: readonly string[];
  readonly orgScoped: boolean;
  readonly orgBinding: ApiKeyOrgBinding;
  readonly maxExpiryDays: number;
  readonly lastUsedThrottleSeconds: number;
}

type Limit = { readonly min: number; readonly max: number };

function fail(key: string, expected: string, value: unknown): never {
  throw new Error(`auth: ${key} must be ${expected}, not ${String(value)}.`);
}

// Answers come back untyped from the manifest on a re-apply, so each is
// checked here, not only by --answer.
function booleanAnswer(
  key: string,
  value: unknown,
  fallback: boolean,
): boolean {
  if (value === undefined) return fallback;
  if (typeof value !== "boolean") fail(key, "true or false", value);
  return value;
}

function integerAnswer(
  key: string,
  value: unknown,
  fallback: number,
  limit: Limit,
): number {
  if (value === undefined) return fallback;
  if (
    typeof value !== "number" ||
    !Number.isInteger(value) ||
    value < limit.min ||
    value > limit.max
  ) {
    fail(key, `an integer from ${limit.min} to ${limit.max}`, value);
  }
  return value;
}

function textAnswer(
  key: string,
  value: unknown,
  fallback: string,
  pattern: RegExp,
  format: string,
): string {
  if (value === undefined) return fallback;
  if (typeof value !== "string" || !pattern.test(value))
    fail(key, format, value);
  return value;
}

function listOf(text: string): string[] {
  if (text === "") return [];
  return [...new Set(text.split(","))];
}

function repeated(items: readonly string[]): string[] {
  return items.filter((item, index) => items.indexOf(item) !== index);
}

export function organizationsEnabled(answers: OrganizationAnswers): boolean {
  return booleanAnswer(
    "organizations",
    answers.organizations,
    AUTH_DEFAULTS.organizations,
  );
}

export function apiKeysEnabled(answers: ApiKeyAnswers): boolean {
  return booleanAnswer("apiKeys", answers.apiKeys, AUTH_DEFAULTS.apiKeys);
}

function resolveRoles(answers: OrganizationAnswers): string[] {
  const text = textAnswer(
    "roles",
    answers.roles,
    AUTH_DEFAULTS.roles,
    ROLE_LIST,
    ROLE_LIST_FORMAT,
  );
  const roles = text.split(",");
  const twice = repeated(roles);
  if (twice.length) {
    throw new Error(
      `auth: roles name ${[...new Set(twice)].join(", ")} more than once.`,
    );
  }
  return roles;
}

/** The organization options, or null while organizations are off. */
export function resolveOrganizations(
  answers: OrganizationAnswers,
): OrganizationPlan | null {
  if (!organizationsEnabled(answers)) return null;
  const roles = resolveRoles(answers);
  const [firstRole] = roles;
  const creatorRole = textAnswer(
    "creatorRole",
    answers.creatorRole,
    firstRole ?? "",
    ROLE_PATTERN,
    ROLE_FORMAT,
  );
  // better-auth protects its creatorRole from being removed or demoted,
  // while the guard and the permission sets rank by position, so the two
  // must name the same role.
  if (creatorRole !== firstRole) {
    throw new Error(
      `auth: creatorRole "${creatorRole}" must be the first (highest) of roles (${roles.join(", ")}); reorder roles instead.`,
    );
  }
  const rolePermissions = resolveRolePermissions(
    answers.rolePermissions,
    roles,
  );
  const permissionSets = resolvePermissionSets(
    answers.rolePermissionSets,
    roles,
    [...rolePermissions.keys()],
  );
  assertCustomGrantsRanked({
    roles,
    sets: permissionSets,
    custom: rolePermissions,
  });
  return {
    roles,
    creatorRole,
    permissionSets,
    rolePermissions,
    invitations: booleanAnswer(
      "invitations",
      answers.invitations,
      AUTH_DEFAULTS.invitations,
    ),
    invitationExpiresInSeconds: integerAnswer(
      "invitationExpiresInSeconds",
      answers.invitationExpiresInSeconds,
      AUTH_DEFAULTS.invitationExpiresInSeconds,
      AUTH_LIMITS.invitationExpiresInSeconds,
    ),
    membershipLimit: integerAnswer(
      "membershipLimit",
      answers.membershipLimit,
      AUTH_DEFAULTS.membershipLimit,
      AUTH_LIMITS.membershipLimit,
    ),
    organizationLimit: integerAnswer(
      "organizationLimit",
      answers.organizationLimit,
      AUTH_DEFAULTS.organizationLimit,
      AUTH_LIMITS.organizationLimit,
    ),
    organizationNameMaxLength: integerAnswer(
      "organizationNameMaxLength",
      answers.organizationNameMaxLength,
      AUTH_DEFAULTS.organizationNameMaxLength,
      AUTH_LIMITS.organizationNameMaxLength,
    ),
    organizationNounAr: textAnswer(
      "organizationNounAr",
      answers.organizationNounAr,
      AUTH_DEFAULTS.organizationNounAr,
      NOUN,
      NOUN_FORMAT,
    ),
    personalOrgOnSignUp: booleanAnswer(
      "personalOrgOnSignUp",
      answers.personalOrgOnSignUp,
      AUTH_DEFAULTS.personalOrgOnSignUp,
    ),
    personalOrgProtection: booleanAnswer(
      "personalOrgProtection",
      answers.personalOrgProtection,
      AUTH_DEFAULTS.personalOrgProtection,
    ),
  };
}

/** The app name as a key prefix: lowercase letters and digits, starting with a letter, plus "_". */
export function defaultApiKeyPrefix(appName: string): string {
  const word = appName
    .toLowerCase()
    .replace(/[^a-z0-9]/g, "")
    .replace(/^[0-9]+/, "")
    .slice(0, PREFIX_BODY_MAX + 1);
  if (word === "") return FALLBACK_API_KEY_PREFIX;
  return `${word}_`;
}

function scopeList(key: string, value: unknown, fallback: string): string[] {
  return listOf(
    textAnswer(key, value, fallback, OPTIONAL_SCOPE_LIST, SCOPE_LIST_FORMAT),
  );
}

function resolveDefaultScopes(
  answers: ApiKeyAnswers,
  scopes: readonly string[],
): string[] {
  const defaults = scopeList(
    "apiKeyDefaultScopes",
    answers.apiKeyDefaultScopes,
    AUTH_DEFAULTS.apiKeyDefaultScopes,
  );
  const unknown = defaults.filter((scope) => !scopes.includes(scope));
  if (unknown.length) {
    throw new Error(
      `auth: apiKeyDefaultScopes ${unknown.join(", ")} not in apiKeyScopes (${scopes.join(", ")}).`,
    );
  }
  return defaults;
}

/** The API key options, or null while API keys are off. */
export function resolveApiKeys(
  answers: ApiKeyAnswers & OrganizationAnswers,
  appName: string,
): ApiKeyPlan | null {
  if (!apiKeysEnabled(answers)) return null;
  const organizations = organizationsEnabled(answers);
  const orgScoped = booleanAnswer(
    "apiKeyOrgScoped",
    answers.apiKeyOrgScoped,
    organizations,
  );
  if (orgScoped && !organizations) {
    throw new Error(
      "auth: apiKeyOrgScoped needs organizations=true: an organization-owned key needs organizations to belong to.",
    );
  }
  const scopes = scopeList(
    "apiKeyScopes",
    answers.apiKeyScopes,
    AUTH_DEFAULTS.apiKeyScopes,
  );
  return {
    prefix: textAnswer(
      "apiKeyPrefix",
      answers.apiKeyPrefix,
      defaultApiKeyPrefix(appName),
      API_KEY_PREFIX,
      API_KEY_PREFIX_FORMAT,
    ),
    scopes,
    defaultScopes: resolveDefaultScopes(answers, scopes),
    orgScoped,
    orgBinding: resolveApiKeyOrgBinding(answers.apiKeyOrgBinding, orgScoped),
    maxExpiryDays: integerAnswer(
      "apiKeyMaxExpiryDays",
      answers.apiKeyMaxExpiryDays,
      AUTH_DEFAULTS.apiKeyMaxExpiryDays,
      AUTH_LIMITS.apiKeyMaxExpiryDays,
    ),
    lastUsedThrottleSeconds: integerAnswer(
      "apiKeyLastUsedThrottleSeconds",
      answers.apiKeyLastUsedThrottleSeconds,
      AUTH_DEFAULTS.apiKeyLastUsedThrottleSeconds,
      AUTH_LIMITS.apiKeyLastUsedThrottleSeconds,
    ),
  };
}
