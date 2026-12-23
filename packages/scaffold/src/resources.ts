/**
 * One thing a generator wrote into the project (`anbase generate resource
 * note`), recorded so a later run can refuse a duplicate and re-render it
 * from its answers. Not a module: a project holds many of one kind.
 */
export interface ResourceEntry {
  /** The generator that wrote it: `resource`. */
  generator: string;
  /** The generator's version at the time, for a later re-render. */
  version: string;
  generatedAt: string;
  answers: Record<string, unknown>;
}

/** A recorded name: a letter, then letters and digits, as generators name what they write. */
export const RESOURCE_RECORD_NAME = /^[A-Za-z][A-Za-z0-9]{0,63}$/;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** The entry `value` holds, or null when it is not one. */
export function parseResourceEntry(value: unknown): ResourceEntry | null {
  if (!isRecord(value)) return null;
  const { generator, version, generatedAt, answers } = value;
  const valid =
    typeof generator === "string" &&
    generator !== "" &&
    typeof version === "string" &&
    typeof generatedAt === "string" &&
    isRecord(answers);
  if (!valid) return null;
  return { generator, version, generatedAt, answers };
}
