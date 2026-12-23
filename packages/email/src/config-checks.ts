import { InvalidEmailConfigError } from "./errors";

/** Refuses at construction what would otherwise fail only on the first send. */
export function requireNonEmpty(
  adapter: string,
  fields: Readonly<Record<string, string>>,
): void {
  const empty = Object.entries(fields)
    .filter(([, value]) => value.trim() === "")
    .map(([name]) => name);
  if (!empty.length) return;
  throw new InvalidEmailConfigError(
    `${adapter}: ${empty.join(", ")} must not be empty`,
  );
}

export const POSITIVE_INTEGER_UNITS = [
  "milliseconds",
  "entries",
  "characters",
] as const;

export type PositiveIntegerUnit = (typeof POSITIVE_INTEGER_UNITS)[number];

export function requirePositiveInteger(
  adapter: string,
  name: string,
  value: number,
  unit: PositiveIntegerUnit,
): number {
  if (Number.isSafeInteger(value) && value > 0) return value;
  throw new InvalidEmailConfigError(
    `${adapter}: ${name} must be a positive whole number of ${unit}, not ${value}`,
  );
}
