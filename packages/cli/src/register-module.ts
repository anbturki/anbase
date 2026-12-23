import { join } from "node:path";
import { exists, isPackageName } from "@anbase/scaffold";
import { CONFIG_FILE } from "./discovery";

export const REGISTRATION = {
  created: "created",
  updated: "updated",
  manual: "manual",
} as const;
export type Registration = (typeof REGISTRATION)[keyof typeof REGISTRATION];

const MODULES_ARRAY = /\bmodules\s*:\s*\[/g;

/** The line a user adds by hand when the config cannot be edited safely. */
export function registrationLine(name: string): string {
  return `modules: [${JSON.stringify(name)}, ...]`;
}

/**
 * Add `name` as a string entry of the `modules` array in `anbase.config.ts`,
 * creating the file when it is absent. An existing file is edited only when
 * it holds exactly one `modules: [`, and the edit is kept only if re-importing
 * the config shows the entry; otherwise the file is left as it was and the
 * caller asks for the manual edit.
 */
export async function registerModulePackage(
  cwd: string,
  name: string,
): Promise<Registration> {
  if (!isPackageName(name)) {
    throw new Error(`Not a package name: ${JSON.stringify(name)}`);
  }
  const path = join(cwd, CONFIG_FILE);
  const entry = JSON.stringify(name);
  if (!(await exists(path))) {
    await Bun.write(path, `export default {\n  modules: [${entry}],\n};\n`);
    return REGISTRATION.created;
  }
  const source = await Bun.file(path).text();
  const matches = [...source.matchAll(MODULES_ARRAY)];
  const [match] = matches;
  if (matches.length !== 1 || match === undefined) return REGISTRATION.manual;
  const at = match.index + match[0].length;
  const rest = source.slice(at);
  const separator = rest.trimStart().startsWith("]") ? "" : ", ";
  await Bun.write(path, `${source.slice(0, at)}${entry}${separator}${rest}`);
  if (await registers(path, name)) return REGISTRATION.updated;
  await Bun.write(path, source);
  return REGISTRATION.manual;
}

/**
 * The text edit can land in a comment or a string, so the written config is
 * imported again. The query makes Bun load it afresh instead of returning
 * the copy it already imported.
 */
async function registers(path: string, name: string): Promise<boolean> {
  try {
    const fresh: { default?: { modules?: unknown } } = await import(
      `${path}?registered=${Date.now()}`
    );
    const modules = fresh.default?.modules;
    return Array.isArray(modules) && modules.includes(name);
  } catch {
    return false;
  }
}
