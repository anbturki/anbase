import { join } from "node:path";
import { assertInsideProject, exists, normalizePath, read } from "./files";
import {
  FILE_KIND,
  forgetFile,
  forgetFilesUnder,
  type Manifest,
  markAdopted,
  recordFile,
} from "./manifest";

/**
 * `write` replaces a file whole; `rewrite` replaces it after reading it, so
 * the result depends on what was there before. `seed` writes a file only
 * when it is absent and hands it to the project; `adopt` hands over a file
 * the project already had at that path, which anbase never deletes.
 */
export const FILE_TOUCH_OPS = [
  "write",
  "rewrite",
  "patch",
  "seed",
  "adopt",
  "delete",
  "delete-tree",
] as const;
export type FileTouchOp = (typeof FILE_TOUCH_OPS)[number];

export const FILE_TOUCH_OP = {
  write: "write",
  rewrite: "rewrite",
  patch: "patch",
  seed: "seed",
  adopt: "adopt",
  delete: "delete",
  deleteTree: "delete-tree",
} as const satisfies Record<string, FileTouchOp>;

export interface FileTouch {
  op: FileTouchOp;
  path: string;
}

/** `noteWrite` and `touch` throw `PathOutsideProjectError` for a path that leaves the project, before recording it. */
export interface FileLedger {
  noteRead(path: string): void;
  noteWrite(path: string): Promise<void>;
  touch(op: FileTouchOp, path: string): Promise<void>;
  /** Drain the touches recorded since the last call; reads reset too, so they scope to one module. */
  take(): FileTouch[];
  /** Content before the first touch this session: `null` when absent, `undefined` when never touched. */
  preImage(path: string): string | null | undefined;
}

export function createFileLedger(cwd: string): FileLedger {
  const touches: FileTouch[] = [];
  const reads = new Set<string>();
  const preImages = new Map<string, string | null>();

  async function capture(path: string): Promise<void> {
    if (preImages.has(path)) return;
    const file = join(cwd, path);
    preImages.set(path, (await exists(file)) ? await read(file) : null);
  }

  return {
    noteRead(path) {
      reads.add(normalizePath(path));
    },

    async noteWrite(path) {
      await assertInsideProject(cwd, path);
      const normalized = normalizePath(path);
      const op = reads.has(normalized)
        ? FILE_TOUCH_OP.rewrite
        : FILE_TOUCH_OP.write;
      await capture(normalized);
      touches.push({ op, path: normalized });
    },

    async touch(op, path) {
      await assertInsideProject(cwd, path);
      const normalized = normalizePath(path);
      if (op !== FILE_TOUCH_OP.deleteTree) await capture(normalized);
      touches.push({ op, path: normalized });
    },

    take() {
      reads.clear();
      return touches.splice(0);
    },

    preImage(path) {
      return preImages.get(normalizePath(path));
    },
  };
}

export function applyTouches(
  manifest: Manifest,
  moduleId: string,
  touches: readonly FileTouch[],
): void {
  for (const touch of touches) {
    switch (touch.op) {
      case FILE_TOUCH_OP.delete:
        forgetFile(manifest, touch.path);
        break;
      case FILE_TOUCH_OP.deleteTree:
        forgetFilesUnder(manifest, touch.path);
        break;
      case FILE_TOUCH_OP.write:
        recordFile(manifest, touch.path, moduleId, FILE_KIND.owned);
        break;
      case FILE_TOUCH_OP.rewrite:
        recordFile(
          manifest,
          touch.path,
          moduleId,
          manifest.files[touch.path]?.kind ?? FILE_KIND.patched,
        );
        break;
      case FILE_TOUCH_OP.patch:
        recordFile(manifest, touch.path, moduleId, FILE_KIND.patched);
        break;
      case FILE_TOUCH_OP.seed:
        recordFile(manifest, touch.path, moduleId, FILE_KIND.seeded);
        break;
      case FILE_TOUCH_OP.adopt:
        recordFile(manifest, touch.path, moduleId, FILE_KIND.seeded);
        markAdopted(manifest, touch.path);
        break;
    }
  }
}
