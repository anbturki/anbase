import { SEEDED_HEADER } from "../../../modules/extension";
import { ANBASE_DB_PACKAGE } from "../../../modules/paths";
import type { ResourceIdKind } from "../answers";
import {
  DEFAULT_KIND,
  FIELD_TYPE,
  type Field,
  type FieldType,
} from "../fields";
import { POSTGRES_IDENTIFIER_MAX } from "../names";
import {
  CREATED_AT_KEY,
  ID_KEY,
  indent,
  literal,
  type RenderContext,
} from "./context";

/**
 * Timestamps at millisecond precision, as `@anbase/db`'s own `timestamps`:
 * a `Date` cannot hold Postgres' default microseconds, so a cursor on more
 * digits would skip rows.
 */
const TIMESTAMP_OPTIONS = '{ withTimezone: true, mode: "date", precision: 3 }';

const PG_CORE = "drizzle-orm/pg-core";
const INDEX_BUILDER = "index";
const UNIQUE_INDEX_BUILDER = "uniqueIndex";
const TABLE_BUILDER = "pgTable";
const TIMESTAMPS_HELPER = "timestamps";
const SOFT_DELETE_HELPER = "softDelete";
/** Each id kind's primary key: the `@anbase/db` helper that writes it. */
const ID_COLUMNS = {
  uuid: { helper: "primaryId", call: "primaryId()" },
} as const satisfies Record<ResourceIdKind, { helper: string; call: string }>;

/** An index name longer than Postgres keeps, so the generator refuses rather than let it be cut. */
export class IdentifierTooLongError extends Error {}

function columnCall(field: Field): string {
  const args = [literal(field.column)];
  if (field.type === FIELD_TYPE.timestamp) args.push(TIMESTAMP_OPTIONS);
  let call = `${field.type}(${args.join(", ")})`;
  if (!field.nullable) call += ".notNull()";
  const fallback = field.default;
  if (fallback?.kind === DEFAULT_KIND.literal) {
    call += `.default(${literal(fallback.value)})`;
  } else if (fallback?.kind === DEFAULT_KIND.generated) {
    call +=
      field.type === FIELD_TYPE.uuid ? ".defaultRandom()" : ".defaultNow()";
  }
  return call;
}

function checkedName(name: string): string {
  if (name.length > POSTGRES_IDENTIFIER_MAX) {
    throw new IdentifierTooLongError(
      `The index name ${name} is longer than Postgres' ${POSTGRES_IDENTIFIER_MAX} characters; pick a shorter plural or field name.`,
    );
  }
  return name;
}

interface IndexLine {
  readonly builder: string;
  readonly line: string;
}

function indexLines(context: RenderContext): IndexLine[] {
  const { resource, names } = context;
  const leading = resource.scopeKey === undefined ? [] : [resource.scopeKey];
  const on = (keys: readonly string[]) =>
    keys.map((key) => `table.${key}`).join(", ");
  const lines: IndexLine[] = [];
  const keyset = [...leading];
  if (resource.answers.timestamps) keyset.push(CREATED_AT_KEY);
  if (keyset.length) {
    const name = checkedName(`${names.table}_keyset_idx`);
    lines.push({
      builder: INDEX_BUILDER,
      line: `${INDEX_BUILDER}(${literal(name)}).on(${on([...keyset, ID_KEY])}),`,
    });
  }
  for (const field of resource.fields) {
    if (field.unique) {
      const name = checkedName(`${names.table}_${field.column}_key`);
      lines.push({
        builder: UNIQUE_INDEX_BUILDER,
        line: `${UNIQUE_INDEX_BUILDER}(${literal(name)}).on(${on([...leading, field.name])}),`,
      });
    } else if (field.index) {
      const name = checkedName(`${names.table}_${field.column}_idx`);
      lines.push({
        builder: INDEX_BUILDER,
        line: `${INDEX_BUILDER}(${literal(name)}).on(${on([...leading, field.name])}),`,
      });
    }
  }
  return lines;
}

function pgCoreImports(
  context: RenderContext,
  indexes: readonly IndexLine[],
): string[] {
  const builders = new Set<string>([TABLE_BUILDER]);
  const types = new Set<FieldType>(
    context.resource.fields.map((field) => field.type),
  );
  if (context.resource.scopeKey !== undefined) types.add(FIELD_TYPE.text);
  for (const type of types) builders.add(type);
  for (const index of indexes) builders.add(index.builder);
  return [...builders].sort();
}

function dbHelperImports(context: RenderContext): string[] {
  const helpers: string[] = [ID_COLUMNS[context.resource.answers.id].helper];
  if (context.resource.answers.softDelete) helpers.push(SOFT_DELETE_HELPER);
  if (context.resource.answers.timestamps) helpers.push(TIMESTAMPS_HELPER);
  return helpers;
}

function columnLines(context: RenderContext): string[] {
  const { resource } = context;
  const lines = [`${ID_KEY}: ${ID_COLUMNS[resource.answers.id].call},`];
  if (resource.scopeKey !== undefined && resource.scopeColumn !== undefined) {
    lines.push(
      `${resource.scopeKey}: text(${literal(resource.scopeColumn)}).notNull(),`,
    );
  }
  for (const field of resource.fields) {
    lines.push(`${field.name}: ${columnCall(field)},`);
  }
  if (resource.answers.timestamps) lines.push(`...${TIMESTAMPS_HELPER},`);
  if (resource.answers.softDelete) lines.push(`...${SOFT_DELETE_HELPER},`);
  return lines;
}

/** `packages/db/src/schemas/<name>.ts`: the table drizzle-kit migrates. */
export function tableSource(context: RenderContext): string {
  const { names } = context;
  const indexes = indexLines(context);
  const extras = indexes.length
    ? `,\n  (table) => [\n${indent(
        indexes.map((index) => index.line),
        2,
      )}\n  ]`
    : "";
  return `${SEEDED_HEADER}
import { ${dbHelperImports(context).join(", ")} } from "${ANBASE_DB_PACKAGE}";
import { ${pgCoreImports(context, indexes).join(", ")} } from "${PG_CORE}";

export const ${names.pluralCamel} = ${TABLE_BUILDER}(
  ${literal(names.table)},
  {
${indent(columnLines(context), 2)}
  }${extras},
);

export type ${names.pascal} = typeof ${names.pluralCamel}.$inferSelect;
`;
}
