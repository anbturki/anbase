import { join } from "node:path";
import type { EjectExportsMode } from "@anbase/scaffold";
import { PACKAGE_MANIFEST } from "./constants";
import { committableFiles, git, stagedDiff } from "./git";
import { restoreEdits } from "./package-json";
import type { CommandRunner } from "./run";
import type { SourceCheckout } from "./source";
import { listTree, overlayTree } from "./tree";
import type { WorkspaceManagerPort } from "./workspace-manager";

export interface StageRequest {
  run: CommandRunner;
  manager: WorkspaceManagerPort;
  checkout: SourceCheckout;
  /** The project's copy, absolute. */
  localDir: string;
  mode: EjectExportsMode;
}

/**
 * Puts the project's copy over the checkout and stages it, with eject's own
 * package.json changes undone. Returns the staged diff: a patch in the anbase
 * repository's layout (`packages/<name>/...`) that `git apply` takes there.
 */
export async function stageLocalCopy(request: StageRequest): Promise<string> {
  const { run, checkout, localDir, mode } = request;
  const packageDir = join(checkout.root, checkout.subpath);
  const manifestPath = join(packageDir, PACKAGE_MANIFEST);
  const baseText = await Bun.file(manifestPath).text();
  const files = await listTree(packageDir);
  await overlayTree(localDir, packageDir, await sharedFiles(run, localDir));
  const local = Bun.file(manifestPath);
  if (await local.exists()) {
    await restoreManifest(request, await local.text(), {
      baseText,
      mode,
      files,
    });
  }
  return stagedDiff(run, checkout.root, checkout.subpath);
}

/** The copy's files minus what the project's git ignores, so an ignored `.dev.vars` or key file never reaches the patch. */
async function sharedFiles(
  run: CommandRunner,
  localDir: string,
): Promise<string[]> {
  const files = await listTree(localDir);
  const committable = await committableFiles(run, localDir);
  if (!committable) return files;
  const kept = new Set(committable);
  return files.filter((path) => kept.has(path));
}

/** Undoes eject's package.json edits; an otherwise untouched file goes back to the release's own bytes. */
async function restoreManifest(
  { run, manager, checkout }: StageRequest,
  localText: string,
  input: Parameters<typeof restoreEdits>[1],
): Promise<void> {
  const manifest = join(checkout.subpath, PACKAGE_MANIFEST);
  const edits = restoreEdits(localText, input);
  if (edits.restoresBase) {
    await git(
      run,
      "Restoring package.json",
      ["checkout", "--", manifest],
      checkout.root,
    );
    return;
  }
  await manager.editPackage(join(checkout.root, checkout.subpath), edits);
}

export function patchHash(patch: string, length: number): string {
  return new Bun.CryptoHasher("sha256")
    .update(patch)
    .digest("hex")
    .slice(0, length);
}
