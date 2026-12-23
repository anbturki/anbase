import {
  editOf,
  KEY_CHANGE_OP,
  type KeyEdit,
  KeyEditError,
  type KeyEditor,
  type KeyMergeChange,
  type KeyPath,
  mergeKeyTexts,
  placedEdits,
  setEdit,
} from "../edit";
import {
  DEFAULT_NEW_KEY_PLACEMENT,
  type FileResolutions,
  isAncestor,
  type KeyChange,
  NEW_KEY_PLACEMENT,
  type NewKeyPlacement,
  PATCH_STATUS,
  type PatchAdapter,
  type PatchOutcome,
  type PatchSides,
  type PatchStatus,
  RESOLUTION,
  type Resolution,
} from "./port";

const PLAIN_SEGMENT = /^[A-Za-z_$][\w$-]*$/;

/** `exports["./sent-links"]`, `scripts.dev`, `send_email[0].name`. */
export function formatKeyPath(path: KeyPath): string {
  return path
    .map((segment, i) => {
      if (typeof segment === "number") return `[${segment}]`;
      if (!PLAIN_SEGMENT.test(segment)) return `[${JSON.stringify(segment)}]`;
      return i === 0 ? segment : `.${segment}`;
    })
    .join("");
}

/**
 * A per-key `--keep` settles any change to that key; a per-key `--take` and
 * a whole-file resolution settle conflicts only, since every other change is
 * already anbase's side.
 */
function resolutionFor(
  change: KeyChange,
  resolutions: FileResolutions,
): Resolution | undefined {
  const byKey = resolutions.keys.get(formatKeyPath(change.path));
  if (byKey === RESOLUTION.keep) return byKey;
  if (change.op !== KEY_CHANGE_OP.conflict) return undefined;
  return byKey ?? resolutions.file;
}

function isApplied(change: KeyChange): boolean {
  if (change.resolution === RESOLUTION.take) return true;
  return (
    change.op !== KEY_CHANGE_OP.conflict && change.resolution === undefined
  );
}

function statusOf(
  changes: readonly KeyChange[],
  write: string | undefined,
): PatchStatus {
  if (changes.some((c) => c.op === KEY_CHANGE_OP.conflict)) {
    return PATCH_STATUS.conflict;
  }
  return write === undefined ? PATCH_STATUS.unchanged : PATCH_STATUS.patch;
}

/**
 * With no true ancestor a kept value may be one an older render wrote, so it
 * is stored as anbase's: the next upgrade offers the new value again as an
 * update instead of treating the old one as a local edit for good.
 */
function keptBase(
  editor: KeyEditor,
  sides: PatchSides,
  changes: readonly KeyChange[],
): string | undefined {
  if (isAncestor(sides.base)) return undefined;
  const kept = changes.filter(
    (c) =>
      c.op === KEY_CHANGE_OP.conflict &&
      c.resolution === RESOLUTION.keep &&
      c.local !== undefined,
  );
  if (!kept.length) return undefined;
  const asBase = kept.map((c) => setEdit(c.path, c.local));
  return editor.apply(sides.next, asBase, { template: sides.next });
}

function mergeBase(sides: PatchSides) {
  if (!sides.base) return null;
  return { value: sides.base.text, ancestor: isAncestor(sides.base) };
}

/** `local` taking `next`'s side of `changes`, new keys placed per `placement`. */
export function mergeEdits(
  editor: KeyEditor,
  texts: { local: string; next: string },
  changes: readonly KeyMergeChange[],
  placement: NewKeyPlacement,
): KeyEdit[] {
  const local = editor.parse(texts.local);
  const atEnd = placement === NEW_KEY_PLACEMENT.end;
  if (atEnd || !local) return changes.map(editOf);
  return placedEdits(changes, local, (parent) =>
    editor.keys(texts.next, parent),
  );
}

function planKeys(
  editor: KeyEditor,
  sides: PatchSides,
  placement: NewKeyPlacement,
): PatchOutcome | null {
  const planned = mergeKeyTexts(editor, {
    local: sides.local,
    next: sides.next,
    base: mergeBase(sides),
    normalize: sides.toScope,
  });
  if (!planned) return null;
  const changes: KeyChange[] = planned.map((change) => ({
    ...change,
    resolution: resolutionFor(change, sides.resolutions),
  }));
  const edits = mergeEdits(editor, sides, changes.filter(isApplied), placement);
  const options = { template: sides.next, origin: sides.base?.text };
  const write = edits.length
    ? editor.apply(sides.local, edits, options)
    : undefined;
  const blocked = changes.some(
    (c) => c.op === KEY_CHANGE_OP.conflict && c.resolution === undefined,
  );
  return {
    status: statusOf(changes, write),
    changes,
    write,
    base: keptBase(editor, sides, changes),
    blocked,
  };
}

/**
 * The text fallback merged a file that should be `editor`'s format (the
 * render parses) into text that is not: a conflict instead, settled like a
 * text file's (`--take` writes the render, `--keep` leaves the file).
 */
async function unparseableMerge(
  editor: KeyEditor,
  sides: PatchSides,
  outcome: PatchOutcome,
): Promise<PatchOutcome> {
  const merged = outcome.write;
  if (merged === undefined || merged === sides.next) return outcome;
  if (editor.parse(merged) || !editor.parse(sides.next)) return outcome;
  const resolution = sides.resolutions.file;
  return {
    status: PATCH_STATUS.conflict,
    changes: [],
    diff: await sides.merger.diff(sides.local, sides.next, sides.path),
    write: resolution === RESOLUTION.take ? sides.next : undefined,
    blocked: resolution === undefined,
    resolution,
  };
}

/**
 * A key format's adapter. Text the editor cannot parse, or an edit it
 * cannot make exactly (`KeyEditError`), goes to `fallback`; a fallback
 * merge that no longer parses as the format is a conflict, so nothing
 * unverified is ever written.
 */
export function keyAdapter(
  editor: KeyEditor,
  fallback: PatchAdapter,
  placement: NewKeyPlacement = DEFAULT_NEW_KEY_PLACEMENT,
): PatchAdapter {
  return {
    format: editor.format,
    async plan(sides: PatchSides): Promise<PatchOutcome> {
      try {
        const outcome = planKeys(editor, sides, placement);
        if (outcome) return outcome;
      } catch (error) {
        if (!(error instanceof KeyEditError)) throw error;
      }
      return await unparseableMerge(editor, sides, await fallback.plan(sides));
    },
  };
}
