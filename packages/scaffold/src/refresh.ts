import type { Ctx } from "./ctx";
import type { Module, ProjectView, RefreshedFiles } from "./module";
import { SCAFFOLD_WARNING_CODE, SCAFFOLD_WARNING_HINTS } from "./warnings";

/** A file a module's refresh would change, as `anbase doctor` and a dry run list it. */
export interface StaleRefresh {
  readonly module: string;
  readonly path: string;
}

type ModuleLookup = (id: string) => Module | undefined;

interface Refreshing {
  readonly module: Module;
  readonly files: RefreshedFiles;
}

async function currentText(
  project: ProjectView,
  path: string,
): Promise<string | null> {
  if (!(await project.exists(path))) return null;
  return project.read(path);
}

function reason(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

function warnFailed(
  project: ProjectView,
  module: string,
  err: unknown,
  what = "its managed content",
): void {
  project.warn({
    code: SCAFFOLD_WARNING_CODE.REFRESH_FAILED,
    message: `${module} could not bring ${what} current: ${reason(err)}`,
    hint: SCAFFOLD_WARNING_HINTS.REFRESH_FAILED,
  });
}

/** Writes or deletes one refreshed file when it differs; true when it changed. */
async function refreshFile(
  ctx: Ctx,
  module: string,
  path: string,
  text: string | null,
): Promise<boolean> {
  try {
    if ((await currentText(ctx, path)) === text) return false;
    if (text === null) await ctx.deleteFile(path);
    else await ctx.write(path, text, { overwrite: true });
    return true;
  } catch (err) {
    warnFailed(ctx, module, err, path);
    return false;
  }
}

/** What each applied module with a `refresh` wants on disk; a refresh that throws is a warning, never a failure. */
async function refreshesOf(
  project: ProjectView,
  lookup: ModuleLookup,
): Promise<Refreshing[]> {
  const found: Refreshing[] = [];
  for (const [id, entry] of Object.entries(project.manifest.modules)) {
    const module = lookup(id);
    if (!module?.refresh) continue;
    try {
      const files = await module.refresh(project, entry.answers ?? {});
      found.push({ module, files });
    } catch (err) {
      warnFailed(project, id, err);
    }
  }
  return found;
}

/** The files the applied modules' refreshes would change, without writing anything. */
export async function staleRefreshes(
  project: ProjectView,
  lookup: ModuleLookup,
): Promise<StaleRefresh[]> {
  const stale: StaleRefresh[] = [];
  for (const { module, files } of await refreshesOf(project, lookup)) {
    for (const [path, text] of files) {
      if ((await currentText(project, path)) === text) continue;
      stale.push({ module: module.id, path });
    }
  }
  return stale;
}

/**
 * Brings every applied module's managed content current on `ctx`, and calls
 * `commit` with each module id once its files are written, so the run that
 * owns `ctx` can report them. A file that cannot be written (a link out of
 * the project) is a warning, like a refresh that throws: the modules are
 * already recorded by then. Callers do not record refreshed files in the
 * manifest: a managed upgrade would otherwise plan them again every time.
 */
export async function refreshModules(
  ctx: Ctx,
  lookup: ModuleLookup,
  commit?: (moduleId: string) => void,
): Promise<StaleRefresh[]> {
  const changed: StaleRefresh[] = [];
  for (const { module, files } of await refreshesOf(ctx, lookup)) {
    for (const [path, text] of files) {
      if (await refreshFile(ctx, module.id, path, text)) {
        changed.push({ module: module.id, path });
      }
    }
    commit?.(module.id);
  }
  return changed;
}
