import { deleteBase, deleteBaseTree, readBase, writeBase } from "../../base";
import { CTX_TARGET, type Ctx } from "../../ctx";
import { exists, read } from "../../files";
import { applyTouches, FILE_TOUCH_OP, type FileTouch } from "../../ledger";
import { FILE_KIND } from "../../manifest";
import { recordedSeededPaths } from "../../seeded-removal";
import { OWNERSHIP_MODE } from "../modes";
import type { OwnershipPolicy } from "../port";

/**
 * The base must record what anbase generated, not what the user wrote. When
 * a module edits an owned file the user had already changed, the edited
 * result mixes both, so the old base is kept: the module's edit then shows
 * up on both sides of the next upgrade's merge, which resolves cleanly.
 */
async function snapshotBase(ctx: Ctx, path: string): Promise<void> {
  const entry = ctx.manifest.files[path];
  const file = ctx.resolve(path);
  // A patched file's base is the render `upgrade --apply` stored; a module
  // edit here cannot replace it, and deleting it would leave the next upgrade
  // with no ancestor.
  if (entry?.kind === FILE_KIND.patched) return;
  if (entry?.kind !== FILE_KIND.owned || !(await exists(file))) {
    await deleteBase(ctx.cwd, path);
    return;
  }
  const previous = await readBase(ctx.cwd, path);
  const before = ctx.ledger.preImage(path);
  const untouchedByUser =
    previous === null || before == null || before === previous;
  if (untouchedByUser) {
    await writeBase(ctx.cwd, path, await read(file));
    return;
  }
  ctx.log.debug(`keeping the previous base of ${path}: it had local edits`);
}

async function syncBase(
  ctx: Ctx,
  touches: readonly FileTouch[],
): Promise<void> {
  if (ctx.target !== CTX_TARGET.disk) return;
  const written = new Set<string>();
  for (const touch of touches) {
    switch (touch.op) {
      case FILE_TOUCH_OP.delete:
        await deleteBase(ctx.cwd, touch.path);
        break;
      case FILE_TOUCH_OP.deleteTree:
        await deleteBaseTree(ctx.cwd, touch.path);
        break;
      case FILE_TOUCH_OP.write:
      case FILE_TOUCH_OP.rewrite:
      case FILE_TOUCH_OP.patch:
      case FILE_TOUCH_OP.seed:
      case FILE_TOUCH_OP.adopt:
        written.add(touch.path);
        break;
    }
  }
  for (const path of written) await snapshotBase(ctx, path);
}

/** Each file's kind in the manifest and its stored base, for `anbase upgrade`'s merge. */
export const managedOwnership: OwnershipPolicy = {
  mode: OWNERSHIP_MODE.managed,
  record: applyTouches,
  syncBases: syncBase,
  async seededPaths(lookup) {
    return recordedSeededPaths(lookup.manifest, lookup.moduleId);
  },
};
