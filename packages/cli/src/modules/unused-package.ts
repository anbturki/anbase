import { readdir } from "node:fs/promises";
import { extname, join } from "node:path";
import {
  type Answers,
  CTX_TARGET,
  type Ctx,
  type DeepReadonly,
  INSTALL_COMMAND,
  type ModuleUpgrade,
  type ProjectView,
  uninstallArgs,
} from "@anbase/scaffold";
import { declaredNames } from "./external-packages";

const SOURCE_EXTENSIONS: readonly string[] = [
  ".ts",
  ".tsx",
  ".mts",
  ".cts",
  ".js",
  ".jsx",
  ".mjs",
  ".cjs",
];

// Installed and built code, which names the package without importing it
// from the project's own source; dot directories (.next, .open-next,
// .wrangler) are build output too. None of them is descended into.
const SKIPPED_DIRS: readonly string[] = ["node_modules", "dist"];
const DOT = ".";

const QUOTES = ['"', "'", "`"] as const;

const NO_ANSWERS: DeepReadonly<Answers> = {};

function isSkippedDir(name: string): boolean {
  return name.startsWith(DOT) || SKIPPED_DIRS.includes(name);
}

// A specifier starts with a quote, so a subpath import counts too. Reading a
// comment or a string as an import keeps the package, the safe side.
function namesPackage(text: string, pkg: string): boolean {
  return QUOTES.some((quote) => text.includes(`${quote}${pkg}`));
}

// A file that cannot be read counts as naming the package: unsure, keep it.
async function fileNames(path: string, pkg: string): Promise<boolean> {
  try {
    return namesPackage(await Bun.file(path).text(), pkg);
  } catch {
    return true;
  }
}

async function sourceNames(dir: string, pkg: string): Promise<boolean> {
  const entries = await readdir(dir, { withFileTypes: true });
  for (const entry of entries) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) {
      if (isSkippedDir(entry.name)) continue;
      if (await sourceNames(path, pkg)) return true;
      continue;
    }
    const isSource = SOURCE_EXTENSIONS.includes(extname(entry.name));
    if (!entry.isFile() || !isSource) continue;
    if (await fileNames(path, pkg)) return true;
  }
  return false;
}

/**
 * Uninstalls `pkg` from `workspace` once none of its source files names it.
 * Called by a module after it deletes the generated file that needed the
 * package, so a package the project imports elsewhere stays. A render runs
 * no install or uninstall, so it does nothing there.
 */
export async function removeIfUnused(
  ctx: Ctx,
  workspace: string,
  pkg: string,
): Promise<void> {
  if (ctx.target === CTX_TARGET.render) return;
  if (await sourceNames(ctx.resolve(workspace), pkg)) {
    ctx.log.info(
      `${pkg} is still imported in ${workspace}, so it stays installed.`,
    );
    return;
  }
  await ctx.bunRemove(workspace, [pkg]);
}

/** A package a module installs only while one of its answers asks for it. */
export interface AnsweredPackage {
  readonly workspace: string;
  readonly name: string;
  /** Whether `answers` install it; may throw on an answer that does not parse. */
  installs(answers: DeepReadonly<Answers>, appName: string): boolean;
}

function checked(check: () => boolean, onError: boolean): boolean {
  try {
    return check();
  } catch {
    return onError;
  }
}

// New answers that do not parse are refused by the render, and a recorded
// answer that does not parse never installed anything anbase can vouch for:
// both fall on the side that keeps the package.
function installedBy(
  pkg: AnsweredPackage,
  appName: string,
  answers: DeepReadonly<Answers>,
): boolean {
  return checked(() => pkg.installs(answers, appName), true);
}

function droppedNow(
  pkg: AnsweredPackage,
  appName: string,
  answers: DeepReadonly<Answers>,
  recorded: DeepReadonly<Answers>,
): boolean {
  const before = checked(() => pkg.installs(recorded, appName), false);
  return before && !installedBy(pkg, appName, answers);
}

async function isDeclared(
  project: Pick<Ctx, "exists" | "read">,
  pkg: AnsweredPackage,
): Promise<boolean> {
  return (await declaredNames(project, pkg.workspace)).has(pkg.name);
}

// The change that stops installing a package plans its uninstall while files
// still import it (the apply deletes them first); after that, only once
// nothing imports it, so a project that uses the package sees no step.
async function plansUninstall(
  project: Pick<ProjectView, "appName" | "exists" | "read" | "resolve">,
  pkg: AnsweredPackage,
  answers: DeepReadonly<Answers>,
  recorded: DeepReadonly<Answers>,
): Promise<boolean> {
  if (droppedNow(pkg, project.appName, answers, recorded)) return true;
  if (installedBy(pkg, project.appName, answers)) return false;
  if (!(await isDeclared(project, pkg))) return false;
  return !(await sourceNames(project.resolve(pkg.workspace), pkg.name));
}

function uninstallStep({ workspace, name }: AnsweredPackage): string {
  const command = [INSTALL_COMMAND, ...uninstallArgs([name])].join(" ");
  return `${workspace}: ${command}, once no source file there imports ${name}`;
}

/**
 * The `anbase upgrade` step that uninstalls each package the answers no
 * longer install, as `add --force` does: the render runs no uninstall, so
 * this runs on the project after `--apply` deleted the files that used it.
 * It reads the workspace as it is, not the answers recorded before, so a
 * package kept because a file still imported it, or whose uninstall failed,
 * goes on a later `--apply` once nothing imports it.
 */
export function uninstallDropped<A extends Answers>(
  packages: readonly AnsweredPackage[],
): ModuleUpgrade<A> {
  return {
    async plan(project, answers, recorded = NO_ANSWERS) {
      const planned: string[] = [];
      for (const pkg of packages) {
        if (await plansUninstall(project, pkg, answers, recorded)) {
          planned.push(uninstallStep(pkg));
        }
      }
      return planned;
    },
    async apply(ctx, answers, recorded = NO_ANSWERS) {
      for (const pkg of packages) {
        if (!(await plansUninstall(ctx, pkg, answers, recorded))) continue;
        if (!(await isDeclared(ctx, pkg))) continue;
        await removeIfUnused(ctx, pkg.workspace, pkg.name);
      }
    },
  };
}
