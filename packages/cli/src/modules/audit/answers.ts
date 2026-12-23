import type { Answers } from "@anbase/scaffold";
import type { AnswerSpecs } from "../../answers";
import { ORGANIZATION_AUDIT_FAILURE } from "../auth/organization-audit-actions";
import {
  ENV_NAME,
  ENV_NAME_FORMAT,
  IDENTIFIER,
  IDENTIFIER_FORMAT,
  OPTIONAL_IDENTIFIER,
} from "../db/app-role-answers";
import {
  AUDIT_SET_SOURCE,
  type AuditSets,
  OPTIONAL_SETS_FROM,
  OPTIONAL_SETS_FROM_FORMAT,
  parseSetsFrom,
} from "./sets";

// @anbase/audit names its longest index `<table>_unscoped_idempotency_idx`
// (25 more characters); Postgres truncates identifiers past 63 bytes, so a
// longer table name would silently shorten, and could merge, index names.
export const TABLE_NAME_MAX_LENGTH = 37;
const TABLE_NAME = new RegExp(
  `^[a-z_][a-z0-9_]{0,${TABLE_NAME_MAX_LENGTH - 1}}$`,
);
const TABLE_NAME_FORMAT = `a lowercase Postgres identifier of at most ${TABLE_NAME_MAX_LENGTH} characters (letters, digits, underscores)`;

const OPTIONAL_IDENTIFIER_FORMAT = `empty (the search path) or ${IDENTIFIER_FORMAT}`;

const WORD = "[a-z][a-z0-9_.-]{0,62}";
const WORD_LIST = new RegExp(`^${WORD}(?:,${WORD})*$`);
const WORD_LIST_FORMAT =
  "a comma-separated list of lowercase words (letters, digits, . _ -)";
const SINGLE_WORD = new RegExp(`^${WORD}$`);
const SINGLE_WORD_FORMAT = "a lowercase word (letters, digits, . _ -)";

const KEY = "[A-Za-z0-9_-]{1,64}";
const OPTIONAL_KEY_LIST = new RegExp(`^(?:${KEY}(?:,${KEY})*)?$`);
const OPTIONAL_KEY_LIST_FORMAT =
  "empty or a comma-separated list of metadata keys (letters, digits, _ -)";

// Postgres reserves pg_* schema names (CREATE SCHEMA).
const RESERVED_SCHEMA_PREFIX = "pg_";

/** @anbase/audit's own columns, which the scope column may not take. */
export const AUDIT_COLUMNS = [
  "id",
  "occurred_at",
  "recorded_at",
  "action",
  "actor_kind",
  "actor_id",
  "targets",
  "surface",
  "request_id",
  "version",
  "metadata",
  "idempotency_key",
] as const;

/** The actor kinds the generated set starts with. */
export const AUDIT_ACTOR_KIND = {
  user: "user",
  system: "system",
} as const;

// @anbase/audit's DEFAULT_AUDIT_TABLE, DEFAULT_AUDIT_POLICY.metadataMaxBytes
// and @anbase/db's MAX_PAGE_SIZE, so the defaults render what the package
// would do with no options.
export const AUDIT_DEFAULTS = {
  tableName: "audit_events",
  scopeColumn: "scope_id",
  schema: "",
  metadataMaxBytes: 16_384,
  maxPageSize: 100,
  redactKeys: "",
  surfaces: "http",
  actorKinds: `${AUDIT_ACTOR_KIND.user},${AUDIT_ACTOR_KIND.system}`,
  sessionActorKind: AUDIT_ACTOR_KIND.user,
  serverActorKind: AUDIT_ACTOR_KIND.system,
  serverActorId: "server",
  recordOrganizations: true,
  organizationActions: "",
  organizationTargets: "",
  organizationActionsOff: "",
  organizationAuditFailure: ORGANIZATION_AUDIT_FAILURE.log,
  cursorKeyEnv: "AUDIT_CURSOR_KEY",
  setsFrom: "",
  scopeRequired: false,
} as const satisfies Answers;

const LIMITS = {
  metadataMaxBytes: { min: 1, max: 1_048_576 },
  maxPageSize: { min: 1, max: AUDIT_DEFAULTS.maxPageSize },
} as const;

export interface AuditAnswers extends Record<string, unknown> {
  tableName?: string;
  scopeColumn?: string;
  schema?: string;
  metadataMaxBytes?: number;
  maxPageSize?: number;
  redactKeys?: string;
  surfaces?: string;
  actorKinds?: string;
  sessionActorKind?: string;
  serverActorKind?: string;
  serverActorId?: string;
  authSurface?: string;
  recordOrganizations?: boolean;
  organizationActions?: string;
  organizationTargets?: string;
  organizationActionsOff?: string;
  organizationAuditFailure?: string;
  cursorKeyEnv?: string;
  setsFrom?: string;
  scopeRequired?: boolean;
}

export const auditAnswerSpecs: AnswerSpecs = {
  tableName: {
    kind: "text",
    pattern: TABLE_NAME,
    format: TABLE_NAME_FORMAT,
    description: `Name of the audit table, and the prefix of its indexes, triggers and trigger function (default: ${AUDIT_DEFAULTS.tableName}).`,
    default: AUDIT_DEFAULTS.tableName,
  },
  scopeColumn: {
    kind: "text",
    pattern: IDENTIFIER,
    format: IDENTIFIER_FORMAT,
    description: `Column the log is partitioned and listed by, e.g. account_id (default: ${AUDIT_DEFAULTS.scopeColumn}).`,
    default: AUDIT_DEFAULTS.scopeColumn,
  },
  schema: {
    kind: "text",
    pattern: OPTIONAL_IDENTIFIER,
    format: OPTIONAL_IDENTIFIER_FORMAT,
    description:
      "Postgres schema holding the audit table; drizzle-kit creates it (default: empty, the connection's search path).",
    default: AUDIT_DEFAULTS.schema,
  },
  metadataMaxBytes: {
    kind: "integer",
    ...LIMITS.metadataMaxBytes,
    description: `Largest serialized metadata an event may carry, in UTF-8 bytes after redaction (default: ${AUDIT_DEFAULTS.metadataMaxBytes}).`,
    default: AUDIT_DEFAULTS.metadataMaxBytes,
  },
  maxPageSize: {
    kind: "integer",
    ...LIMITS.maxPageSize,
    description: `Largest page list returns (default: ${AUDIT_DEFAULTS.maxPageSize}, @anbase/db's cap).`,
    default: AUDIT_DEFAULTS.maxPageSize,
  },
  redactKeys: {
    kind: "text",
    pattern: OPTIONAL_KEY_LIST,
    format: OPTIONAL_KEY_LIST_FORMAT,
    description:
      "Metadata keys redacted on top of @anbase/audit's defaults (default: none).",
    default: AUDIT_DEFAULTS.redactKeys,
  },
  surfaces: {
    kind: "text",
    pattern: WORD_LIST,
    format: WORD_LIST_FORMAT,
    description: `Where events come from; the generated AUDIT_SURFACES set, ignored with setsFrom (default: ${AUDIT_DEFAULTS.surfaces}).`,
    default: AUDIT_DEFAULTS.surfaces,
  },
  actorKinds: {
    kind: "text",
    pattern: WORD_LIST,
    format: WORD_LIST_FORMAT,
    description: `Who acts; the generated AUDIT_ACTOR_KINDS set, ignored with setsFrom (default: ${AUDIT_DEFAULTS.actorKinds}).`,
    default: AUDIT_DEFAULTS.actorKinds,
  },
  sessionActorKind: {
    kind: "text",
    pattern: SINGLE_WORD,
    format: SINGLE_WORD_FORMAT,
    description: `Actor kind of a signed-in user, used by sessionActor when auth is applied; one of actorKinds, or with setsFrom one of the project's actor kinds, which TypeScript checks (default: ${AUDIT_DEFAULTS.sessionActorKind}).`,
    default: AUDIT_DEFAULTS.sessionActorKind,
  },
  cursorKeyEnv: {
    kind: "text",
    pattern: ENV_NAME,
    format: ENV_NAME_FORMAT,
    description: `Env var holding the 32-byte base64 key list cursors are encrypted with (default: ${AUDIT_DEFAULTS.cursorKeyEnv}).`,
    default: AUDIT_DEFAULTS.cursorKeyEnv,
  },
  setsFrom: {
    kind: "text",
    pattern: OPTIONAL_SETS_FROM,
    format: OPTIONAL_SETS_FROM_FORMAT,
    description:
      "The project's own surface and actor-kind sets, as <module>#<surfaces export>,<actor kinds export>; audit.ts imports and re-exports them as AUDIT_SURFACES and AUDIT_ACTOR_KINDS instead of declaring its own, and surfaces and actorKinds are ignored (default: empty, generate the sets).",
    default: AUDIT_DEFAULTS.setsFrom,
  },
  scopeRequired: {
    kind: "boolean",
    description: `Makes the scope column NOT NULL and the scope id required on every event recorded through audit.ts; turning it on later generates a SET NOT NULL migration that fails while any row has a null scope (default: ${AUDIT_DEFAULTS.scopeRequired}).`,
    default: AUDIT_DEFAULTS.scopeRequired,
  },
};

/** Where the audit table lives; fixed once its first migration exists. */
export interface AuditTablePlan {
  readonly tableName: string;
  readonly scopeColumn: string;
  readonly schema: string;
}

/** The table as the schema file declares it; scopeRequired may change later. */
export interface AuditSchemaPlan extends AuditTablePlan {
  readonly scopeRequired: boolean;
}

export interface AuditPlan extends AuditSchemaPlan {
  readonly metadataMaxBytes: number;
  readonly maxPageSize: number;
  readonly redactKeys: readonly string[];
  readonly sets: AuditSets;
  readonly sessionActorKind: string;
  readonly cursorKeyEnv: string;
}

function text(
  answers: Answers,
  key: keyof typeof AUDIT_DEFAULTS,
  pattern: RegExp,
  format: string,
): string {
  const value = answers[key] ?? AUDIT_DEFAULTS[key];
  if (typeof value !== "string" || !pattern.test(value)) {
    throw new Error(`audit: ${key} must be ${format}, not ${String(value)}.`);
  }
  return value;
}

function integer(answers: Answers, key: keyof typeof LIMITS): number {
  const value = answers[key] ?? AUDIT_DEFAULTS[key];
  const { min, max } = LIMITS[key];
  const valid =
    typeof value === "number" &&
    Number.isInteger(value) &&
    value >= min &&
    value <= max;
  if (!valid) {
    throw new Error(
      `audit: ${key} must be an integer from ${min} to ${max}, not ${String(value)}.`,
    );
  }
  return value;
}

function boolean(answers: Answers, key: "scopeRequired"): boolean {
  const value = answers[key] ?? AUDIT_DEFAULTS[key];
  if (typeof value !== "boolean") {
    throw new Error(
      `audit: ${key} must be true or false, not ${String(value)}.`,
    );
  }
  return value;
}

function list(value: string): string[] {
  if (value === "") return [];
  return [...new Set(value.split(","))];
}

function isAuditColumn(name: string): boolean {
  return AUDIT_COLUMNS.some((column) => column === name);
}

function checkTable(plan: AuditTablePlan): void {
  if (isAuditColumn(plan.scopeColumn)) {
    throw new Error(
      `audit: scopeColumn ${plan.scopeColumn} is one of the table's own columns (${AUDIT_COLUMNS.join(", ")}).`,
    );
  }
  if (plan.schema.startsWith(RESERVED_SCHEMA_PREFIX)) {
    throw new Error(
      `audit: schema ${plan.schema} is a name Postgres reserves.`,
    );
  }
}

/**
 * With setsFrom the project's actor kinds are unknown here, so
 * sessionActorKind is checked by TypeScript in the generated file instead.
 */
function actorSets(
  answers: Answers,
): Pick<AuditPlan, "sets" | "sessionActorKind"> {
  const sessionActorKind = text(
    answers,
    "sessionActorKind",
    SINGLE_WORD,
    SINGLE_WORD_FORMAT,
  );
  const imported = parseSetsFrom(
    text(answers, "setsFrom", OPTIONAL_SETS_FROM, OPTIONAL_SETS_FROM_FORMAT),
  );
  if (imported !== null) return { sets: imported, sessionActorKind };

  const actorKinds = list(
    text(answers, "actorKinds", WORD_LIST, WORD_LIST_FORMAT),
  );
  if (!actorKinds.includes(sessionActorKind)) {
    throw new Error(
      `audit: sessionActorKind must be one of actorKinds (${actorKinds.join(", ")}), not ${sessionActorKind}.`,
    );
  }
  const sets = {
    source: AUDIT_SET_SOURCE.generated,
    surfaces: list(text(answers, "surfaces", WORD_LIST, WORD_LIST_FORMAT)),
    actorKinds,
  };
  return { sets, sessionActorKind };
}

/** Answers come back untyped from the manifest, so each is checked here too. */
export function resolveAudit(answers: Answers): AuditPlan {
  const table: AuditTablePlan = {
    tableName: text(answers, "tableName", TABLE_NAME, TABLE_NAME_FORMAT),
    scopeColumn: text(answers, "scopeColumn", IDENTIFIER, IDENTIFIER_FORMAT),
    schema: text(
      answers,
      "schema",
      OPTIONAL_IDENTIFIER,
      OPTIONAL_IDENTIFIER_FORMAT,
    ),
  };
  checkTable(table);
  return {
    ...table,
    scopeRequired: boolean(answers, "scopeRequired"),
    metadataMaxBytes: integer(answers, "metadataMaxBytes"),
    maxPageSize: integer(answers, "maxPageSize"),
    redactKeys: list(
      text(answers, "redactKeys", OPTIONAL_KEY_LIST, OPTIONAL_KEY_LIST_FORMAT),
    ),
    ...actorSets(answers),
    cursorKeyEnv: text(answers, "cursorKeyEnv", ENV_NAME, ENV_NAME_FORMAT),
  };
}
