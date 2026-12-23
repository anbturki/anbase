import { join } from "node:path";
import { writeBase } from "./base";
import { createCtx } from "./ctx";
import { type ExecOptions, type ExecResult, exec } from "./exec";
import { assertInsideProject, write } from "./files";
import type { Logger } from "./log";
import {
  type Manifest,
  markAdopted,
  recordFile,
  writeManifest,
} from "./manifest";
import { FloorUnmetError, unmetFloors } from "./package-floors";
import type { ProjectFileOptions } from "./patch";
import { bumpInstalls, refreshBumps } from "./range-bumps";
import { runUpgradeHooks } from "./runner";
import { applyDropped, DroppedDeleteError } from "./upgrade-dropped-apply";
import { INSTALL_COMMAND, installArgs } from "./upgrade-installs";
import {
  blockedPatches,
  UpgradeBlockedError,
  type UpgradePlan,
} from "./upgrade-plan";
import type { ModuleWarningSink } from "./warnings";

/** Formats files `--apply` rewrote key by key, so they match the project's style. */
export type WrittenFormatter = (
  cwd: string,
  paths: readonly string[],
) => Promise<void>;

export type UpgradeExec = (
  cmd: string,
  args: readonly string[],
  opts?: ExecOptions,
) => Promise<ExecResult>;

export interface ApplyUpgradeOptions extends ProjectFileOptions {
  cwd: string;
  manifest: Manifest;
  plan: UpgradePlan;
  cliVersion?: string;
  formatWritten?: WrittenFormatter;
  /** Runs the pending installs and the modules' commands; defaults to spawning them. */
  exec?: UpgradeExec;
  /** What modules' `upgrade.apply` steps log to. */
  log?: Logger;
  /** Receives each warning the modules' `upgrade.apply` steps record. */
  onWarning?: ModuleWarningSink;
  /** Run the plan's range bumps; defaults to `true`. `false` leaves every declared range as it is. */
  bump?: boolean;
}

async function writePatched(opts: ApplyUpgradeOptions): Promise<void> {
  const { cwd, plan } = opts;
  const patchedWrites: string[] = [];
  for (const file of plan.patched) {
    if (file.write === undefined) continue;
    await write(join(cwd, file.path), file.write, { overwrite: true });
    patchedWrites.push(file.path);
  }
  for (const file of plan.patched) await writeBase(cwd, file.path, file.base);
  if (patchedWrites.length && opts.formatWritten) {
    await opts.formatWritten(cwd, patchedWrites);
  }
}

async function writeOwnedAndSeeded(
  cwd: string,
  plan: UpgradePlan,
): Promise<void> {
  for (const file of plan.files) {
    if (file.write !== undefined) {
      await write(join(cwd, file.path), file.write, { overwrite: true });
    }
    if (file.base !== undefined) await writeBase(cwd, file.path, file.base);
  }
  for (const file of plan.seeded) {
    if (file.write !== undefined) await write(join(cwd, file.path), file.write);
  }
}

function recordPlan(
  manifest: Manifest,
  plan: UpgradePlan,
  cliVersion: string | undefined,
): void {
  for (const [path, entry] of Object.entries(plan.rendered)) {
    recordFile(manifest, path, entry.module, entry.kind);
  }
  for (const file of plan.seeded) {
    if (file.adopted) markAdopted(manifest, file.path);
  }
  manifest.scope = plan.scope;
  for (const [id, answers] of Object.entries(plan.answers)) {
    const entry = manifest.modules[id];
    if (entry) entry.answers = answers;
  }
  for (const [id, version] of Object.entries(plan.versions)) {
    const entry = manifest.modules[id];
    if (entry) entry.version = version;
  }
  manifest.pinned = plan.pinned.length ? plan.pinned : undefined;
  if (cliVersion) manifest.cliVersion = cliVersion;
}

/**
 * Writes the plan, then runs its range bumps and pending installs (throwing
 * `FloorUnmetError` when a module's floor is still unmet after them, unless
 * `bump` is `false`), then each module's
 * `upgrade.apply` on the project. Refuses before writing
 * anything while a patched file is blocked, since an owned file the render
 * produced may import what that file would have gained.
 */
export async function applyUpgrade(opts: ApplyUpgradeOptions): Promise<void> {
  const { cwd, manifest, plan } = opts;
  const blocked = blockedPatches(plan);
  if (blocked.length) throw new UpgradeBlockedError(blocked.map((f) => f.path));
  for (const file of [
    ...plan.patched,
    ...plan.files,
    ...plan.seeded,
    ...plan.dropped,
  ]) {
    await assertInsideProject(cwd, file.path);
  }

  // Before any write: on a case-insensitive disk a dropped path can name the
  // file the render writes next, and deleting it afterwards would lose it.
  const failures = await applyDropped(cwd, manifest, plan.dropped);
  await writePatched(opts);
  await writeOwnedAndSeeded(cwd, plan);
  recordPlan(manifest, plan, opts.cliVersion);
  await writeManifest(cwd, manifest);

  if (!failures.length) return await runInstallsAndHooks(opts);
  try {
    await runInstallsAndHooks(opts);
  } catch (err) {
    // A floor left unmet is the security failure: its code must not hide behind the delete one.
    if (err instanceof FloorUnmetError) {
      throw new FloorUnmetError(
        err.unmet,
        failures.map((failure) => failure.path),
      );
    }
    throw new DroppedDeleteError(failures, err);
  }
  throw new DroppedDeleteError(failures);
}

async function runInstallsAndHooks(opts: ApplyUpgradeOptions): Promise<void> {
  const { cwd, manifest, plan } = opts;
  const run = opts.exec ?? exec;
  const bumps = opts.bump === false ? [] : plan.bumps;
  const bumpCommands = bumpInstalls(await refreshBumps(cwd, bumps));
  for (const install of [...bumpCommands, ...plan.installs]) {
    await run(INSTALL_COMMAND, installArgs(install), {
      cwd: join(cwd, install.workspace),
    });
  }
  const unmet = await unmetFloors(cwd, bumps);
  if (unmet.length) throw new FloorUnmetError(unmet);
  if (!plan.hooks.length) return;

  const ctx = await createCtx({
    cwd,
    scope: manifest.scope,
    appName: manifest.appName,
    preset: manifest.preset,
    cliVersion: opts.cliVersion,
    manifest,
    log: opts.log,
    onWarning: opts.onWarning,
    exec: run,
    files: opts.patchFiles,
    fileDefaults: opts.fileDefaults,
  });
  await runUpgradeHooks(ctx, plan.hooks);
}
