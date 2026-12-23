type JsonRecord = Record<string, unknown>;

export interface RawNode {
  type: string;
  attrs: JsonRecord | undefined;
  marks: readonly unknown[];
  content: readonly unknown[];
  text: string | undefined;
}

export interface RawMark {
  type: string;
  attrs: JsonRecord | undefined;
}

const NONE: readonly unknown[] = [];

function isRecord(value: unknown): value is JsonRecord {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function recordOrUndefined(value: unknown): JsonRecord | undefined {
  return isRecord(value) ? value : undefined;
}

function listOrNone(value: unknown): readonly unknown[] {
  return Array.isArray(value) ? value : NONE;
}

export function readNode(value: unknown): RawNode | null {
  if (!isRecord(value) || typeof value.type !== "string") return null;
  return {
    type: value.type,
    attrs: recordOrUndefined(value.attrs),
    marks: listOrNone(value.marks),
    content: listOrNone(value.content),
    text: typeof value.text === "string" ? value.text : undefined,
  };
}

export function readMark(value: unknown): RawMark | null {
  if (!isRecord(value) || typeof value.type !== "string") return null;
  return { type: value.type, attrs: recordOrUndefined(value.attrs) };
}

export function stringAttr(
  attrs: JsonRecord | undefined,
  name: string,
): string | null {
  const value = attrs?.[name];
  return typeof value === "string" ? value : null;
}
