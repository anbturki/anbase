import {
  isAncestor,
  PATCH_FORMAT,
  PATCH_STATUS,
  type PatchAdapter,
  type PatchOutcome,
  type PatchSides,
  RESOLUTION,
} from "../port";

const UNCHANGED: PatchOutcome = {
  status: PATCH_STATUS.unchanged,
  changes: [],
  blocked: false,
};

async function patched(
  sides: PatchSides,
  write: string,
): Promise<PatchOutcome> {
  const diff = await sides.merger.diff(sides.local, write, sides.path);
  return {
    status: PATCH_STATUS.patch,
    changes: [],
    write,
    diff,
    blocked: false,
  };
}

/**
 * `take` writes the render. `keep` leaves the file, and the render stays the
 * ancestor even without a true one: a render never holds what an upstream
 * generator wrote (create-next-app's `.gitignore` lines), so storing the
 * local copy instead would let the next upgrade replace the whole file.
 */
async function conflicted(sides: PatchSides): Promise<PatchOutcome> {
  const diff = await sides.merger.diff(sides.local, sides.next, sides.path);
  const resolution = sides.resolutions.file;
  const conflict: PatchOutcome = {
    status: PATCH_STATUS.conflict,
    changes: [],
    diff,
    blocked: resolution === undefined,
    resolution,
  };
  if (resolution === RESOLUTION.take) return { ...conflict, write: sides.next };
  return conflict;
}

/**
 * A file with no key structure (a code file such as next.config.ts). It
 * changes only when a base proves the local copy was not edited, or when a
 * true ancestor lets the edits merge cleanly.
 */
export const textAdapter: PatchAdapter = {
  format: PATCH_FORMAT.text,

  async plan(sides) {
    const { next, base } = sides;
    const local = sides.toScope(sides.local);
    if (local === next) {
      if (sides.local === next) return UNCHANGED;
      return await patched(sides, next);
    }
    if (!base) return await conflicted(sides);
    const ancestor = sides.toScope(base.text);
    if (local === ancestor) return await patched(sides, next);
    if (!isAncestor(base)) return await conflicted(sides);
    if (ancestor === next) return UNCHANGED;

    const merged = await sides.merger.merge({
      local,
      base: ancestor,
      other: next,
    });
    if (merged.conflicts > 0) return await conflicted(sides);
    return await patched(sides, merged.content);
  },
};
