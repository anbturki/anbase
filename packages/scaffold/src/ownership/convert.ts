import { join } from "node:path";
import { BASE_DIR } from "../base";
import { deleteDir, exists, read } from "../files";
import {
  FILE_KIND,
  type FileKind,
  filesOfKind,
  type Manifest,
  writeManifest,
} from "../manifest";
import { hasConflictMarkers } from "../merge";
import { OWNERSHIP_MODE, ownershipOf } from "./modes";

/** What converting a managed project to create-once changes; no project file is touched. */
export interface CreateOnceConversion {
  /** Already create-once with no stored bases left: nothing to do. */
  readonly done: boolean;
  /** Recorded files by kind, all of which become the project's. */
  readonly files: Readonly<Record<FileKind, number>>;
  /** Files under `.anbase/base` the conversion deletes. */
  readonly bases: number;
  /** Owned or patched files still holding an upgrade's inline conflict markers. */
  readonly conflicted: readonly string[];
}

async function countBases(cwd: string): Promise<number> {
  const dir = join(cwd, BASE_DIR);
  if (!(await exists(dir))) return 0;
  const glob = new Bun.Glob("**/*");
  let count = 0;
  for await (const _ of glob.scan({ cwd: dir, dot: true, onlyFiles: true })) {
    count += 1;
  }
  return count;
}

async function conflictedFiles(
  cwd: string,
  manifest: Manifest,
): Promise<string[]> {
  const merged = [
    ...filesOfKind(manifest, FILE_KIND.owned),
    ...filesOfKind(manifest, FILE_KIND.patched),
  ];
  const conflicted: string[] = [];
  for (const path of merged) {
    const file = join(cwd, path);
    if (!(await exists(file))) continue;
    if (hasConflictMarkers(await read(file))) conflicted.push(path);
  }
  return conflicted.sort();
}

export async function planCreateOnceConversion(
  cwd: string,
  manifest: Manifest,
): Promise<CreateOnceConversion> {
  const count = (kind: FileKind) => filesOfKind(manifest, kind).length;
  const files: Record<FileKind, number> = {
    owned: count(FILE_KIND.owned),
    patched: count(FILE_KIND.patched),
    seeded: count(FILE_KIND.seeded),
  };
  const bases = await countBases(cwd);
  const converted = ownershipOf(manifest) === OWNERSHIP_MODE.createOnce;
  return {
    done: converted && bases === 0,
    files,
    bases,
    conflicted: await conflictedFiles(cwd, manifest),
  };
}

/**
 * Deletes `.anbase/base`, then records the project as create-once with no
 * per-file record; modules, versions, answers, pins and scope stay. Runs
 * again safely after a partial run.
 */
export async function convertToCreateOnce(
  cwd: string,
  manifest: Manifest,
): Promise<Manifest> {
  await deleteDir(join(cwd, BASE_DIR));
  const converted: Manifest = {
    ...manifest,
    ownership: OWNERSHIP_MODE.createOnce,
    files: {},
  };
  await writeManifest(cwd, converted);
  return converted;
}
