import type { Answers } from "@anbase/scaffold";
import type { AnswerSpecs } from "../../answers";
import { OPTIONAL_IDENTIFIER } from "../db/app-role-answers";
import { DEFAULT_PG_SCHEMA } from "../db/migrations";

/** Where the generated limiter keeps its counts. */
export const RATE_LIMIT_STORAGES = ["memory", "database"] as const;
export type RateLimitStorage = (typeof RATE_LIMIT_STORAGES)[number];
export const RATE_LIMIT_STORAGE = {
  memory: "memory",
  database: "database",
} as const satisfies { readonly [K in RateLimitStorage]: K };

// createRateLimitTable names one index `<table>_expires_at_idx` (15 more
// characters); Postgres truncates identifiers past 63 bytes.
export const TABLE_NAME_MAX_LENGTH = 48;
const TABLE_NAME = new RegExp(
  `^[a-z_][a-z0-9_]{0,${TABLE_NAME_MAX_LENGTH - 1}}$`,
);
const TABLE_NAME_FORMAT = `a lowercase Postgres identifier of at most ${TABLE_NAME_MAX_LENGTH} characters (letters, digits, underscores)`;
const OPTIONAL_SCHEMA_FORMAT =
  "empty (the search path) or a lowercase Postgres identifier (letters, digits, underscores)";

// Postgres reserves pg_* schema names (CREATE SCHEMA).
const RESERVED_SCHEMA_PREFIX = "pg_";

// @anbase/rate-limit's DEFAULT_RATE_LIMIT_TABLE, so the defaults render what
// the package would do with no options.
export const RATE_LIMIT_DEFAULTS = {
  storage: RATE_LIMIT_STORAGE.memory,
  tableName: "rate_limits",
  schema: "",
} as const satisfies Answers;

export interface RateLimitAnswers extends Record<string, unknown> {
  storage?: RateLimitStorage;
  tableName?: string;
  schema?: string;
}

export const rateLimitAnswerSpecs: AnswerSpecs = {
  storage: {
    kind: "choice",
    values: RATE_LIMIT_STORAGES,
    description: `Where apps/backend/src/lib/rate-limit.ts keeps its counts: memory (one process; on Cloudflare Workers each isolate counts alone) or database (one Postgres table every instance shares, generated with db:generate) (default: ${RATE_LIMIT_DEFAULTS.storage}).`,
    default: RATE_LIMIT_DEFAULTS.storage,
  },
  tableName: {
    kind: "text",
    pattern: TABLE_NAME,
    format: TABLE_NAME_FORMAT,
    description: `Name of the rate-limit table with storage=database, and the prefix of its index (default: ${RATE_LIMIT_DEFAULTS.tableName}).`,
    default: RATE_LIMIT_DEFAULTS.tableName,
  },
  schema: {
    kind: "text",
    pattern: OPTIONAL_IDENTIFIER,
    format: OPTIONAL_SCHEMA_FORMAT,
    description:
      "Postgres schema holding the rate-limit table with storage=database; drizzle-kit creates it (default: empty, the connection's search path).",
    default: RATE_LIMIT_DEFAULTS.schema,
  },
};

/** Where the rate-limit table lives; fixed once its migration exists. */
export interface RateLimitTablePlan {
  readonly tableName: string;
  readonly schema: string;
}

export interface RateLimitPlan extends RateLimitTablePlan {
  readonly storage: RateLimitStorage;
}

function isStorage(value: unknown): value is RateLimitStorage {
  return RATE_LIMIT_STORAGES.some((storage) => storage === value);
}

function storageOf(answers: Answers): RateLimitStorage {
  const value = answers.storage ?? RATE_LIMIT_DEFAULTS.storage;
  if (!isStorage(value)) {
    throw new Error(
      `rate-limit: storage must be one of ${RATE_LIMIT_STORAGES.join(", ")}, not ${String(value)}.`,
    );
  }
  return value;
}

function text(
  answers: Answers,
  key: "tableName" | "schema",
  pattern: RegExp,
  format: string,
): string {
  const value = answers[key] ?? RATE_LIMIT_DEFAULTS[key];
  if (typeof value !== "string" || !pattern.test(value)) {
    throw new Error(
      `rate-limit: ${key} must be ${format}, not ${String(value)}.`,
    );
  }
  return value;
}

/** Answers come back untyped from the manifest, so each is checked here too. */
export function resolveRateLimit(answers: Answers): RateLimitPlan {
  const schema = text(
    answers,
    "schema",
    OPTIONAL_IDENTIFIER,
    OPTIONAL_SCHEMA_FORMAT,
  );
  if (schema.startsWith(RESERVED_SCHEMA_PREFIX)) {
    throw new Error(
      `rate-limit: schema ${schema} is a name Postgres reserves.`,
    );
  }
  return {
    storage: storageOf(answers),
    tableName: text(answers, "tableName", TABLE_NAME, TABLE_NAME_FORMAT),
    schema,
  };
}

/** `<schema>.<table>`, the key drizzle-kit's snapshot and db.appendOnlyTables use. */
export function rateLimitTableKey(table: RateLimitTablePlan): string {
  return `${table.schema || DEFAULT_PG_SCHEMA}.${table.tableName}`;
}

/** The table the recorded answers keep counts in; null with memory storage. */
export function databaseTableKey(answers: Answers): string | null {
  const plan = resolveRateLimit(answers);
  if (plan.storage !== RATE_LIMIT_STORAGE.database) return null;
  return rateLimitTableKey(plan);
}
