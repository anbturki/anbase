import type { Answers } from "@anbase/scaffold";
import type { AnswerSpecs } from "../../answers";

export const IDENTIFIER = /^[a-z_][a-z0-9_]{0,62}$/;
export const IDENTIFIER_FORMAT =
  "a lowercase Postgres identifier (letters, digits, underscores; 63 characters at most)";

export const OPTIONAL_IDENTIFIER = /^(?:[a-z_][a-z0-9_]{0,62})?$/;
const OPTIONAL_IDENTIFIER_FORMAT = `empty (off) or ${IDENTIFIER_FORMAT}`;

export const ENV_NAME = /^[A-Z_][A-Z0-9_]*$/;
export const ENV_NAME_FORMAT =
  "an environment variable name (uppercase letters, digits, underscores)";
export const OPTIONAL_ENV_NAME = /^(?:[A-Z_][A-Z0-9_]*)?$/;

// URL-unreserved characters, so a password needs no escaping inside DATABASE_URL.
export const PASSWORD = /^[A-Za-z0-9._~-]+$/;
export const PASSWORD_FORMAT = "letters, digits and . _ ~ - only";
export const OPTIONAL_ENV_NAME_FORMAT = `empty or ${ENV_NAME_FORMAT}`;

export const APP_ROLE_ACCESS = ["dml", "read"] as const;
export type AppRoleAccess = (typeof APP_ROLE_ACCESS)[number];
export const APP_ROLE_ACCESS_MODE = {
  dml: "dml",
  read: "read",
} as const satisfies Record<AppRoleAccess, AppRoleAccess>;

export const APP_ROLE_DEFAULTS = {
  appRole: "",
  appRoleAccess: APP_ROLE_ACCESS_MODE.dml,
  appRoleSchema: "public",
  revokePublicCreate: true,
  appRoleLedgerRead: true,
  appRolePasswordEnv: "DATABASE_APP_ROLE_PASSWORD",
  appRolePassword: "app_role",
} as const satisfies Answers;

/** Exported so a turbo env contribution can name the migration URL var without a second copy. */
export const MIGRATION_URL_ENV_ANSWER = "migrationUrlEnv";

export const MIGRATION_URL_DEFAULT = "";

/** The owner connection's env var while appRole is set and migrationUrlEnv is not: DATABASE_URL then names the app role. */
export const APP_ROLE_MIGRATION_URL_ENV = "DATABASE_MIGRATION_URL";

// Postgres 17 CREATE ROLE rejects public, none and pg_*; current_role,
// current_user and session_user name the session wherever GRANT takes a role.
const RESERVED_ROLE_NAMES = new Set([
  "public",
  "none",
  "current_role",
  "current_user",
  "session_user",
]);
const RESERVED_ROLE_PREFIX = "pg_";

/** The grants one app-role migration leaves in place; `role` is empty when turned off. */
export interface AppRoleState {
  readonly role: string;
  readonly access: AppRoleAccess;
  readonly schema: string;
  readonly revokePublicCreate: boolean;
  readonly ledgerRead: boolean;
}

export const appRoleAnswerSpecs: AnswerSpecs = {
  appRole: {
    kind: "text",
    pattern: OPTIONAL_IDENTIFIER,
    format: OPTIONAL_IDENTIFIER_FORMAT,
    description:
      "Least-privilege Postgres role the runtime connects as; a custom migration grants it access and later answer changes add a delta migration (default: empty, off).",
    default: APP_ROLE_DEFAULTS.appRole,
  },
  appRoleAccess: {
    kind: "choice",
    values: APP_ROLE_ACCESS,
    description: `What the app role may do on the schema's tables: dml (select, insert, update, delete and sequences) or read (select only) (default: ${APP_ROLE_DEFAULTS.appRoleAccess}).`,
    default: APP_ROLE_DEFAULTS.appRoleAccess,
  },
  appRoleSchema: {
    kind: "text",
    pattern: IDENTIFIER,
    format: IDENTIFIER_FORMAT,
    description: `Schema the app role is granted on (default: ${APP_ROLE_DEFAULTS.appRoleSchema}).`,
    default: APP_ROLE_DEFAULTS.appRoleSchema,
  },
  revokePublicCreate: {
    kind: "boolean",
    description: `Revoke CREATE on the app role's schema from PUBLIC, so no role but its owner creates objects there (default: ${APP_ROLE_DEFAULTS.revokePublicCreate}).`,
    default: APP_ROLE_DEFAULTS.revokePublicCreate,
  },
  appRoleLedgerRead: {
    kind: "boolean",
    description: `Let the app role read drizzle's migration ledger, for a startup pending-migrations check (default: ${APP_ROLE_DEFAULTS.appRoleLedgerRead}).`,
    default: APP_ROLE_DEFAULTS.appRoleLedgerRead,
  },
  appRolePasswordEnv: {
    kind: "text",
    pattern: ENV_NAME,
    format: ENV_NAME_FORMAT,
    description: `Env var the local compose Postgres reads the app role's LOGIN password from on first start (default: ${APP_ROLE_DEFAULTS.appRolePasswordEnv}).`,
    default: APP_ROLE_DEFAULTS.appRolePasswordEnv,
  },
  appRolePassword: {
    kind: "text",
    pattern: PASSWORD,
    format: PASSWORD_FORMAT,
    description: `The app role's password .env.example gives appRolePasswordEnv: the local compose Postgres sets it on first start and DATABASE_URL connects with it; a dev credential, not a secret (default: ${APP_ROLE_DEFAULTS.appRolePassword}).`,
    default: APP_ROLE_DEFAULTS.appRolePassword,
  },
  [MIGRATION_URL_ENV_ANSWER]: {
    kind: "text",
    pattern: OPTIONAL_ENV_NAME,
    format: OPTIONAL_ENV_NAME_FORMAT,
    description: `Env var drizzle.config.ts and the grant tests read the owner connection from (default: empty, which is ${APP_ROLE_MIGRATION_URL_ENV} while appRole is set, since DATABASE_URL then connects as the app role, and DATABASE_URL otherwise).`,
    default: MIGRATION_URL_DEFAULT,
  },
};

function text(answers: Answers, key: string, fallback: string): string {
  const value = answers[key] ?? fallback;
  if (typeof value !== "string") {
    throw new Error(`db: ${key} must be a string, not ${String(value)}.`);
  }
  return value;
}

function flag(answers: Answers, key: string, fallback: boolean): boolean {
  const value = answers[key] ?? fallback;
  if (typeof value !== "boolean") {
    throw new Error(`db: ${key} must be true or false, not ${String(value)}.`);
  }
  return value;
}

function matching(
  answers: Answers,
  key: string,
  fallback: string,
  pattern: RegExp,
  format: string,
): string {
  const value = text(answers, key, fallback);
  if (!pattern.test(value)) {
    throw new Error(`db: ${key} must be ${format}, not ${value}.`);
  }
  return value;
}

function isAppRoleAccess(value: string): value is AppRoleAccess {
  return APP_ROLE_ACCESS.some((access) => access === value);
}

function access(answers: Answers): AppRoleAccess {
  const value = text(answers, "appRoleAccess", APP_ROLE_DEFAULTS.appRoleAccess);
  if (!isAppRoleAccess(value)) {
    throw new Error(
      `db: appRoleAccess must be one of ${APP_ROLE_ACCESS.join(", ")}, not ${value}.`,
    );
  }
  return value;
}

function checkRoleName(role: string, owner: string): void {
  if (role === "") return;
  const reserved =
    RESERVED_ROLE_NAMES.has(role) || role.startsWith(RESERVED_ROLE_PREFIX);
  if (reserved) {
    throw new Error(`db: appRole ${role} is a name Postgres reserves.`);
  }
  if (role === owner) {
    throw new Error(
      `db: appRole must differ from db.user (${owner}), the role that owns the schema and runs migrations.`,
    );
  }
}

/** Answers come back untyped from the manifest, so each is checked here too. */
export function resolveAppRole(answers: Answers, owner: string): AppRoleState {
  const role = matching(
    answers,
    "appRole",
    APP_ROLE_DEFAULTS.appRole,
    OPTIONAL_IDENTIFIER,
    OPTIONAL_IDENTIFIER_FORMAT,
  );
  checkRoleName(role, owner);
  return {
    role,
    access: access(answers),
    schema: matching(
      answers,
      "appRoleSchema",
      APP_ROLE_DEFAULTS.appRoleSchema,
      IDENTIFIER,
      IDENTIFIER_FORMAT,
    ),
    revokePublicCreate: flag(
      answers,
      "revokePublicCreate",
      APP_ROLE_DEFAULTS.revokePublicCreate,
    ),
    ledgerRead: flag(
      answers,
      "appRoleLedgerRead",
      APP_ROLE_DEFAULTS.appRoleLedgerRead,
    ),
  };
}

export function resolveAppRolePasswordEnv(answers: Answers): string {
  return matching(
    answers,
    "appRolePasswordEnv",
    APP_ROLE_DEFAULTS.appRolePasswordEnv,
    ENV_NAME,
    ENV_NAME_FORMAT,
  );
}

/** The dev value `.env.example` gives the app role's password env; a project's own .env sets the real one. */
export function resolveAppRolePassword(answers: Answers): string {
  return matching(
    answers,
    "appRolePassword",
    APP_ROLE_DEFAULTS.appRolePassword,
    PASSWORD,
    PASSWORD_FORMAT,
  );
}

/**
 * The env var the project migrates with, as the owner: the answer when set,
 * else a dedicated one while the app role takes DATABASE_URL, else DATABASE_URL.
 */
export function resolveMigrationUrlEnv(
  answers: Answers,
  databaseUrlEnv: string,
): string {
  const value = matching(
    answers,
    MIGRATION_URL_ENV_ANSWER,
    MIGRATION_URL_DEFAULT,
    OPTIONAL_ENV_NAME,
    OPTIONAL_ENV_NAME_FORMAT,
  );
  const appRole = text(answers, "appRole", APP_ROLE_DEFAULTS.appRole);
  if (value === "") {
    return appRole === "" ? databaseUrlEnv : APP_ROLE_MIGRATION_URL_ENV;
  }
  if (appRole === "") return value;
  if (value === databaseUrlEnv) {
    throw new Error(
      `db: ${MIGRATION_URL_ENV_ANSWER} cannot be ${databaseUrlEnv} while appRole is set: ${databaseUrlEnv} connects as the app role, which cannot migrate.`,
    );
  }
  return value;
}
