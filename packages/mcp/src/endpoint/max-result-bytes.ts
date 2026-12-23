/**
 * A result cap must be a positive whole number: `Infinity`, `NaN`, zero or
 * a fraction would turn the cap off or refuse everything without saying so.
 * A tool's own cap may be higher or lower than the endpoint's.
 */
export function checkedMaxResultBytes(value: number, option: string): number {
  if (Number.isSafeInteger(value) && value > 0) return value;
  throw new RangeError(
    `${option} must be a positive whole number of bytes, not ${String(value)}.`,
  );
}
