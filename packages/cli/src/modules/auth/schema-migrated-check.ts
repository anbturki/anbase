import type { DeepReadonly, Manifest, ProjectView } from "@anbase/scaffold";
import { AnswerError } from "../../answers";
import { resolveAudit } from "../audit/answers";
import { AUDIT_MODULE_ID } from "../audit/module-id";
import { AUDIT_SCHEMA_EXPORT, AUDIT_TABLE_EXPORT } from "../audit/sources";
import {
  DEFAULT_PG_SCHEMA,
  journalTags,
  snapshotTables,
} from "../db/migrations";
import type { SchemaFeatures } from "./schema-features";
import {
  additionalOf,
  columnNameOf,
  modelNameOf,
  snakeCase,
  tableNameOf,
} from "./schema-lookup";
import { AUTH_MODELS } from "./schema-models";
import type { SchemaNames } from "./schema-names";
import { generatedFields, generatedModels } from "./schema-names-check";

/** `<table>` -> column names, as drizzle-kit's newest snapshot has them. */
type MigratedTables = ReadonlyMap<string, ReadonlySet<string>>;

function columnsOf(table: unknown): Set<string> {
  if (typeof table !== "object" || table === null) return new Set();
  const columns: unknown = Reflect.get(table, "columns");
  if (typeof columns !== "object" || columns === null) return new Set();
  return new Set(Object.keys(columns));
}

export async function migratedTables(
  project: ProjectView,
): Promise<MigratedTables> {
  const tables = await snapshotTables(project, await journalTags(project));
  const migrated = new Map<string, ReadonlySet<string>>();
  const prefix = `${DEFAULT_PG_SCHEMA}.`;
  for (const [key, table] of Object.entries(tables ?? {})) {
    if (key.startsWith(prefix)) {
      migrated.set(key.slice(prefix.length), columnsOf(table));
    }
  }
  return migrated;
}

interface Sides {
  readonly from: SchemaNames;
  readonly to: SchemaNames;
  readonly features: SchemaFeatures;
  readonly migrated: MigratedTables;
}

function extraChanges(
  sides: Sides,
  model: (typeof AUTH_MODELS)[number],
): string[] {
  const table = tableNameOf(sides.from, model);
  const columns = sides.migrated.get(table) ?? new Set<string>();
  const next = additionalOf(sides.to, model);
  return additionalOf(sides.from, model).flatMap((field) => {
    const column = snakeCase(field.name);
    if (!columns.has(column)) return [];
    const kept = next.find((candidate) => candidate.name === field.name);
    if (kept === undefined)
      return [`${model}.${field.name} (column ${table}.${column} removed)`];
    if (kept.type !== field.type) {
      return [
        `${model}.${field.name} (column ${table}.${column} from ${field.type} to ${kept.type})`,
      ];
    }
    // SET NOT NULL fails while any existing row holds a null.
    if (kept.required && !field.required) {
      return [
        `${model}.${field.name} (column ${table}.${column} from optional to required)`,
      ];
    }
    return [];
  });
}

function changes(sides: Sides): string[] {
  const { from, to, migrated, features } = sides;
  const found: string[] = [];
  for (const model of generatedModels(features)) {
    const table = tableNameOf(from, model);
    const columns = migrated.get(table);
    if (columns === undefined) continue;
    if (tableNameOf(to, model) !== table) {
      found.push(`${model} (table ${table} -> ${tableNameOf(to, model)})`);
      continue;
    }
    for (const field of generatedFields(model, features)) {
      const column = columnNameOf(from, model, field);
      const next = columnNameOf(to, model, field);
      if (columns.has(column) && next !== column) {
        found.push(`${model}.${field} (column ${table}.${column} -> ${next})`);
      }
    }
    found.push(...extraChanges(sides, model));
  }
  return found;
}

// drizzle-kit asks whether each new table or column is "created or renamed
// from another" (drizzle-kit 0.31 bin.cjs:7478,7525) and anbase runs it
// unattended; a dropped or retyped column loses or recasts rows.
function refuseChanges(found: readonly string[]): void {
  if (!found.length) return;
  throw new AnswerError(
    `auth: the schema answers cannot change ${found.join(", ")}: drizzle-kit has already migrated it, and would ask whether it was created or renamed, which anbase cannot answer for you. Keep the recorded names and extra columns; names apply only to tables not migrated yet, and new extra columns may be added.`,
  );
}

function refuseForeignTables(sides: Sides): void {
  const auth = new Set(
    AUTH_MODELS.map((model) => tableNameOf(sides.from, model)),
  );
  for (const model of generatedModels(sides.features)) {
    const table = tableNameOf(sides.to, model);
    if (sides.migrated.has(table) && !auth.has(table)) {
      throw new AnswerError(
        `auth: ${model} would be table ${table}, which the database already holds for something else; pick another name.`,
      );
    }
  }
}

function refuseAuditNames(
  names: SchemaNames,
  features: SchemaFeatures,
  manifest: DeepReadonly<Manifest>,
): void {
  const audit = manifest.modules[AUDIT_MODULE_ID];
  if (audit === undefined) return;
  const exports = new Set([AUDIT_TABLE_EXPORT, AUDIT_SCHEMA_EXPORT]);
  const table = resolveAudit(audit.answers ?? {}).tableName;
  for (const model of generatedModels(features)) {
    const name = modelNameOf(names, model);
    const clash = exports.has(name) || tableNameOf(names, model) === table;
    if (clash) {
      throw new AnswerError(
        `auth: ${model} would be named ${name}, which the audit module's schema already uses; pick another name.`,
      );
    }
  }
}

/** Refuses changes drizzle-kit cannot apply unattended, and names the project already uses. */
export async function checkMigratedSchema(
  project: ProjectView,
  sides: Omit<Sides, "migrated">,
): Promise<void> {
  const full: Sides = { ...sides, migrated: await migratedTables(project) };
  refuseChanges(changes(full));
  refuseForeignTables(full);
  refuseAuditNames(sides.to, sides.features, project.manifest);
}
