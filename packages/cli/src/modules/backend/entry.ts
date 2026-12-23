import type { Ctx } from "@anbase/scaffold";
import { BACKEND_ENTRY as ENTRY_PATH } from "../paths";
import {
  entryImportSpecifier,
  KNOWN_STARTUP_CHECKS,
  type StartupCheck,
  wiredStartupChecks,
} from "../startup-checks";
import { MODULE_WARNING_CODE, warn } from "../warnings";
import { BACKEND_WORKERS_MODULE_ID } from "../workers";
import {
  MATCH,
  type Match,
  matchInlineEntry,
  matchSharedEntry,
  matchWithList,
  notComparedMessage,
  readEntry,
  warnUntouched,
} from "./entry-match";
import {
  APP_PATH,
  appFile,
  type Checks,
  entryFile,
  type SkipPaths,
  sharedEntryFile,
} from "./entry-templates";
import { logSkipPaths } from "./health";
import { BACKEND_MODULE_ID } from "./module-id";

export { ENTRY_PATH, entryFile };

// Sibling hooks run without the module's answers; the manifest records them.
function recordedSkipPaths(ctx: Ctx): SkipPaths {
  return logSkipPaths(
    ctx,
    ctx.manifest.modules[BACKEND_MODULE_ID]?.answers ?? {},
  );
}

/**
 * Throws, before backend-workers writes anything, when its Worker entry's
 * `./app` import would have nothing to resolve: the entry was edited, so
 * `shareEntry` cannot move its plugin chain into src/app.ts.
 */
export async function checkEntryShareable(ctx: Ctx): Promise<void> {
  if (await ctx.exists(APP_PATH)) return;
  const entry = await readEntry(ctx);
  if (entry !== undefined) {
    const shared = await matchSharedEntry(ctx, entry);
    if (shared.kind === MATCH.generated) return;
    const inline = await matchInlineEntry(ctx, entry);
    if (inline.kind === MATCH.generated) return;
    if (inline.kind === MATCH.failed) {
      throw new Error(
        `${BACKEND_WORKERS_MODULE_ID}: ${notComparedMessage(ENTRY_PATH, inline.reason)}. Fix the biome error, then re-run.`,
      );
    }
  }
  throw new Error(
    `${BACKEND_WORKERS_MODULE_ID}: ${ENTRY_PATH} has local changes, so its plugin chain cannot move to ${APP_PATH}, which the Worker entry imports. Move it there yourself: export function build(server: Elysia) returning the chain, have ${ENTRY_PATH} call createElysiaApp("bun", build), then re-run.`,
  );
}

export async function shareEntry(ctx: Ctx): Promise<void> {
  const entry = await readEntry(ctx);
  if (entry === undefined) return;
  const shared = await matchSharedEntry(ctx, entry);
  if (shared.kind === MATCH.generated) {
    if (!(await ctx.exists(APP_PATH))) {
      await ctx.write(APP_PATH, appFile(ctx.scope, recordedSkipPaths(ctx)));
    }
    return;
  }
  const inline = await matchInlineEntry(ctx, entry);
  if (inline.kind !== MATCH.generated) {
    warnUntouched(ctx, ENTRY_PATH, inline);
    return;
  }
  await ctx.write(
    ENTRY_PATH,
    sharedEntryFile(ctx.scope, await wiredStartupChecks(ctx)),
    { overwrite: true },
  );
  if (!(await ctx.exists(APP_PATH))) {
    await ctx.write(APP_PATH, appFile(ctx.scope, inline.skipPaths));
  }
}

export async function inlineEntry(ctx: Ctx): Promise<void> {
  if (!(await ctx.exists(APP_PATH))) return;
  const app = await matchWithList(
    ctx,
    APP_PATH,
    await ctx.read(APP_PATH),
    (skipPaths) => appFile(ctx.scope, skipPaths),
  );
  if (app.kind !== MATCH.generated) {
    warnUntouched(ctx, APP_PATH, app);
    return;
  }
  const entry = await readEntry(ctx);
  if (entry === undefined) return;
  const inline = entryFile(
    ctx.scope,
    app.skipPaths,
    await wiredStartupChecks(ctx),
  );
  if (entry !== inline) {
    const shared = await matchSharedEntry(ctx, entry);
    if (shared.kind !== MATCH.generated) {
      warnUntouched(ctx, ENTRY_PATH, shared);
      return;
    }
    await ctx.write(ENTRY_PATH, inline, { overwrite: true });
  }
  await ctx.deleteFile(APP_PATH);
}

function mentions(entry: string, check: StartupCheck): boolean {
  return entry.includes(`${check.name}(`);
}

// An edited entry is the project's: say what to change, and only when the
// entry does not already match `checks`.
function warnEditedEntry(
  ctx: Ctx,
  entry: string,
  match: Match,
  checks: Checks,
): void {
  const missing = checks.filter((check) => !mentions(entry, check));
  const stale = KNOWN_STARTUP_CHECKS.filter(
    (check) => !checks.includes(check) && mentions(entry, check),
  );
  if (!missing.length && !stale.length) return;
  warnUntouched(ctx, ENTRY_PATH, match);
  for (const { name, path } of missing) {
    warn(
      ctx,
      MODULE_WARNING_CODE.MANUAL_STEP,
      `${ENTRY_PATH}: to fail at startup, import { ${name} } from "${entryImportSpecifier(path)}" and call ${name}() before serve().`,
    );
  }
  for (const { name, path } of stale) {
    warn(
      ctx,
      MODULE_WARNING_CODE.MANUAL_STEP,
      `${ENTRY_PATH}: remove the import of ${name} from "${entryImportSpecifier(path)}" and its call ${name}(); nothing exports it any more.`,
    );
  }
}

/**
 * Rewrites the Bun entry to call exactly `checks` before it serves, in either
 * entry shape, while it is still as generated; an edited entry is left alone
 * with a warning naming the imports and calls to add or remove.
 */
export async function refreshStartupChecks(
  ctx: Ctx,
  checks: Checks,
): Promise<void> {
  const entry = await readEntry(ctx);
  if (entry === undefined) return;
  const shared = await matchSharedEntry(ctx, entry);
  if (shared.kind === MATCH.generated) {
    await writeEntry(ctx, entry, sharedEntryFile(ctx.scope, checks));
    return;
  }
  const inline = await matchInlineEntry(ctx, entry);
  if (inline.kind === MATCH.generated) {
    await writeEntry(
      ctx,
      entry,
      entryFile(ctx.scope, inline.skipPaths, checks),
    );
    return;
  }
  warnEditedEntry(ctx, entry, inline, checks);
}

async function writeEntry(
  ctx: Ctx,
  current: string,
  content: string,
): Promise<void> {
  if (current === ctx.laidOut(ENTRY_PATH, content)) return;
  await ctx.write(ENTRY_PATH, content, { overwrite: true });
}
