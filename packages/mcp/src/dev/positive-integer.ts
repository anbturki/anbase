/** `value` when it is a whole number above zero; otherwise a RangeError naming `name`. */
export function positiveInteger(value: number, name: string): number {
  if (!Number.isInteger(value) || value < 1) {
    throw new RangeError(
      `${name} must be a positive whole number, not ${value}.`,
    );
  }
  return value;
}
