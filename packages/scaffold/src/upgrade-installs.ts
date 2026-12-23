import { join, relative } from "node:path";
import type { RecordedCommand } from "./ctx";
import { exists, normalizePath } from "./files";
import { readPkg } from "./pkg";

/** A `bun add` the render recorded whose packages the project's manifest lacks. */
export interface PendingInstall {
  /** Relative to the project root; `.` for the root. */
  workspace: string;
  dev: boolean;
  specs: string[];
}

const BUN = "bun";
const ADD = "add";
const REMOVE = "remove";
/** The flag `bun add` takes for a dev dependency. */
export const DEV_FLAG = "-d";
const DEV_FLAGS: readonly string[] = [DEV_FLAG, "--dev"];
export const DEPENDENCY_FIELDS = [
  "dependencies",
  "devDependencies",
  "peerDependencies",
  "optionalDependencies",
] as const;

/** `@scope/name@range` -> `@scope/name`. */
export function specName(spec: string): string {
  const at = spec.indexOf("@", 1);
  return at === -1 ? spec : spec.slice(0, at);
}

/** `@scope/name@range` -> `range`; `undefined` for a bare name. */
export function specRange(spec: string): string | undefined {
  const at = spec.indexOf("@", 1);
  return at === -1 ? undefined : spec.slice(at + 1);
}

async function declaredNames(
  pkgPath: string,
  toScope: (text: string) => string,
): Promise<Set<string>> {
  if (!(await exists(pkgPath))) return new Set();
  const pkg = await readPkg(pkgPath);
  const names = new Set<string>();
  for (const field of DEPENDENCY_FIELDS) {
    for (const name of Object.keys(pkg[field] ?? {})) names.add(toScope(name));
  }
  return names;
}

export function isBunAdd(command: RecordedCommand): boolean {
  return command.cmd === BUN && command.args[0] === ADD;
}

export function isDevAdd(command: RecordedCommand): boolean {
  return command.args.some((arg) => DEV_FLAGS.includes(arg));
}

/** The project-relative workspace a render's command ran in; `.` for the root. */
export function commandWorkspace(
  renderDir: string,
  command: RecordedCommand,
): string {
  return normalizePath(relative(renderDir, command.cwd) || ".");
}

/** The package specs of a `bun add`, without its flags. */
export function addedSpecs(command: RecordedCommand): string[] {
  return command.args.slice(1).filter((arg) => !arg.startsWith("-"));
}

export function isBunRemove(command: RecordedCommand): boolean {
  return command.cmd === BUN && command.args[0] === REMOVE;
}

/** The packages a `bun remove` names, without its flags. */
export function removedPackages(command: RecordedCommand): string[] {
  return addedSpecs(command);
}

/** The arguments of `INSTALL_COMMAND` that uninstall `packages`. */
export function uninstallArgs(packages: readonly string[]): string[] {
  return [REMOVE, ...packages];
}

export async function pendingInstalls(
  recorded: readonly RecordedCommand[],
  renderDir: string,
  cwd: string,
  toScope: (text: string) => string,
): Promise<PendingInstall[]> {
  const byGroup = new Map<string, PendingInstall>();
  for (const command of recorded.filter(isBunAdd)) {
    const workspace = commandWorkspace(renderDir, command);
    const dev = isDevAdd(command);
    const installed = await declaredNames(
      join(cwd, workspace, "package.json"),
      toScope,
    );
    const key = `${workspace}\0${dev}`;
    const group = byGroup.get(key) ?? { workspace, dev, specs: [] };
    for (const spec of addedSpecs(command)) {
      const name = specName(spec);
      const queued = group.specs.some((s) => specName(s) === name);
      if (!installed.has(name) && !queued) group.specs.push(spec);
    }
    byGroup.set(key, group);
  }
  return [...byGroup.values()].filter((group) => group.specs.length);
}

export function installArgs(install: PendingInstall): string[] {
  const dev = install.dev ? [DEV_FLAG] : [];
  return [ADD, ...dev, ...install.specs];
}

export const INSTALL_COMMAND = BUN;
