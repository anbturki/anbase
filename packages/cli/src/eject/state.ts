import { realpath } from "node:fs/promises";
import { join } from "node:path";
import {
  assertInsideProject,
  type EjectedEntry,
  MANIFEST_PATH,
  type Manifest,
  ManifestShapeError,
  PathOutsideProjectError,
  readManifest,
  writeManifest,
} from "@anbase/scaffold";
import { colors } from "../colors";
import { CLI_COMMAND } from "../contract/commands";
import { cliLine, ERROR_LABEL } from "../contract/spelling";
import { PACKAGE_MANIFEST } from "./constants";
import { EjectError } from "./errors";
import { assertCommit, assertGitRepo, assertVersion } from "./names";
import { contentHash } from "./tree";

export async function requireManifest(cwd: string): Promise<Manifest> {
  const manifest = await readManifest(cwd);
  if (!manifest) {
    throw new EjectError(
      `No ${MANIFEST_PATH} found at ${cwd}; run this in an anbase project.`,
    );
  }
  return manifest;
}

/**
 * The recorded entry, checked again before anything reads it: the manifest is
 * a file anyone can edit, so its directory must stay inside the project and
 * its repository and commit must be what eject would have accepted.
 */
export async function ejectedEntry(
  cwd: string,
  manifest: Manifest,
  name: string,
): Promise<EjectedEntry> {
  const entry = manifest.ejected?.[name];
  if (!entry) {
    throw new EjectError(
      `${name} is not ejected in this project (${cliLine(CLI_COMMAND.eject, name)} first).`,
    );
  }
  await assertInsideProject(cwd, entry.dir);
  await assertNotProjectRoot(cwd, entry.dir, name);
  assertGitRepo(`${MANIFEST_PATH} ejected.${name}.repo`, entry.repo);
  assertCommit(entry.gitRef);
  assertVersion(`${MANIFEST_PATH} ejected.${name}.version`, entry.version);
  return entry;
}

/** reattach deletes the copy's directory, so a dir that lands on the project root is refused. */
async function assertNotProjectRoot(
  cwd: string,
  dir: string,
  name: string,
): Promise<void> {
  const root = await realpath(cwd);
  const copy = await realpath(join(cwd, dir)).catch(() => null);
  if (copy === root) {
    throw new EjectError(
      `${MANIFEST_PATH} ejected.${name}.dir is the project root; it must name the copy's own directory.`,
    );
  }
}

export async function recordEjected(
  cwd: string,
  manifest: Manifest,
  name: string,
  entry: EjectedEntry,
): Promise<void> {
  manifest.ejected = { ...manifest.ejected, [name]: entry };
  if (entry.pinned) {
    manifest.pinned = [...new Set([...(manifest.pinned ?? []), name])].sort();
  }
  await writeManifest(cwd, manifest);
}

/** Drops the entry, and the pin when eject added it. */
export async function forgetEjected(
  cwd: string,
  manifest: Manifest,
  name: string,
): Promise<void> {
  const entry = manifest.ejected?.[name];
  const { [name]: _dropped, ...rest } = manifest.ejected ?? {};
  manifest.ejected = Object.keys(rest).length ? rest : undefined;
  if (entry?.pinned) {
    const pinned = (manifest.pinned ?? []).filter((pin) => pin !== name);
    manifest.pinned = pinned.length ? pinned : undefined;
  }
  await writeManifest(cwd, manifest);
}

/** `null` when the copy's directory is gone. */
export async function hasLocalEdits(
  cwd: string,
  entry: EjectedEntry,
): Promise<boolean | null> {
  const dir = join(cwd, entry.dir);
  if (!(await Bun.file(join(dir, PACKAGE_MANIFEST)).exists())) return null;
  return (await contentHash(dir)) !== entry.contentHash;
}

/** Refusals the user can act on print as one error line; anything else is a bug and propagates. */
function isRefusal(err: unknown): err is Error {
  return (
    err instanceof EjectError ||
    err instanceof PathOutsideProjectError ||
    err instanceof ManifestShapeError
  );
}

export function printError(err: unknown): number {
  if (!isRefusal(err)) throw err;
  console.error(colors.red(ERROR_LABEL), err.message);
  return 1;
}
