export type YamlScalar = string | number | boolean | null;

/** A scalar with a comment after it on the same line: `uses: <ref>@<sha> # v7.0.1`. */
export interface YamlCommented {
  readonly kind: "commented";
  readonly value: YamlScalar;
  readonly comment: string;
}

/** Keys in insertion order. `spaced` puts a blank line between entries; `lead` is a comment line above it in a list. */
export interface YamlMap {
  readonly kind: "map";
  readonly entries: readonly (readonly [string, YamlNode])[];
  readonly spaced: boolean;
  readonly lead: string | undefined;
}

export type YamlNode =
  | YamlScalar
  | YamlCommented
  | YamlMap
  | readonly YamlNode[];

/** A map from an object, dropping `undefined` values so optional keys read as data. */
export function map(
  entries: Readonly<Record<string, YamlNode | undefined>>,
  options: { readonly spaced?: boolean; readonly lead?: string } = {},
): YamlMap {
  const kept: (readonly [string, YamlNode])[] = [];
  for (const [key, value] of Object.entries(entries)) {
    if (value !== undefined) kept.push([key, value]);
  }
  return {
    kind: "map",
    entries: kept,
    spaced: options.spaced ?? false,
    lead: options.lead,
  };
}

export function commented(value: YamlScalar, comment: string): YamlCommented {
  return { kind: "commented", value, comment };
}

const INDENT = "  ";

// YAML 1.1 booleans and nulls that GitHub's parser would read as non-strings.
const RESERVED = /^(?:true|false|null|~|yes|no|on|off|y|n)$/i;
const NUMBER_LIKE = /^[-+.]?\d/;
const INDICATOR = /^[-?:,[\]{}#&*!|>'"%@`]/;

function isPlain(text: string): boolean {
  if (text === "" || text !== text.trim() || text.includes("\n")) return false;
  if (INDICATOR.test(text) || RESERVED.test(text) || NUMBER_LIKE.test(text)) {
    return false;
  }
  return !text.includes(": ") && !text.includes(" #") && !text.endsWith(":");
}

function scalar(value: YamlScalar): string {
  if (value === null) return "";
  if (typeof value !== "string") return String(value);
  return isPlain(value) ? value : JSON.stringify(value);
}

function isMap(node: YamlNode): node is YamlMap {
  return (
    typeof node === "object" &&
    node !== null &&
    "kind" in node &&
    node.kind === "map"
  );
}

function isCommented(node: YamlNode): node is YamlCommented {
  return (
    typeof node === "object" &&
    node !== null &&
    "kind" in node &&
    node.kind === "commented"
  );
}

function isList(node: YamlNode): node is readonly YamlNode[] {
  return Array.isArray(node);
}

function isMultiline(node: YamlNode): node is string {
  return typeof node === "string" && node.includes("\n");
}

function blockLiteral(text: string, indent: string): string[] {
  const body = text.endsWith("\n") ? text.slice(0, -1) : text;
  if (body.startsWith(" ")) {
    throw new Error("a block literal cannot start with a space");
  }
  const chomp = text.endsWith("\n") ? "|" : "|-";
  return [
    chomp,
    ...body.split("\n").map((line) => (line === "" ? "" : `${indent}${line}`)),
  ];
}

/** `key: value` lines for one entry; nested nodes go on the lines after it. */
function entryLines(key: string, value: YamlNode, indent: string): string[] {
  const head = `${indent}${scalar(key)}:`;
  if (isMultiline(value)) {
    const [chomp, ...body] = blockLiteral(value, `${indent}${INDENT}`);
    return [`${head} ${chomp}`, ...body];
  }
  if (isCommented(value)) {
    return [`${head} ${scalar(value.value)} # ${value.comment}`];
  }
  if (isMap(value)) {
    if (!value.entries.length) return [`${head} {}`];
    return [head, ...mapLines(value, `${indent}${INDENT}`)];
  }
  if (isList(value)) {
    if (!value.length) return [`${head} []`];
    return [head, ...listLines(value, `${indent}${INDENT}`)];
  }
  const text = scalar(value);
  return [text === "" ? head : `${head} ${text}`];
}

function mapLines(node: YamlMap, indent: string): string[] {
  const lines: string[] = [];
  node.entries.forEach(([key, value], index) => {
    if (node.spaced && index > 0) lines.push("");
    lines.push(...entryLines(key, value, indent));
  });
  return lines;
}

function listItemLines(item: YamlNode, indent: string): string[] {
  const dash = `${indent}- `;
  if (isMap(item)) {
    if (!item.entries.length) return [`${dash}{}`];
    const nested = mapLines(item, `${indent}${INDENT}`);
    const [first = "", ...rest] = nested;
    const lead = item.lead === undefined ? [] : [`${indent}# ${item.lead}`];
    return [...lead, `${dash}${first.trimStart()}`, ...rest];
  }
  if (isMultiline(item)) {
    const [chomp, ...body] = blockLiteral(item, `${indent}${INDENT}`);
    return [`${dash}${chomp}`, ...body];
  }
  if (isCommented(item)) {
    return [`${dash}${scalar(item.value)} # ${item.comment}`];
  }
  if (isList(item)) {
    throw new Error("nested lists are not generated");
  }
  return [`${dash}${scalar(item)}`];
}

function listLines(items: readonly YamlNode[], indent: string): string[] {
  return items.flatMap((item) => listItemLines(item, indent));
}

/** A whole document from its top-level map, ending in a newline. */
export function yamlDocument(
  root: YamlMap,
  header: readonly string[] = [],
): string {
  const comments = header.map((line) => `# ${line}`);
  return `${[...comments, ...mapLines(root, "")].join("\n")}\n`;
}
