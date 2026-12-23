import { FIELD_TYPE, type Field } from "../fields";
import { indent, literal, type RenderContext } from "./context";

const SAMPLE_DATE = "2026-01-01T00:00:00.000Z";
const UNIQUE_INTEGER_RANGE = 1_000_000_000;

/** A value for `field` in a test body; unique fields get a fresh one per call. */
export function sampleOf(field: Field): string {
  switch (field.type) {
    case FIELD_TYPE.text:
      if (field.unique) return `\`sample-\${crypto.randomUUID()}\``;
      return literal(`sample ${field.name}`);
    case FIELD_TYPE.integer:
      if (field.unique)
        return `Math.floor(Math.random() * ${UNIQUE_INTEGER_RANGE})`;
      return "1";
    case FIELD_TYPE.boolean:
      return "true";
    case FIELD_TYPE.timestamp:
      return `new Date(${literal(SAMPLE_DATE)})`;
    case FIELD_TYPE.uuid:
      return "crypto.randomUUID()";
    case FIELD_TYPE.jsonb:
      return "{ sample: true }";
  }
}

/** A field an update test can change and read back, with the value it changes to. */
export function updateOf(
  fields: readonly Field[],
): { field: Field; value: string } | undefined {
  for (const field of fields) {
    if (field.unique) continue;
    if (field.type === FIELD_TYPE.text)
      return { field, value: literal("changed") };
    if (field.type === FIELD_TYPE.integer) return { field, value: "2" };
    if (field.type === FIELD_TYPE.boolean) return { field, value: "false" };
  }
  return undefined;
}

export function sampleInput(fields: readonly Field[]): string {
  const lines = fields.map((field) => `${field.name}: ${sampleOf(field)},`);
  return `function sampleInput() {
  return {
${indent(lines, 2)}
  };
}`;
}

export function cleanup(context: RenderContext): string {
  const table = context.names.pluralCamel;
  return `const created: string[] = [];

afterAll(async () => {
  if (created.length) {
    await database.db.delete(${table}).where(inArray(${table}.id, created));
  }
});`;
}

export const DATABASE_NOTE =
  "// Runs against DATABASE_URL: migrate it first (bun run db:migrate in the db package).";
