import { join } from "node:path";
import {
  INSTALL_COMMAND as BUN,
  type LinkStrategy,
  readPkg,
} from "@anbase/scaffold";
import { PACKAGE_MANIFEST } from "../../constants";
import type { PackageEdits } from "../../package-json";
import { type CommandRunner, runQuiet } from "../../run";
import type { Declaration } from "../port";

function pkgSet(run: CommandRunner, dir: string, key: string, value: string) {
  return runQuiet(
    run,
    `Setting ${key}`,
    BUN,
    ["pm", "pkg", "set", `${key}=${value}`],
    dir,
  );
}

function pkgDelete(run: CommandRunner, dir: string, key: string) {
  return runQuiet(
    run,
    `Removing ${key}`,
    BUN,
    ["pm", "pkg", "delete", key],
    dir,
  );
}

/** Sets the root `link` entry for `name` (`overrides.<name>` or `resolutions.<name>`). */
export function setLink(
  run: CommandRunner,
  cwd: string,
  name: string,
  strategy: LinkStrategy,
  range: string,
): Promise<string> {
  return pkgSet(run, cwd, `${strategy}.${name}`, range);
}

/** Sets each declaration of `name` to the spec `specFor` gives it. */
export async function setDeclarations(
  run: CommandRunner,
  cwd: string,
  name: string,
  declarations: readonly Declaration[],
  specFor: (declaration: Declaration) => string,
): Promise<void> {
  for (const declaration of declarations) {
    const key = `${declaration.field}.${name}`;
    await pkgSet(
      run,
      join(cwd, declaration.workspace),
      key,
      specFor(declaration),
    );
  }
}

/** Removes the root `link` entry, and the field itself when nothing else is left in it. */
export async function dropLink(
  run: CommandRunner,
  cwd: string,
  name: string,
  strategy: LinkStrategy,
): Promise<void> {
  await pkgDelete(run, cwd, `${strategy}.${name}`);
  const entries = (await readPkg(join(cwd, PACKAGE_MANIFEST)))[strategy];
  const isEmpty =
    typeof entries === "object" &&
    entries !== null &&
    !Object.keys(entries).length;
  if (isEmpty) await pkgDelete(run, cwd, strategy);
}

/** Applies edits with `bun pm pkg`: one `set --json` for every value, then a `delete` per key (1.4.2 takes one key per delete). */
export async function applyPackageEdits(
  run: CommandRunner,
  dir: string,
  edits: PackageEdits,
): Promise<void> {
  const assignments = Object.entries(edits.set).map(
    ([key, value]) => `${key}=${JSON.stringify(value)}`,
  );
  if (assignments.length) {
    await runQuiet(
      run,
      "Editing package.json",
      BUN,
      ["pm", "pkg", "set", ...assignments, "--json"],
      dir,
    );
  }
  for (const key of edits.remove) await pkgDelete(run, dir, key);
}
