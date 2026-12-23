import { CAMEL_NAME, snakeCase } from "./names";

/** The column types a field may have, each a drizzle `pg-core` builder of the same name. */
export const FIELD_TYPES = [
  "text",
  "integer",
  "boolean",
  "timestamp",
  "uuid",
  "jsonb",
] as const;
export type FieldType = (typeof FIELD_TYPES)[number];
export const FIELD_TYPE = {
  text: "text",
  integer: "integer",
  boolean: "boolean",
  timestamp: "timestamp",
  uuid: "uuid",
  jsonb: "jsonb",
} as const satisfies { readonly [T in FieldType]: T };

export const FIELD_MODIFIERS = ["unique", "index", "default"] as const;
export type FieldModifier = (typeof FIELD_MODIFIERS)[number];
export const FIELD_MODIFIER = {
  unique: "unique",
  index: "index",
  default: "default",
} as const satisfies { readonly [M in FieldModifier]: M };

/** A column default: a literal value, or the database's own (`now()`, a random UUID). */
export const DEFAULT_KINDS = ["literal", "generated"] as const;
export type DefaultKind = (typeof DEFAULT_KINDS)[number];
export const DEFAULT_KIND = {
  literal: "literal",
  generated: "generated",
} as const satisfies { readonly [K in DefaultKind]: K };

export type FieldDefault =
  | {
      readonly kind: typeof DEFAULT_KIND.literal;
      readonly value: string | number | boolean;
    }
  | { readonly kind: typeof DEFAULT_KIND.generated };

export interface Field {
  /** The property: `dueAt`. */
  readonly name: string;
  /** The column: `due_at`. */
  readonly column: string;
  readonly type: FieldType;
  readonly nullable: boolean;
  readonly unique: boolean;
  readonly index: boolean;
  readonly default?: FieldDefault;
}

export const FIELD_SEPARATOR = ",";
const PART_SEPARATOR = ":";
const NULLABLE_SUFFIX = "?";
const DEFAULT_PREFIX = `${FIELD_MODIFIER.default}=`;

/** Columns every resource table may already have, so a field cannot take their names. */
export const RESERVED_FIELD_NAMES = [
  "id",
  "createdAt",
  "updatedAt",
  "deletedAt",
] as const;

/** What `default=` takes per type; text stays free of separators so the answer splits cleanly. */
const DEFAULT_RULES: Readonly<
  Record<
    FieldType,
    { readonly pattern: RegExp; readonly format: string } | null
  >
> = {
  text: {
    pattern: /^[A-Za-z0-9 ._-]{0,100}$/,
    format: "letters, digits, spaces, . _ -",
  },
  integer: { pattern: /^-?\d{1,9}$/, format: "a whole number" },
  boolean: { pattern: /^(?:true|false)$/, format: "true or false" },
  timestamp: { pattern: /^now$/, format: "now" },
  uuid: { pattern: /^random$/, format: "random" },
  jsonb: null,
};

export const FIELDS_FORMAT = `comma-separated <name>:<type>[?][:unique][:index][:default=<value>] with <name> camelCase and <type> one of ${FIELD_TYPES.join(", ")} (? makes it nullable)`;

export class FieldSpecError extends Error {}

function isFieldType(value: string): value is FieldType {
  return FIELD_TYPES.some((type) => type === value);
}

function defaultOf(type: FieldType, raw: string, field: string): FieldDefault {
  const rule = DEFAULT_RULES[type];
  if (rule === null) {
    throw new FieldSpecError(
      `field ${field}: a ${type} column takes no default.`,
    );
  }
  if (!rule.pattern.test(raw)) {
    throw new FieldSpecError(
      `field ${field}: default=${raw} is not a ${type} default; it takes ${rule.format}.`,
    );
  }
  if (type === FIELD_TYPE.timestamp || type === FIELD_TYPE.uuid) {
    return { kind: DEFAULT_KIND.generated };
  }
  if (type === FIELD_TYPE.integer) {
    return { kind: DEFAULT_KIND.literal, value: Number(raw) };
  }
  if (type === FIELD_TYPE.boolean) {
    return { kind: DEFAULT_KIND.literal, value: raw === String(true) };
  }
  return { kind: DEFAULT_KIND.literal, value: raw };
}

function typeOf(
  raw: string,
  field: string,
): { type: FieldType; nullable: boolean } {
  const nullable = raw.endsWith(NULLABLE_SUFFIX);
  const type = nullable ? raw.slice(0, -NULLABLE_SUFFIX.length) : raw;
  if (!isFieldType(type)) {
    throw new FieldSpecError(
      `field ${field}: "${type}" is not a type; use one of ${FIELD_TYPES.join(", ")}.`,
    );
  }
  return { type, nullable };
}

function parseField(spec: string): Field {
  const [name = "", rawType = "", ...modifiers] = spec.split(PART_SEPARATOR);
  if (!CAMEL_NAME.test(name)) {
    throw new FieldSpecError(
      `field "${spec}": the name must be camelCase (a lowercase letter, then letters and digits, at most 40).`,
    );
  }
  const { type, nullable } = typeOf(rawType, name);
  let field: Field = {
    name,
    column: snakeCase(name),
    type,
    nullable,
    unique: false,
    index: false,
  };
  for (const modifier of modifiers) {
    if (modifier === FIELD_MODIFIER.unique) field = { ...field, unique: true };
    else if (modifier === FIELD_MODIFIER.index)
      field = { ...field, index: true };
    else if (modifier.startsWith(DEFAULT_PREFIX)) {
      const value = modifier.slice(DEFAULT_PREFIX.length);
      field = { ...field, default: defaultOf(type, value, name) };
    } else {
      throw new FieldSpecError(
        `field ${name}: unknown modifier "${modifier}"; use unique, index or default=<value>.`,
      );
    }
  }
  return field;
}

/** The fields of a `fields` answer, refusing a reserved or repeated name. */
export function parseFields(
  raw: string,
  reserved: readonly string[],
): readonly Field[] {
  const specs = raw.split(FIELD_SEPARATOR).map((spec) => spec.trim());
  if (specs.some((spec) => spec === "")) {
    throw new FieldSpecError(`fields takes ${FIELDS_FORMAT}, not "${raw}".`);
  }
  const fields = specs.map(parseField);
  const names = new Set<string>();
  for (const field of fields) {
    const taken = reserved.includes(field.name) || names.has(field.name);
    if (taken) {
      throw new FieldSpecError(
        `field ${field.name}: the name is taken; ${reserved.join(", ")} are the table's own and each field is named once.`,
      );
    }
    names.add(field.name);
  }
  return fields;
}

/** A required field: the body must carry it. */
export function isRequired(field: Field): boolean {
  return !field.nullable && field.default === undefined;
}
