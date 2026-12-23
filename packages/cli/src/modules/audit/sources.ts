import { posix } from "node:path";
import { AUTH_CONFIG_FILE, AUTH_CONFIG_PATH } from "../auth/files";
import { BACKEND_DIR, DB_SCHEMAS_DIR } from "../paths";
import type { AuditPlan, AuditSchemaPlan } from "./answers";
import { AUDIT_SET_SOURCE, type AuditSets } from "./sets";

/** The schema file audit writes into the db package's schemas directory. */
export const AUDIT_SCHEMA_FILE = "audit";
export const AUDIT_SCHEMA_PATH = `${DB_SCHEMAS_DIR}/${AUDIT_SCHEMA_FILE}.ts`;

const LIB_DIR = `${BACKEND_DIR}/src/lib`;
export const AUDIT_PORT_PATH = `${LIB_DIR}/audit.ts`;
export const SESSION_ACTOR_PATH = `${LIB_DIR}/audit-actor.ts`;

export const AUDIT_TABLE_EXPORT = "auditEvents";
export const AUDIT_SCHEMA_EXPORT = "auditSchema";

function stringList(values: readonly string[]): string {
  return `[${values.map((value) => JSON.stringify(value)).join(", ")}]`;
}

function tableOptions(plan: AuditSchemaPlan, schemaRef: string | null): string {
  const lines = [
    `  tableName: ${JSON.stringify(plan.tableName)},`,
    `  scopeColumn: ${JSON.stringify(plan.scopeColumn)},`,
  ];
  if (schemaRef !== null) lines.push(`  schema: ${schemaRef},`);
  if (plan.scopeRequired) lines.push("  scopeRequired: true,");
  return lines.join("\n");
}

// drizzle-kit emits CREATE SCHEMA only for a pgSchema the schema files export
// (drizzle-kit 0.31 bin.cjs prepareFromExports), so the schema is exported too.
export function auditSchemaFile(plan: AuditSchemaPlan): string {
  if (plan.schema === "") {
    return `import { createAuditTable } from "@anbase/audit";

// Append-only: triggers in the audit migration refuse UPDATE, DELETE and TRUNCATE.
export const ${AUDIT_TABLE_EXPORT} = createAuditTable({
${tableOptions(plan, null)}
});
`;
  }
  return `import { createAuditTable } from "@anbase/audit";
import { pgSchema } from "drizzle-orm/pg-core";

export const ${AUDIT_SCHEMA_EXPORT} = pgSchema(${JSON.stringify(plan.schema)});

// Append-only: triggers in the audit migration refuse UPDATE, DELETE and TRUNCATE.
export const ${AUDIT_TABLE_EXPORT} = createAuditTable({
${tableOptions(plan, `${AUDIT_SCHEMA_EXPORT}.schemaName`)}
});
`;
}

export interface AuditPortSourceOptions {
  readonly plan: AuditPlan;
  readonly dbPackage: string;
}

function setsImport(sets: AuditSets): string {
  if (sets.source === AUDIT_SET_SOURCE.generated) return "";
  const specifiers = [
    `  ${sets.actorKindsExport} as AUDIT_ACTOR_KINDS,`,
    `  ${sets.surfacesExport} as AUDIT_SURFACES,`,
  ].sort();
  return `import {
${specifiers.join("\n")}
} from ${JSON.stringify(sets.module)};
`;
}

function setsDeclaration(sets: AuditSets): string {
  if (sets.source === AUDIT_SET_SOURCE.imported) {
    return `export { AUDIT_ACTOR_KINDS, AUDIT_SURFACES };
export type AuditSurface = (typeof AUDIT_SURFACES)[number];
export type AuditActorKind = (typeof AUDIT_ACTOR_KINDS)[number];`;
  }
  return `export const AUDIT_SURFACES = ${stringList(sets.surfaces)} as const;
export type AuditSurface = (typeof AUDIT_SURFACES)[number];

export const AUDIT_ACTOR_KINDS = ${stringList(sets.actorKinds)} as const;
export type AuditActorKind = (typeof AUDIT_ACTOR_KINDS)[number];`;
}

function eventFields(plan: AuditPlan): string {
  const lines = [
    "  surface: AuditSurface;",
    "  actor: { kind: AuditActorKind; id: string };",
  ];
  if (plan.scopeRequired) lines.push("  scopeId: string;");
  return lines.join("\n");
}

export function auditPortFile(options: AuditPortSourceOptions): string {
  const { plan, dbPackage } = options;
  return `import {
  type AuditEventInput,
  type AuditPort,
  createAuditPort,
  type DrizzlePostgresAuditExecutor,
} from "@anbase/audit";
import { createKeysetCursorCodec } from "@anbase/db";
import { loadEnv } from "@anbase/env";
import { ${AUDIT_TABLE_EXPORT}, database } from "${dbPackage}";
import { z } from "zod";
${setsImport(plan.sets)}
const env = loadEnv(
  z.object({
    // 32 random bytes, base64: openssl rand -base64 32
    ${plan.cursorKeyEnv}: z.string().min(1),
  }),
);

${setsDeclaration(plan.sets)}

/** An event this project records, limited to its own surfaces and actor kinds. */
export type AppAuditEvent = AuditEventInput & {
${eventFields(plan)}
};

const cursorCodec = createKeysetCursorCodec(env.${plan.cursorKeyEnv});

/**
 * The audit log on the current database client (on a Worker, the request's
 * own), or on \`executor\`: a transaction the caller opened, so its reads and
 * writes see that transaction's rows and commit or roll back with it.
 */
export function auditLog(
  executor: DrizzlePostgresAuditExecutor = database.db,
): AuditPort<DrizzlePostgresAuditExecutor> {
  return createAuditPort({
    adapter: "drizzle-postgres",
    options: {
      db: executor,
      table: ${AUDIT_TABLE_EXPORT},
      cursorCodec,
      maxPageSize: ${plan.maxPageSize},
    },
    metadataMaxBytes: ${plan.metadataMaxBytes},
    redactKeys: ${stringList(plan.redactKeys)},
  });
}

type Transaction = Parameters<Parameters<typeof database.db.transaction>[0]>[0];

export type RecordAuditEvent = (event: AppAuditEvent) => Promise<void>;

/**
 * Runs \`work\` in one transaction; every event it records commits or rolls
 * back with the writes it describes.
 */
export function auditedTransaction<T>(
  work: (tx: Transaction, record: RecordAuditEvent) => Promise<T>,
): Promise<T> {
  return database.db.transaction((tx) =>
    work(tx, (event) => auditLog(tx).append(event)),
  );
}
`;
}

function specifierFromSessionActor(path: string): string {
  const from = posix.dirname(SESSION_ACTOR_PATH);
  const to = path.replace(/\.ts$/, "");
  const relative = posix.relative(from, to);
  return relative.startsWith(".") ? relative : `./${relative}`;
}

// With imported sets the kind is checked against the project's own set here,
// since the CLI cannot see it.
function sessionActorKind(plan: AuditPlan): string {
  const kind = JSON.stringify(plan.sessionActorKind);
  if (plan.sets.source === AUDIT_SET_SOURCE.generated) return kind;
  return `${kind} satisfies AuditActorKind`;
}

function actorKindImport(plan: AuditPlan): string {
  if (plan.sets.source === AUDIT_SET_SOURCE.generated) return "";
  return `import type { AuditActorKind } from "${specifierFromSessionActor(AUDIT_PORT_PATH)}";
`;
}

export function sessionActorFile(plan: AuditPlan): string {
  const { exported } = AUTH_CONFIG_FILE;
  return `import type { AuditActor } from "@anbase/audit";
${actorKindImport(plan)}import { ${exported} } from "${specifierFromSessionActor(AUTH_CONFIG_PATH)}";

/** The signed-in user behind a request, as an audit actor; null when signed out. */
export async function sessionActor(headers: Headers): Promise<AuditActor | null> {
  const session = await ${exported}.api.getSession({ headers });
  if (session === null) return null;
  return { kind: ${sessionActorKind(plan)}, id: session.user.id };
}
`;
}
