import type { JsonLine, JsonSpan } from "./json-highlight";

export const JSON_PATH_SEPARATOR = ".";
export const JSON_PATH_WILDCARD = "*";

interface OpenContainer {
  segments: string[];
  isArray: boolean;
  nextIndex: number;
}

const CLOSING_BRACKETS = ["}", "]"];

function opensArray(spans: JsonSpan[]): boolean {
  return spans.at(-1)?.text.trimEnd().endsWith("[") ?? false;
}

function isClosingLine(spans: JsonSpan[]): boolean {
  const first = spans[0];
  return (
    first?.kind === "punc" &&
    CLOSING_BRACKETS.some((bracket) => first.text.startsWith(bracket))
  );
}

function keyOf(spans: JsonSpan[]): string | undefined {
  const key = spans.find((span) => span.kind === "key");
  return key ? String(JSON.parse(key.text)) : undefined;
}

/**
 * The path of the value each line holds, as segments from the root: object keys, and array
 * indexes as decimal strings. A closing-bracket line has no path of its own.
 */
export function jsonLinePaths(lines: JsonLine[]): (string[] | undefined)[] {
  const stack: OpenContainer[] = [];

  return lines.map((line) => {
    stack.length = Math.min(stack.length, line.indent);
    if (isClosingLine(line.spans)) return undefined;

    const parent = stack.at(-1);
    const key = keyOf(line.spans);
    const segment = key ?? (parent?.isArray ? String(parent.nextIndex++) : "");
    const segments = parent ? [...parent.segments, segment] : [];

    if (line.closesAt != null) {
      stack.push({ segments, isArray: opensArray(line.spans), nextIndex: 0 });
    }
    return segments;
  });
}

export function formatJsonPath(segments: readonly string[]): string {
  return segments.join(JSON_PATH_SEPARATOR);
}

/**
 * Whether a value's path matches one of the patterns: dot-separated keys, `*` standing for
 * exactly one key or array index (`messages.*.content`).
 */
export function matchesJsonPath(
  segments: readonly string[],
  patterns: readonly string[],
): boolean {
  return patterns.some((pattern) => {
    const parts = pattern.split(JSON_PATH_SEPARATOR);
    return (
      parts.length === segments.length &&
      parts.every(
        (part, i) => part === JSON_PATH_WILDCARD || part === segments[i],
      )
    );
  });
}
