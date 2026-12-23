import {
  applyKeyEdits,
  type Ctx,
  detectJsonIndent,
  KeyEditError,
} from "@anbase/scaffold";
import { MODULE_WARNING_CODE, warn } from "../warnings";
import {
  isRecord,
  type ManagedKeys,
  mergeWranglerConfig,
  WRANGLER_EDITOR,
  type WranglerFields,
  wranglerJson,
} from "./config";
import { configEdits } from "./config-edits";

async function readConfig(
  ctx: Ctx,
  path: string,
  owner: string,
): Promise<{ fields: WranglerFields; text: string } | undefined> {
  if (!(await ctx.exists(path))) return undefined;
  const text = await ctx.read(path);
  let parsed: unknown;
  try {
    parsed = Bun.JSONC.parse(text);
  } catch (err) {
    const reason = err instanceof Error ? err.message : String(err);
    throw new Error(
      `${owner}: ${path} is not valid JSONC (${reason}); fix it, then re-run.`,
    );
  }
  if (!isRecord(parsed)) {
    throw new Error(`${owner}: ${path} is not an object; fix it, then re-run.`);
  }
  return { fields: parsed, text };
}

function isPlainJson(text: string): boolean {
  try {
    JSON.parse(text);
    return true;
  } catch {
    return false;
  }
}

/**
 * The edit layer refuses a file it cannot edit exactly (a duplicated key,
 * say); such a file is rewritten whole as JSON in its own indentation.
 */
function rewritten(
  ctx: Ctx,
  path: string,
  text: string,
  merged: WranglerFields,
): string {
  if (!isPlainJson(text)) {
    warn(
      ctx,
      MODULE_WARNING_CODE.COMMENTS_DROPPED,
      `${path} is rewritten as plain JSON, so its comments are dropped; every key it had is kept.`,
    );
  }
  return wranglerJson(merged, detectJsonIndent(text));
}

async function applyEdits(
  ctx: Ctx,
  path: string,
  current: { fields: WranglerFields; text: string },
  wanted: WranglerFields,
): Promise<void> {
  const edits = configEdits(current.fields, wanted);
  if (!edits.length) return;
  let text: string;
  try {
    text = applyKeyEdits(WRANGLER_EDITOR, current.text, edits);
  } catch (error) {
    if (!(error instanceof KeyEditError)) throw error;
    text = rewritten(ctx, path, current.text, wanted);
  }
  await ctx.write(path, text, { overwrite: true });
}

/**
 * Writes the keys `generate` returns into the wrangler config at `path`,
 * keeping every key the project added. An existing file is edited key by
 * key, so its comments, indentation and key order stay; a file whose
 * managed keys already match is left byte for byte. `release` drops what
 * anbase wrote before and no longer generates, such as a named list entry.
 */
export async function writeManagedConfig(
  ctx: Ctx,
  path: string,
  owner: string,
  keys: ManagedKeys,
  generate: (current: WranglerFields) => WranglerFields,
  release: (current: WranglerFields) => WranglerFields = (fields) => fields,
): Promise<void> {
  const current = await readConfig(ctx, path, owner);
  const fields = release(current?.fields ?? {});
  const merged = mergeWranglerConfig(fields, generate(fields), keys, path);
  if (!current) {
    await ctx.write(path, wranglerJson(merged), { overwrite: true });
    return;
  }
  await applyEdits(ctx, path, current, merged);
}

/** Rewrites an existing wrangler config through `transform`, key by key; a missing file is left missing. */
export async function editWranglerConfig(
  ctx: Ctx,
  path: string,
  owner: string,
  transform: (current: WranglerFields) => WranglerFields,
): Promise<void> {
  const current = await readConfig(ctx, path, owner);
  if (!current) return;
  await applyEdits(ctx, path, current, transform(current.fields));
}
