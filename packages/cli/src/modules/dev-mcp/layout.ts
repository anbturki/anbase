import { BIOME_LINE_WIDTH } from "../biome";

/** Generated code laid out as the project's biome lays it out, so a re-apply compares equal. */
const INDENT = "  ";
const NODE_PROTOCOL = "node:";
const TYPE_PREFIX = "type ";

export function quoted(values: readonly string[]): string[] {
  return values.map((value) => JSON.stringify(value));
}

/** `[a, b]` on one line when `prefix` plus it fits the line width at `depth`, else one item per line. */
export function arrayLiteral(
  prefix: string,
  items: readonly string[],
  depth: number,
): string {
  const line = `${prefix}[${items.join(", ")}],`;
  if (`${INDENT.repeat(depth)}${line}`.length <= BIOME_LINE_WIDTH) return line;
  const inner = INDENT.repeat(depth + 1);
  const lines = items.map((item) => `${inner}${item},`).join("\n");
  return `${prefix}[\n${lines}\n${INDENT.repeat(depth)}],`;
}

export interface ImportLine {
  readonly names: readonly string[];
  readonly from: string;
}

// Biome's natural order: by letter ignoring case, an upper-case letter before its lower-case one.
function naturalCompare(a: string, b: string): number {
  const length = Math.min(a.length, b.length);
  for (let index = 0; index < length; index += 1) {
    const left = a.charAt(index);
    const right = b.charAt(index);
    if (left === right) continue;
    const folded = left.toLowerCase().localeCompare(right.toLowerCase());
    if (folded !== 0) return folded;
    return left === left.toUpperCase() ? -1 : 1;
  }
  return a.length - b.length;
}

/** An import name without its `type ` marker. */
export function bareName(name: string): string {
  return name.startsWith(TYPE_PREFIX) ? name.slice(TYPE_PREFIX.length) : name;
}

function importSource(line: ImportLine): string {
  const names = [...line.names].sort((a, b) =>
    naturalCompare(bareName(a), bareName(b)),
  );
  const single = `import { ${names.join(", ")} } from "${line.from}";`;
  if (single.length <= BIOME_LINE_WIDTH) return single;
  const listed = names.map((name) => `${INDENT}${name},`).join("\n");
  return `import {\n${listed}\n} from "${line.from}";`;
}

// node: built-ins, packages, then relative paths, each by specifier.
function importGroup(line: ImportLine): number {
  if (line.from.startsWith(NODE_PROTOCOL)) return 0;
  return line.from.startsWith(".") ? 2 : 1;
}

export function sortedImports(lines: readonly ImportLine[]): string {
  return [...lines]
    .sort(
      (a, b) => importGroup(a) - importGroup(b) || (a.from < b.from ? -1 : 1),
    )
    .map(importSource)
    .join("\n");
}
