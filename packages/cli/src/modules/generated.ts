import { type Ctx, readsAsGenerated } from "@anbase/scaffold";
import { MODULE_WARNING_CODE, warn } from "./warnings";

/**
 * Rewrites a generated file only while it still reads as `from` (or one of
 * several generated versions) or `to`, in any layout, so a project's own
 * edits are never overwritten. True when the file now reads `to`.
 */
export async function replaceGenerated(
  ctx: Ctx,
  path: string,
  from: string | readonly string[],
  to: string,
): Promise<boolean> {
  if (!(await ctx.exists(path))) return false;
  const current = await ctx.read(path);
  if (current === ctx.laidOut(path, to)) return true;
  const generated: readonly string[] = typeof from === "string" ? [from] : from;
  if (!readsAsGenerated(ctx, path, current, [...generated, to])) {
    warn(
      ctx,
      MODULE_WARNING_CODE.EDIT_KEPT,
      `${path} has local changes; leaving it untouched.`,
    );
    return false;
  }
  await ctx.write(path, to, { overwrite: true });
  return true;
}

/** Deletes the file at `path` while it still reads as the generated `content`; false when it is absent or edited. */
export async function deleteGenerated(
  ctx: Ctx,
  path: string,
  content: string,
): Promise<boolean> {
  if (!(await ctx.exists(path))) return false;
  const current = await ctx.read(path);
  if (!readsAsGenerated(ctx, path, current, [content])) return false;
  await ctx.deleteFile(path);
  return true;
}

/**
 * Writes a render: a new file always, an existing one only while it still
 * reads what the previous render wrote, so a project's edits are kept. A file
 * the render no longer holds is deleted only while unedited.
 */
export async function syncGeneratedFiles(
  ctx: Ctx,
  next: ReadonlyMap<string, string>,
  previous: ReadonlyMap<string, string>,
): Promise<void> {
  for (const [path, content] of next) {
    if (!(await ctx.exists(path))) {
      await ctx.write(path, content);
      continue;
    }
    const before = previous.get(path);
    await replaceGenerated(
      ctx,
      path,
      before === undefined ? [] : [before],
      content,
    );
  }
  for (const [path, content] of previous) {
    if (next.has(path) || !(await ctx.exists(path))) continue;
    if (!(await deleteGenerated(ctx, path, content))) {
      warn(
        ctx,
        MODULE_WARNING_CODE.REMOVED_FILE_KEPT,
        `${path} is no longer generated and has local changes; leaving it in place.`,
      );
    }
  }
}
