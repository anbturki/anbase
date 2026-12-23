import { AnswerError } from "../../answers";

// A JS identifier drizzle's generator can export (better-auth's drizzle
// generator writes `export const <modelName> = pgTable("<snake_case>", ...)`
// and `<fieldName>: text("<snake_case>")`): lowercase camelCase or
// snake_case words, so the SQL name follows by one rule. A capital is
// followed by a lowercase letter: better-auth's toSnakeCase splits "V2" in
// keyV2 into two words (@better-auth/core utils/string.mjs WORD_PATTERN).
export const IDENTIFIER =
  "[a-z][a-z0-9]*(?:(?:_[a-z0-9]+)*|(?:[A-Z][a-z][a-z0-9]*)*)";

export const NAME_FORMAT =
  "a name is lowercase camelCase or snake_case such as workspaceMember";

export function oneOf(values: readonly string[]): string {
  return `(?:${values.join("|")})`;
}

export function answerList(entry: string): RegExp {
  return new RegExp(`^(?:${entry}(?:,${entry})*)?$`);
}

export function failAnswer(key: string, format: string, value: unknown): never {
  throw new AnswerError(
    `auth: ${key} must be ${format}, not ${String(value)}.`,
  );
}

/** `<target>=<rest>` pairs of a list answer, each target named once. */
export function answerEntries(
  key: string,
  value: unknown,
  pattern: RegExp,
  format: string,
): [string, string][] {
  if (value === undefined || value === null) return [];
  if (typeof value !== "string" || !pattern.test(value)) {
    failAnswer(key, format, value);
  }
  if (value === "") return [];
  const pairs = value.split(",").map((entry): [string, string] => {
    const at = entry.indexOf("=");
    return [entry.slice(0, at), entry.slice(at + 1)];
  });
  const targets = pairs.map(([target]) => target);
  const twice = targets.filter((target, i) => targets.indexOf(target) !== i);
  if (twice.length) {
    throw new AnswerError(
      `auth: ${key} names ${twice.join(", ")} more than once.`,
    );
  }
  return pairs;
}
