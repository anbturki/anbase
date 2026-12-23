import { existsSync } from "node:fs";
import { join, posix, resolve } from "node:path";
import {
  addService,
  type ComposeService,
  patchService,
  removeService,
  unpatchService,
} from "./compose";
import { KeyEditError } from "./edit";
import { commentEnvKeys, type EnvVar, mergeEnv } from "./env-example";
import { type ExecOptions, type ExecResult, exec } from "./exec";
import { laidOutFile, layoutWarning } from "./file-layout";
import {
  assertInsideProject,
  deleteDir,
  deleteFile,
  ensureDir,
  exists,
  FileConflictError,
  normalizePath,
  read,
  type WriteOptions,
  write,
} from "./files";
import { createFileLedger, FILE_TOUCH_OP, type FileLedger } from "./ledger";
import { createLogger, type Logger } from "./log";
import {
  FILE_KIND,
  type FileKind,
  type Manifest,
  newManifest,
  readManifest,
  writeManifest,
} from "./manifest";
import type { ProjectView } from "./module";
import type { OwnershipMode } from "./ownership/modes";
import {
  type FileDefaults,
  type FileOptionsByPath,
  fileOptionsFor,
  type PatchFileOptions,
} from "./patch";
import {
  addDep,
  addDevDep,
  addScript,
  addScripts,
  type PackageJson,
  type PatchPkgOptions,
  patchPkg,
  readPkg,
} from "./pkg";
import { type PromptsApi, prompts } from "./prompts";
import { addImport } from "./tsmod";
import {
  DEPENDENCY_FIELDS,
  DEV_FLAG,
  INSTALL_COMMAND,
  specName,
  uninstallArgs,
} from "./upgrade-installs";
import {
  assertWarningCode,
  includesWarning,
  type ModuleWarning,
  type ModuleWarningSink,
  SCAFFOLD_WARNING_CODE,
  SCAFFOLD_WARNING_HINTS,
} from "./warnings";

/**
 * `disk` applies modules to a real project. `render` applies them into a
 * scratch directory the caller owns: files are written there, but `exec` (and
 * so `bun add` and upstream generators) is recorded instead of run, which is
 * what keeps a render deterministic and side-effect free outside `cwd`.
 */
export const CTX_TARGETS = ["disk", "render"] as const;
export type CtxTarget = (typeof CTX_TARGETS)[number];
export const CTX_TARGET = {
  disk: "disk",
  render: "render",
} as const satisfies Record<CtxTarget, CtxTarget>;

/** Thrown by `ctx.seed` when a module already records the path as a file it generates. */
export class SeedConflictError extends Error {
  constructor(
    readonly path: string,
    readonly kind: FileKind,
  ) {
    super(
      `Cannot seed ${path}: the manifest records it as a ${kind} file. Pick another extension file name.`,
    );
    this.name = "SeedConflictError";
  }
}

export interface RecordedCommand {
  cmd: string;
  args: readonly string[];
  cwd: string;
}

export interface CtxOptions {
  cwd: string;
  scope: string;
  appName: string;
  preset: string;
  target?: CtxTarget;
  cliVersion?: string;
  verbose?: boolean;
  log?: Logger;
  manifest?: Manifest;
  /** The ownership mode of a new manifest; an existing one keeps its own. */
  ownership?: OwnershipMode;
  /** The project a `render` ctx renders, whose installed packages it reads. */
  dependencyDir?: string;
  /** Runs a `disk` ctx's commands; defaults to spawning them. */
  exec?: typeof exec;
  /** How this ctx's modules ask questions; defaults to the process-wide `prompts`. */
  prompts?: PromptsApi;
  /**
   * The project's per-file options (its `anbase.config.ts` `upgrade.files`):
   * every write to a file whose entry sets a `layout` is written in it.
   */
  files?: FileOptionsByPath;
  /** The project-wide `layout` and `newKeys` every file takes unless its `files` entry sets them. */
  fileDefaults?: FileDefaults;
  /** Receives each warning the ctx records, as it is recorded. */
  onWarning?: ModuleWarningSink;
}

export interface Ctx {
  readonly cwd: string;
  /**
   * Where the project's installed packages and their manifests are read
   * from: `cwd`, or in a render or dry run the real project the render was
   * made for.
   */
  readonly packagesRoot: string;
  readonly scope: string;
  readonly appName: string;
  readonly preset: string;
  readonly target: CtxTarget;
  readonly log: Logger;
  readonly ledger: FileLedger;
  /** Commands a `render` ctx skipped, in call order. Always empty on `disk`. */
  readonly recorded: readonly RecordedCommand[];
  readonly prompts: PromptsApi;
  /** Every warning recorded through `warn`, each code and message once, in order. */
  readonly warnings: readonly ModuleWarning[];
  manifest: Manifest;

  /**
   * Records a warning for the command's structured result and logs its
   * message through `log.warn`, as a plain warning always was. A repeat of a
   * code and message already recorded is dropped. Throws
   * `InvalidWarningCodeError` when `code` does not match `WARNING_CODE_PATTERN`.
   */
  warn(warning: ModuleWarning): void;
  resolve(...parts: string[]): string;
  /** The project's options for the file at `path`; empty when it names none. */
  fileOptions(path: string): PatchFileOptions;
  /**
   * `text` as `write` puts it on disk at `path`: in the layout the project's
   * options set for that file, else unchanged (also when the layout cannot be
   * applied; it never logs). To ask whether a file still reads as generated,
   * use `readsAsGenerated`.
   */
  laidOut(path: string, text: string): string;
  exec(
    cmd: string,
    args: readonly string[],
    opts?: ExecOptions,
  ): Promise<ExecResult>;
  bunAdd(workspace: string, pkgs: readonly string[]): Promise<void>;
  bunAddDev(workspace: string, pkgs: readonly string[]): Promise<void>;
  bunRemove(workspace: string, pkgs: readonly string[]): Promise<void>;

  patchPkg(
    workspace: string,
    fn: (pkg: PackageJson) => void | Promise<void>,
    opts?: PatchPkgOptions,
  ): Promise<void>;
  addScript(workspace: string, name: string, cmd: string): Promise<void>;
  addScripts(workspace: string, scripts: Record<string, string>): Promise<void>;
  addDep(workspace: string, name: string, version: string): Promise<void>;
  addDevDep(workspace: string, name: string, version: string): Promise<void>;

  addEnv(vars: Record<string, EnvVar>): Promise<void>;
  /**
   * Comment out the given env keys in `.env.example`. Idempotent. Used by
   * `module.revert()` to "uninstall" env vars without losing user values -
   * the user can uncomment to restore.
   */
  removeEnv(keys: readonly string[]): Promise<void>;
  addComposeService(name: string, definition: ComposeService): Promise<void>;
  /** Remove a compose service by name. Idempotent: no-op if compose.yaml or the service doesn't exist. */
  removeComposeService(name: string): Promise<void>;
  /** Contribute keys to a service another module owns. See `patchService`. */
  patchComposeService(name: string, patch: ComposeService): Promise<void>;
  /** Remove keys previously contributed by `patchComposeService`. */
  unpatchComposeService(name: string, patch: ComposeService): Promise<void>;
  addImport(
    file: string,
    spec: { from: string; named?: readonly string[]; default?: string },
  ): Promise<void>;

  write(path: string, content: string, opts?: WriteOptions): Promise<void>;
  /**
   * Write `content` only when `path` is absent, and record the file as
   * `seeded`: the project's from then on. An existing file is kept as it is
   * and recorded the same way.
   */
  seed(path: string, content: string): Promise<void>;
  read(path: string): Promise<string>;
  exists(path: string): Promise<boolean>;
  ensureDir(path: string): Promise<void>;
  /** Delete a file. Idempotent: no-op if the path doesn't exist. */
  deleteFile(path: string): Promise<void>;
  /** Delete a directory tree. Idempotent: no-op if the path doesn't exist. */
  deleteDir(path: string): Promise<void>;

  saveManifest(): Promise<void>;
}

const ENV_EXAMPLE = ".env.example";
const COMPOSE_FILE = "compose.yaml";

function pkgRel(workspace: string): string {
  return workspace === "." || workspace === ""
    ? "package.json"
    : posix.join(workspace, "package.json");
}

export async function createCtx(opts: CtxOptions): Promise<Ctx> {
  const cwd = resolve(opts.cwd);
  const target = opts.target ?? "disk";
  const rendering = target === CTX_TARGET.render;
  const dependencyDir =
    rendering && opts.dependencyDir ? resolve(opts.dependencyDir) : undefined;
  // A render records `bun add` instead of running it, so a module reading an
  // installed package (a template, a version) finds it in the real project.
  const located = (path: string): string => {
    const own = join(cwd, path);
    if (!dependencyDir || existsSync(own)) return own;
    if (!path.split(/[\\/]/).includes("node_modules")) return own;
    return join(dependencyDir, path);
  };
  const log = opts.log ?? createLogger({ verbose: opts.verbose });
  const warnings: ModuleWarning[] = [];
  function warn(warning: ModuleWarning): void {
    assertWarningCode(warning.code);
    if (includesWarning(warnings, warning)) return;
    warnings.push(warning);
    log.warn(warning.message);
    opts.onWarning?.(warning);
  }
  const ledger = createFileLedger(cwd);
  const recorded: RecordedCommand[] = [];
  const run = opts.exec ?? exec;
  const manifest =
    opts.manifest ??
    (await readManifest(cwd)) ??
    newManifest({
      scope: opts.scope,
      appName: opts.appName,
      preset: opts.preset,
      cliVersion: opts.cliVersion,
      ownership: opts.ownership,
    });
  const pkgPath = (workspace: string): string => join(cwd, pkgRel(workspace));
  // In a render nothing an upstream generator or `bun add` would have written
  // exists, so a workspace manifest may be missing. package.json is always a
  // patched file, never merged, so creating it keeps the render going
  // without affecting what upgrade compares.
  const pkgOpts = (patchOpts: PatchPkgOptions = {}): PatchPkgOptions => ({
    create: rendering || patchOpts.create,
  });
  const fileOptions = (path: string): PatchFileOptions =>
    fileOptionsFor(opts.files, normalizePath(path), opts.fileDefaults);

  // A layout that cannot be applied never blocks the module: the text is
  // written as the module produced it, and a write logs the reason.
  function layOut(path: string, text: string): string | KeyEditError {
    try {
      return laidOutFile(path, text, fileOptions(path));
    } catch (error) {
      if (!(error instanceof KeyEditError)) throw error;
      return error;
    }
  }

  function laidOut(path: string, text: string): string {
    const laid = layOut(path, text);
    if (typeof laid === "string") return laid;
    warn({
      code: SCAFFOLD_WARNING_CODE.LAYOUT_NOT_APPLIED,
      message: layoutWarning(normalizePath(path), fileOptions(path), laid),
      hint: SCAFFOLD_WARNING_HINTS.LAYOUT_NOT_APPLIED,
    });
    return text;
  }

  async function relayOut(path: string): Promise<void> {
    if (!fileOptions(path).layout) return;
    const file = join(cwd, path);
    if (!(await exists(file))) return;
    const text = await read(file);
    const laid = laidOut(path, text);
    if (laid !== text) await write(file, laid, { overwrite: true });
  }

  // Every helper that edits a patched file in place: recorded, then laid out.
  async function patched(
    path: string,
    edit: () => Promise<unknown>,
  ): Promise<void> {
    await ledger.touch(FILE_TOUCH_OP.patch, path);
    await edit();
    await relayOut(path);
  }

  /** Drops specs of pinned packages the workspace already declares, so `bun add` never moves their range. */
  async function unpinnedSpecs(
    workspace: string,
    pkgs: readonly string[],
  ): Promise<string[]> {
    const pinned = new Set(ctx.manifest.pinned);
    if (!pinned.size || !(await exists(pkgPath(workspace)))) return [...pkgs];
    const pkg = await readPkg(pkgPath(workspace));
    const declared = (name: string) =>
      DEPENDENCY_FIELDS.some((field) => pkg[field]?.[name] !== undefined);
    const kept: string[] = [];
    for (const spec of pkgs) {
      const name = specName(spec);
      if (pinned.has(name) && declared(name)) {
        log.info(`${name} is pinned; keeping ${pkgRel(workspace)}'s range`);
        continue;
      }
      kept.push(spec);
    }
    return kept;
  }

  async function addPackages(
    workspace: string,
    pkgs: readonly string[],
    flags: readonly string[],
  ): Promise<void> {
    const specs = await unpinnedSpecs(workspace, pkgs);
    if (specs.length === 0) return;
    // bun keeps package.json's indentation but writes LF line endings.
    await patched(pkgRel(workspace), () =>
      ctx.exec("bun", ["add", ...flags, ...specs], {
        cwd: join(cwd, workspace),
      }),
    );
  }

  const ctx: Ctx = {
    cwd,
    packagesRoot: dependencyDir ?? cwd,
    scope: opts.scope,
    appName: opts.appName,
    preset: opts.preset,
    target,
    log,
    ledger,
    recorded,
    prompts: opts.prompts ?? prompts,
    warnings,
    manifest,
    warn,

    resolve: (...parts) => located(join(...parts)),
    fileOptions,

    laidOut(path, text) {
      const laid = layOut(path, text);
      return typeof laid === "string" ? laid : text;
    },

    async exec(cmd, args, execOpts) {
      const merged: ExecOptions = { cwd, ...execOpts };
      if (rendering) {
        recorded.push({ cmd, args, cwd: merged.cwd ?? cwd });
        log.debug(`[render] skipped ${cmd} ${args.join(" ")}`);
        return { stdout: "", stderr: "", exitCode: 0 };
      }
      return await run(cmd, args, merged);
    },

    async bunAdd(workspace, pkgs) {
      await addPackages(workspace, pkgs, []);
    },

    async bunAddDev(workspace, pkgs) {
      await addPackages(workspace, pkgs, [DEV_FLAG]);
    },

    async bunRemove(workspace, pkgs) {
      if (pkgs.length === 0) return;
      // bun remove fails if the package isn't installed. Filter to packages
      // that ARE installed before invoking - keeps revert() idempotent on a
      // partially-cleaned project where some packages have already gone.
      let installed: Set<string>;
      try {
        const raw = await read(pkgPath(workspace));
        const parsed = JSON.parse(raw) as PackageJson;
        installed = new Set([
          ...Object.keys(parsed.dependencies ?? {}),
          ...Object.keys(parsed.devDependencies ?? {}),
        ]);
      } catch {
        installed = new Set();
      }
      const present = pkgs.filter((p) => installed.has(p));
      if (present.length === 0) return;
      await patched(pkgRel(workspace), () =>
        ctx.exec(INSTALL_COMMAND, uninstallArgs(present), {
          cwd: join(cwd, workspace),
        }),
      );
    },

    async patchPkg(workspace, fn, patchOpts) {
      await patched(pkgRel(workspace), () =>
        patchPkg(pkgPath(workspace), fn, pkgOpts(patchOpts)),
      );
    },

    async addScript(workspace, name, cmd) {
      await patched(pkgRel(workspace), () =>
        addScript(pkgPath(workspace), name, cmd, pkgOpts()),
      );
    },

    async addScripts(workspace, scripts) {
      await patched(pkgRel(workspace), () =>
        addScripts(pkgPath(workspace), scripts, pkgOpts()),
      );
    },

    async addDep(workspace, name, version) {
      await patched(pkgRel(workspace), () =>
        addDep(pkgPath(workspace), name, version, pkgOpts()),
      );
    },

    async addDevDep(workspace, name, version) {
      await patched(pkgRel(workspace), () =>
        addDevDep(pkgPath(workspace), name, version, pkgOpts()),
      );
    },

    async addEnv(vars) {
      await patched(ENV_EXAMPLE, () => mergeEnv(join(cwd, ENV_EXAMPLE), vars));
    },

    async removeEnv(keys) {
      await patched(ENV_EXAMPLE, () =>
        commentEnvKeys(join(cwd, ENV_EXAMPLE), keys),
      );
    },

    async addComposeService(name, definition) {
      await patched(COMPOSE_FILE, () =>
        addService(join(cwd, COMPOSE_FILE), name, definition),
      );
    },

    async removeComposeService(name) {
      await patched(COMPOSE_FILE, () =>
        removeService(join(cwd, COMPOSE_FILE), name),
      );
    },

    async patchComposeService(name, patch) {
      await patched(COMPOSE_FILE, () =>
        patchService(join(cwd, COMPOSE_FILE), name, patch),
      );
    },

    async unpatchComposeService(name, patch) {
      await patched(COMPOSE_FILE, () =>
        unpatchService(join(cwd, COMPOSE_FILE), name, patch),
      );
    },

    async addImport(file, spec) {
      await ledger.touch(FILE_TOUCH_OP.patch, file);
      await addImport(join(cwd, file), spec);
    },

    async write(path, content, writeOpts) {
      await assertInsideProject(cwd, path);
      const file = join(cwd, path);
      // Refuse before noting the write, so a refused write records nothing.
      if (!writeOpts?.overwrite && (await exists(file))) {
        throw new FileConflictError(file);
      }
      await ledger.noteWrite(path);
      await write(file, laidOut(path, content), { overwrite: true });
    },

    async seed(path, content) {
      const kind = ctx.manifest.files[normalizePath(path)]?.kind;
      if (kind !== undefined && kind !== FILE_KIND.seeded) {
        throw new SeedConflictError(path, kind);
      }
      const file = join(cwd, path);
      const present = await exists(file);
      const adopting = present && kind === undefined;
      const op = adopting ? FILE_TOUCH_OP.adopt : FILE_TOUCH_OP.seed;
      await ledger.touch(op, path);
      if (present) return;
      await write(file, laidOut(path, content));
    },

    async read(path) {
      ledger.noteRead(path);
      return await read(located(path));
    },

    async exists(path) {
      return await exists(located(path));
    },

    async ensureDir(path) {
      await ensureDir(join(cwd, path));
    },

    async deleteFile(path) {
      await ledger.touch(FILE_TOUCH_OP.delete, path);
      await deleteFile(join(cwd, path));
    },

    async deleteDir(path) {
      await ledger.touch(FILE_TOUCH_OP.deleteTree, path);
      await deleteDir(join(cwd, path));
    },

    async saveManifest() {
      if (opts.cliVersion) ctx.manifest.cliVersion = opts.cliVersion;
      await writeManifest(cwd, ctx.manifest);
    },
  };

  return ctx;
}

export async function loadOrCreateCtx(opts: CtxOptions): Promise<Ctx> {
  const ctx = await createCtx(opts);
  await ctx.saveManifest();
  return ctx;
}

export interface ProjectViewOptions {
  readonly cwd: string;
  /** Copied: nothing done to the view's manifest reaches the caller's. */
  readonly manifest: Manifest;
  readonly log?: Logger;
  readonly files?: FileOptionsByPath;
  readonly fileDefaults?: FileDefaults;
  /** Receives each warning recorded through the view's `warn`. */
  readonly onWarning?: ModuleWarningSink;
}

/** A read-only view of the project at `cwd` with `manifest` as its manifest: it can read files, never write them or run commands. */
export async function createProjectView(
  opts: ProjectViewOptions,
): Promise<ProjectView> {
  const ctx = await createCtx({
    cwd: opts.cwd,
    scope: opts.manifest.scope,
    appName: opts.manifest.appName,
    preset: opts.manifest.preset,
    manifest: structuredClone(opts.manifest),
    log: opts.log,
    files: opts.files,
    fileDefaults: opts.fileDefaults,
    onWarning: opts.onWarning,
  });
  return {
    cwd: ctx.cwd,
    packagesRoot: ctx.packagesRoot,
    scope: ctx.scope,
    appName: ctx.appName,
    preset: ctx.preset,
    log: ctx.log,
    warn: ctx.warn,
    warnings: ctx.warnings,
    manifest: ctx.manifest,
    resolve: ctx.resolve,
    read: ctx.read,
    exists: ctx.exists,
    fileOptions: ctx.fileOptions,
    laidOut: ctx.laidOut,
  };
}
