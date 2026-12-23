/** A Terraform expression written as it is: a reference, a function call, a `for`. */
export interface HclExpression {
  readonly expression: string;
}

/** An object constructor, `{ key = value }`, keys in the order given. */
export interface HclObject {
  readonly entries: readonly HclAttribute[];
}

export type HclValue =
  | string
  | number
  | boolean
  | HclExpression
  | HclObject
  | readonly HclValue[];

/** An attribute whose value is `undefined` is left out, so the provider decides. */
export interface HclAttribute {
  readonly kind: "attribute";
  readonly key: string;
  readonly value: HclValue | undefined;
}

export interface HclBlock {
  readonly kind: "block";
  readonly type: string;
  readonly labels: readonly string[];
  readonly body: readonly HclItem[];
}

interface HclBlank {
  readonly kind: "blank";
}

interface HclComment {
  readonly kind: "comment";
  readonly text: string;
}

export type HclItem = HclAttribute | HclBlock | HclBlank | HclComment;

const INDENT = "  ";

const BARE_KEY = /^[A-Za-z_][A-Za-z0-9_]*$/;

export function attr(key: string, value: HclValue | undefined): HclAttribute {
  return { kind: "attribute", key, value };
}

export function block(
  type: string,
  labels: readonly string[],
  body: readonly HclItem[],
): HclBlock {
  return { kind: "block", type, labels, body };
}

export function expr(expression: string): HclExpression {
  return { expression };
}

export function obj(entries: readonly HclAttribute[]): HclObject {
  return { entries };
}

export const BLANK: HclBlank = { kind: "blank" };

export function comment(text: string): HclComment {
  return { kind: "comment", text };
}

function isExpression(value: HclValue): value is HclExpression {
  return typeof value === "object" && "expression" in value;
}

function isList(value: HclValue): value is readonly HclValue[] {
  return Array.isArray(value);
}

// HCL reads ${ and %{ inside a quoted string as a template.
function quoted(text: string): string {
  return JSON.stringify(text).replace(
    /([$%])\{/g,
    (_match, sign: string) => `${sign}${sign}{`,
  );
}

function present(entries: readonly HclAttribute[]): HclAttribute[] {
  return entries.filter((entry) => entry.value !== undefined);
}

function renderList(values: readonly HclValue[]): string {
  const rendered = values.map((value) => {
    const text = renderValue(value, "");
    if (text.includes("\n")) {
      throw new Error("An HCL list holds single-line values only.");
    }
    return text;
  });
  return `[${rendered.join(", ")}]`;
}

function renderValue(value: HclValue, indent: string): string {
  if (typeof value === "string") return quoted(value);
  if (typeof value === "number" || typeof value === "boolean") {
    return String(value);
  }
  if (isList(value)) return renderList(value);
  if (isExpression(value)) return value.expression;
  const entries = present(value.entries);
  if (!entries.length) return "{}";
  return `{\n${renderItems(entries, `${indent}${INDENT}`)}${indent}}`;
}

function objectKey(key: string): string {
  return BARE_KEY.test(key) ? key : quoted(key);
}

function isSingleLine(item: HclItem, indent: string): item is HclAttribute {
  if (item.kind !== "attribute" || item.value === undefined) return false;
  return !renderValue(item.value, indent).includes("\n");
}

// `terraform fmt` aligns the `=` of each run of consecutive single-line attributes.
function alignmentWidths(items: readonly HclItem[], indent: string): number[] {
  const widths = items.map(() => 0);
  let start = 0;
  const close = (end: number) => {
    const run = items.slice(start, end);
    const width = Math.max(
      0,
      ...run.map((item) =>
        item.kind === "attribute" ? objectKey(item.key).length : 0,
      ),
    );
    for (let index = start; index < end; index++) widths[index] = width;
  };
  items.forEach((item, index) => {
    if (isSingleLine(item, indent)) return;
    close(index);
    start = index + 1;
  });
  close(items.length);
  return widths;
}

function renderItem(item: HclItem, indent: string, width: number): string {
  switch (item.kind) {
    case "blank":
      return "\n";
    case "comment":
      return `${indent}# ${item.text}\n`;
    case "attribute": {
      const value = item.value === undefined ? "" : item.value;
      const key = objectKey(item.key).padEnd(width);
      return `${indent}${key} = ${renderValue(value, indent)}\n`;
    }
    case "block": {
      const labels = item.labels.map((label) => ` ${quoted(label)}`).join("");
      const body = renderItems(item.body, `${indent}${INDENT}`);
      if (body === "") return `${indent}${item.type}${labels} {}\n`;
      return `${indent}${item.type}${labels} {\n${body}${indent}}\n`;
    }
  }
}

// Blank lines at either end of a body, or doubled, are dropped, as `terraform fmt` does.
function tidy(items: readonly HclItem[]): HclItem[] {
  const kept = items.filter(
    (item) => item.kind !== "attribute" || item.value !== undefined,
  );
  const tidied: HclItem[] = [];
  for (const item of kept) {
    const previous = tidied.at(-1);
    const redundantBlank =
      item.kind === "blank" &&
      (previous === undefined || previous.kind === "blank");
    if (!redundantBlank) tidied.push(item);
  }
  while (tidied.at(-1)?.kind === "blank") tidied.pop();
  return tidied;
}

function renderItems(items: readonly HclItem[], indent: string): string {
  const tidied = tidy(items);
  const widths = alignmentWidths(tidied, indent);
  return tidied
    .map((item, index) => renderItem(item, indent, widths[index] ?? 0))
    .join("");
}

/** A `.tf` file: the top-level blocks one blank line apart, each comment kept with the block after it. */
export function hclFile(blocks: readonly HclItem[]): string {
  const spaced: HclItem[] = [];
  for (const item of blocks) {
    if (spaced.at(-1)?.kind === "block") spaced.push(BLANK);
    spaced.push(item);
  }
  return renderItems(spaced, "");
}

/** A block's body with a blank line between each group of items, dropping empty groups. */
export function sections(
  ...groups: readonly (readonly HclItem[])[]
): HclItem[] {
  const out: HclItem[] = [];
  for (const group of groups) {
    const items = group.filter(
      (item) => item.kind !== "attribute" || item.value !== undefined,
    );
    if (!items.length) continue;
    if (out.length) out.push(BLANK);
    out.push(...items);
  }
  return out;
}
