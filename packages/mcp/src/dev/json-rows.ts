import type { DevRow } from "./ports";

type JsonCell =
  | string
  | number
  | boolean
  | null
  | JsonCell[]
  | { [key: string]: JsonCell };

const HEX_RADIX = 16;
const HEX_WIDTH = 2;
const BYTEA_PREFIX = "\\x";

function hex(bytes: Uint8Array): string {
  const digits = Array.from(bytes, (byte) =>
    byte.toString(HEX_RADIX).padStart(HEX_WIDTH, "0"),
  );
  return `${BYTEA_PREFIX}${digits.join("")}`;
}

/** A cell as JSON can carry it: bigints as strings, dates as ISO strings, bytes as Postgres hex. */
export function jsonCell(value: unknown): JsonCell {
  if (value === null || value === undefined) return null;
  if (typeof value === "bigint") return value.toString();
  if (value instanceof Date) return value.toISOString();
  if (value instanceof Uint8Array) return hex(value);
  if (Array.isArray(value)) return value.map(jsonCell);
  if (typeof value === "object") {
    return Object.fromEntries(
      Object.entries(value).map(([key, cell]) => [key, jsonCell(cell)]),
    );
  }
  if (
    typeof value === "string" ||
    typeof value === "number" ||
    typeof value === "boolean"
  ) {
    return value;
  }
  return String(value);
}

export function jsonRow(row: DevRow): Record<string, JsonCell> {
  return Object.fromEntries(
    Object.entries(row).map(([column, cell]) => [column, jsonCell(cell)]),
  );
}
