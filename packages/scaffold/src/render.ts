import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { type Ctx, createCtx } from "./ctx";
import { createLogger, type Logger } from "./log";
import { type Manifest, newManifest } from "./manifest";
import type { Answers, Module } from "./module";
import type { FileDefaults, FileOptionsByPath } from "./patch";
import { type RunCommit, run } from "./runner";
import type { ModuleWarningSink } from "./warnings";

/** Formats a rendered tree in place so it matches what `init`/`add` left on disk. */
export type RenderFormatter = (dir: string) => Promise<void>;

export interface RenderOptions {
  /** The project's manifest: which modules to apply, with which answers. */
  manifest: Manifest;
  /** Definitions for every module the manifest records. */
  modules: readonly Module[];
  format?: RenderFormatter;
  /** The project being rendered; installed packages are read from it. */
  projectDir?: string;
  /** The project's per-file options, so the render lays files out as its module writes did. */
  files?: FileOptionsByPath;
  fileDefaults?: FileDefaults;
  /** Where the render's modules log; quiet (warnings and errors only) by default. */
  log?: Logger;
  /** Receives each warning the render's modules record, as it is recorded. */
  onWarning?: ModuleWarningSink;
}

export interface Render {
  readonly dir: string;
  readonly ctx: Ctx;
  /** What each apply and sibling hook of the render wrote and recorded, in order. */
  readonly commits: readonly RunCommit[];
  dispose(): Promise<void>;
}

/** Every module whose apply, or whose side of a sibling hook, wrote each path. */
export function modulesByPath(
  commits: readonly RunCommit[],
): Map<string, Set<string>> {
  const byPath = new Map<string, Set<string>>();
  for (const commit of commits) {
    for (const touch of commit.touches) {
      const modules = byPath.get(touch.path) ?? new Set<string>();
      for (const id of commit.modules) modules.add(id);
      byPath.set(touch.path, modules);
    }
  }
  return byPath;
}

export class RenderMissingModuleError extends Error {
  constructor(readonly moduleIds: readonly string[]) {
    super(
      `Cannot render: no definition found for module(s) ${moduleIds.join(", ")}. Install the package that provides them, or register it in anbase.config.ts.`,
    );
    this.name = "RenderMissingModuleError";
  }
}

/**
 * Apply every module the manifest records, with its recorded answers, into a
 * fresh scratch directory. The directory starts empty, so each only-if-absent
 * write fires and the owned files come out exactly as generated.
 */
export async function renderProject(opts: RenderOptions): Promise<Render> {
  const { manifest } = opts;
  const byId = new Map(opts.modules.map((m) => [m.id, m] as const));
  const ids = Object.keys(manifest.modules);
  const missing = ids.filter((id) => !byId.has(id));
  if (missing.length > 0) throw new RenderMissingModuleError(missing);

  const modules: Module[] = [];
  const answers: Record<string, Answers> = {};
  for (const id of ids) {
    const mod = byId.get(id);
    if (!mod) continue;
    modules.push(mod);
    answers[id] = manifest.modules[id]?.answers ?? {};
  }

  const dir = await mkdtemp(join(tmpdir(), "anbase-render-"));
  const dispose = () => rm(dir, { recursive: true, force: true });
  try {
    const ctx = await createCtx({
      cwd: dir,
      scope: manifest.scope,
      appName: manifest.appName,
      preset: manifest.preset,
      target: "render",
      dependencyDir: opts.projectDir,
      files: opts.files,
      fileDefaults: opts.fileDefaults,
      log: opts.log ?? createLogger({ quiet: true }),
      onWarning: opts.onWarning,
      manifest: newManifest({
        scope: manifest.scope,
        appName: manifest.appName,
        preset: manifest.preset,
      }),
    });
    const commits: RunCommit[] = [];
    await run(ctx, modules, {
      answers,
      onCommit: (commit) => commits.push(commit),
    });
    if (opts.format) await opts.format(dir);
    return { dir, ctx, commits, dispose };
  } catch (err) {
    await dispose();
    throw err;
  }
}
