import {
  applyKeyEdits,
  type KeyEdit,
  type KeyPath,
  type KeyPosition,
  removeEdit,
  setEdit,
} from "@anbase/scaffold";
import { isRecord, WRANGLER_EDITOR, type WranglerFields } from "./config";
import { NAMED_BINDING_LISTS, NESTED_NAMED_LISTS } from "./named-lists";

function definedFields(fields: WranglerFields): [string, unknown][] {
  return Object.entries(fields).filter(([, value]) => value !== undefined);
}

/** The value as JSON holds it: a nested undefined field is left out, as `wranglerJson` leaves it. */
function asJson(value: unknown): unknown {
  return JSON.parse(JSON.stringify(value));
}

/**
 * Appends top-level fields to a JSONC document through the edit layer, so its
 * comments and layout stay as they are. Nothing to append returns it unchanged.
 */
export function appendTopLevelFields(
  jsonc: string,
  fields: WranglerFields,
): string {
  const edits = definedFields(fields).map(([key, value]) =>
    setEdit([key], asJson(value)),
  );
  return applyKeyEdits(WRANGLER_EDITOR, jsonc, edits);
}

/**
 * A new key goes after the key `wanted` lists before it, which exists by
 * the time its edit applies; the first one goes before the first key the
 * file already has, so leading keys stay first.
 */
function positionOf(
  keys: readonly string[],
  index: number,
  current: WranglerFields,
): KeyPosition | undefined {
  const previous = keys[index - 1];
  if (previous !== undefined) return { after: previous };
  const next = keys.find((key) => Object.hasOwn(current, key));
  return next === undefined ? undefined : { before: next };
}

/** The field naming an item of the list at `key` when anbase owns its items one by one. */
function itemNameField(path: KeyPath, key: string): string | undefined {
  const named = NAMED_BINDING_LISTS.get(key);
  if (named !== undefined) return named;
  const parent = path.at(-1);
  if (typeof parent !== "string") return undefined;
  const nested = NESTED_NAMED_LISTS.get(parent);
  return nested?.list === key ? nested.name : undefined;
}

function itemName(item: unknown, field: string): string | undefined {
  if (!isRecord(item)) return undefined;
  const name = item[field];
  return typeof name === "string" ? name : undefined;
}

/** Whether `wanted` starts with `current`'s `kept` items, by name, in order. */
function keepsOrder(
  current: readonly unknown[],
  wanted: readonly unknown[],
  kept: readonly number[],
  field: string,
): boolean {
  if (kept.length > wanted.length) return false;
  return kept.every((index, at) => {
    const before = current[index];
    const after = wanted[at];
    const name = itemName(before, field);
    if (name !== itemName(after, field)) return false;
    return (
      name !== undefined || JSON.stringify(before) === JSON.stringify(after)
    );
  });
}

/**
 * The edits turning a named list into `wanted` item by item: the items
 * `wanted` drops, from the last; each kept item that changed, field by
 * field; then the new ones, appended. So a change to anbase's entry leaves
 * the project's entries, and the comments and layout around them, as they
 * are. Null when `wanted` is not the list in that shape (an item moved, or
 * two share a name), so the caller writes the list whole.
 */
function listEdits(
  current: readonly unknown[],
  wanted: readonly unknown[],
  path: KeyPath,
  field: string,
): KeyEdit[] | null {
  const names = new Set(wanted.map((item) => itemName(item, field)));
  const kept = current.flatMap((item, index) => {
    const name = itemName(item, field);
    return name === undefined || names.has(name) ? [index] : [];
  });
  if (!keepsOrder(current, wanted, kept, field)) return null;
  const edits: KeyEdit[] = [];
  for (let index = current.length - 1; index >= 0; index--) {
    if (!kept.includes(index)) edits.push(removeEdit([...path, index]));
  }
  kept.forEach((index, at) => {
    const before = current[index];
    const after = asJson(wanted[at]);
    if (JSON.stringify(before) === JSON.stringify(after)) return;
    if (isRecord(before) && isRecord(after)) {
      edits.push(...configEdits(before, after, [...path, at]));
      return;
    }
    edits.push(setEdit([...path, at], after));
  });
  wanted.slice(kept.length).forEach((item, offset) => {
    edits.push(setEdit([...path, kept.length + offset], asJson(item)));
  });
  return edits;
}

function namedListEdits(
  current: unknown,
  wanted: unknown,
  path: KeyPath,
  key: string,
): KeyEdit[] | null {
  const field = itemNameField(path, key);
  const lists = Array.isArray(current) && Array.isArray(wanted);
  if (field === undefined || !lists) return null;
  return listEdits(current, wanted, [...path, key], field);
}

/**
 * The edits turning `current` into `wanted` (a `mergeWranglerConfig`
 * result): removals, then each changed or new key in `wanted`'s order.
 * Objects on both sides are edited key by key, and a list anbase owns
 * entry by entry (`send_email`, `services`, ...) item by item, so the
 * project's keys, entries and the comments around them stay.
 */
export function configEdits(
  current: WranglerFields,
  wanted: WranglerFields,
  path: KeyPath = [],
): KeyEdit[] {
  const edits: KeyEdit[] = [];
  for (const key of Object.keys(current)) {
    if (!Object.hasOwn(wanted, key)) edits.push(removeEdit([...path, key]));
  }
  const keys = Object.keys(wanted);
  keys.forEach((key, index) => {
    const next = wanted[key];
    const exists = Object.hasOwn(current, key);
    const existing = current[key];
    if (exists && isRecord(existing) && isRecord(next)) {
      edits.push(...configEdits(existing, next, [...path, key]));
      return;
    }
    const items = exists && namedListEdits(existing, next, path, key);
    if (items) {
      edits.push(...items);
      return;
    }
    if (exists && JSON.stringify(existing) === JSON.stringify(next)) return;
    const position = exists ? undefined : positionOf(keys, index, current);
    edits.push(setEdit([...path, key], asJson(next), position));
  });
  return edits;
}
