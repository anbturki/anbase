import {
  type AppendOnlyOperation,
  isAppendOnlyOperation,
} from "./append-only-operations";

export const APPEND_ONLY_HEADER = "-- anbase:append-only ";

/**
 * What one append-only migration leaves in place: `<schema>.<table>` keys,
 * and the operations a table's guard leaves alone (absent: none).
 */
export interface AppendOnlyState {
  readonly tables: readonly string[];
  readonly allowed?: Readonly<Record<string, readonly AppendOnlyOperation[]>>;
}

function isStringList(value: unknown): value is string[] {
  return (
    Array.isArray(value) && value.every((item) => typeof item === "string")
  );
}

function knownOperations(value: unknown): AppendOnlyOperation[] {
  if (!Array.isArray(value)) return [];
  return value.filter(
    (item): item is AppendOnlyOperation =>
      typeof item === "string" && isAppendOnlyOperation(item),
  );
}

// Lenient: a hand-edited or newer `allowed` never hides the tables a
// migration guards. A table whose entry does not read counts as allowing
// nothing, so a changed answer is refused rather than trusted.
function toAllowed(
  value: unknown,
): Record<string, AppendOnlyOperation[]> | undefined {
  if (typeof value !== "object" || value === null) return undefined;
  const allowed: Record<string, AppendOnlyOperation[]> = {};
  for (const [key, operations] of Object.entries(value)) {
    const known = knownOperations(operations);
    if (known.length) allowed[key] = known;
  }
  return allowed;
}

function toState(value: unknown): AppendOnlyState | null {
  if (typeof value !== "object" || value === null) return null;
  if (!("tables" in value) || !isStringList(value.tables)) return null;
  const allowed = toAllowed("allowed" in value ? value.allowed : undefined);
  return { tables: value.tables, allowed };
}

export function appendOnlyHeader(state: AppendOnlyState): string {
  return `${APPEND_ONLY_HEADER}${JSON.stringify(state)}`;
}

/** The state an append-only migration records on its first line; null for any other file. */
export function parseAppendOnlyHeader(sql: string): AppendOnlyState | null {
  const firstLine = sql.split("\n", 1)[0] ?? "";
  if (!firstLine.startsWith(APPEND_ONLY_HEADER)) return null;
  try {
    return toState(JSON.parse(firstLine.slice(APPEND_ONLY_HEADER.length)));
  } catch {
    return null;
  }
}
