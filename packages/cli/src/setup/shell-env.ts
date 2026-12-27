import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { parseEnv } from "node:util";

export type Environment = Readonly<Record<string, string | undefined>>;

/** The files Bun loads into every process it starts, this one included. */
const AUTOLOADED = /^\.env(?:\.(?:development|production|test))?(?:\.local)?$/;

function autoloadedValues(dir: string): [string, string | undefined][] {
  if (!existsSync(dir)) return [];
  return readdirSync(dir, { withFileTypes: true })
    .filter((entry) => AUTOLOADED.test(entry.name) && !entry.isDirectory())
    .map((entry) => join(dir, entry.name))
    .filter((path) => existsSync(path))
    .flatMap((path) => Object.entries(parseEnv(readFileSync(path, "utf8"))));
}

/** `environment` without what Bun itself loaded from the .env files in `dirs`, so a value kept in .env.local stays only there. */
export function shellEnvironment(
  environment: Environment,
  dirs: readonly string[],
): Environment {
  const shell = { ...environment };
  for (const [key, value] of dirs.flatMap(autoloadedValues)) {
    // Bun expands a `$`, so such a value never matches its source.
    if (value === shell[key] || value?.includes("$")) delete shell[key];
  }
  return shell;
}
