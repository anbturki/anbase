import type { DevRow } from "./ports";

/** Columns of every base table, from information_schema. */
export const COLUMNS_SQL = `SELECT c.table_schema, c.table_name, c.column_name, c.data_type, c.udt_name, c.is_nullable, c.column_default
FROM information_schema.columns c
JOIN information_schema.tables t ON t.table_schema = c.table_schema AND t.table_name = c.table_name
WHERE t.table_type = 'BASE TABLE'
ORDER BY c.table_schema, c.table_name, c.ordinal_position`;

/** Primary keys, unique constraints and foreign keys, one row per column. */
export const CONSTRAINTS_SQL = `SELECT tc.table_schema, tc.table_name, tc.constraint_name, tc.constraint_type, kcu.column_name,
  ccu.table_schema AS ref_schema, ccu.table_name AS ref_table, ccu.column_name AS ref_column
FROM information_schema.table_constraints tc
JOIN information_schema.key_column_usage kcu
  ON kcu.constraint_schema = tc.constraint_schema AND kcu.constraint_name = tc.constraint_name
LEFT JOIN information_schema.constraint_column_usage ccu
  ON tc.constraint_type = 'FOREIGN KEY' AND ccu.constraint_schema = tc.constraint_schema AND ccu.constraint_name = tc.constraint_name
WHERE tc.constraint_type IN ('PRIMARY KEY', 'UNIQUE', 'FOREIGN KEY')
ORDER BY tc.table_schema, tc.table_name, tc.constraint_name, kcu.ordinal_position`;

export const INDEXES_SQL = `SELECT schemaname AS table_schema, tablename AS table_name, indexname, indexdef
FROM pg_indexes
ORDER BY schemaname, tablename, indexname`;

const CONSTRAINT_KIND = {
  primary: "PRIMARY KEY",
  unique: "UNIQUE",
  foreign: "FOREIGN KEY",
} as const;

const YES = "YES";

export interface DevColumn {
  name: string;
  type: string;
  nullable: boolean;
  default: string | null;
}

export interface DevKey {
  name: string;
  columns: string[];
}

export interface DevForeignKey extends DevKey {
  references: { schema: string; table: string; columns: string[] };
}

export interface DevTable {
  schema: string;
  name: string;
  columns: DevColumn[];
  primaryKey: string[];
  unique: DevKey[];
  foreignKeys: DevForeignKey[];
  indexes: { name: string; definition: string }[];
}

export interface SchemaRows {
  columns: readonly DevRow[];
  constraints: readonly DevRow[];
  indexes: readonly DevRow[];
}

export interface SchemaFilter {
  excludedSchemas: readonly string[];
  schema?: string;
  table?: string;
}

function text(row: DevRow, key: string): string {
  const value = row[key];
  return typeof value === "string" ? value : "";
}

function optionalText(row: DevRow, key: string): string | null {
  const value = row[key];
  return typeof value === "string" ? value : null;
}

function tableKey(row: DevRow): string {
  return `${text(row, "table_schema")}.${text(row, "table_name")}`;
}

function wanted(row: DevRow, filter: SchemaFilter): boolean {
  const schema = text(row, "table_schema");
  if (filter.excludedSchemas.includes(schema)) return false;
  if (filter.schema !== undefined && schema !== filter.schema) return false;
  return filter.table === undefined || text(row, "table_name") === filter.table;
}

function pushUnique(values: string[], value: string): void {
  if (value !== "" && !values.includes(value)) values.push(value);
}

function keyNamed<K extends DevKey>(
  keys: K[],
  name: string,
  create: () => K,
): K {
  const found = keys.find((key) => key.name === name);
  if (found !== undefined) return found;
  const made = create();
  keys.push(made);
  return made;
}

function addConstraint(table: DevTable, row: DevRow): void {
  const kind = text(row, "constraint_type");
  const name = text(row, "constraint_name");
  const column = text(row, "column_name");
  if (kind === CONSTRAINT_KIND.primary) {
    pushUnique(table.primaryKey, column);
    return;
  }
  if (kind === CONSTRAINT_KIND.unique) {
    pushUnique(
      keyNamed(table.unique, name, () => ({ name, columns: [] })).columns,
      column,
    );
    return;
  }
  const foreign = keyNamed(table.foreignKeys, name, () => ({
    name,
    columns: [],
    references: {
      schema: text(row, "ref_schema"),
      table: text(row, "ref_table"),
      columns: [],
    },
  }));
  pushUnique(foreign.columns, column);
  pushUnique(foreign.references.columns, text(row, "ref_column"));
}

/** The three information_schema reads grouped into one entry per table. */
export function describeTables(
  rows: SchemaRows,
  filter: SchemaFilter,
): DevTable[] {
  const tables = new Map<string, DevTable>();
  for (const row of rows.columns.filter((row) => wanted(row, filter))) {
    const key = tableKey(row);
    let table = tables.get(key);
    if (table === undefined) {
      table = {
        schema: text(row, "table_schema"),
        name: text(row, "table_name"),
        columns: [],
        primaryKey: [],
        unique: [],
        foreignKeys: [],
        indexes: [],
      };
      tables.set(key, table);
    }
    const udt = text(row, "udt_name");
    table.columns.push({
      name: text(row, "column_name"),
      type: udt === "" ? text(row, "data_type") : udt,
      nullable: text(row, "is_nullable") === YES,
      default: optionalText(row, "column_default"),
    });
  }
  for (const row of rows.constraints) {
    const table = tables.get(tableKey(row));
    if (table !== undefined) addConstraint(table, row);
  }
  for (const row of rows.indexes) {
    tables.get(tableKey(row))?.indexes.push({
      name: text(row, "indexname"),
      definition: text(row, "indexdef"),
    });
  }
  return [...tables.values()];
}
