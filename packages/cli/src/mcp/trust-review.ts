import { createHash } from "node:crypto";
import { readdir, readFile } from "node:fs/promises";
import { join, relative, sep } from "node:path";
import { CLI_COMMAND } from "../contract/commands";
import { ENVELOPE_VERSION } from "../contract/envelope";
import {
  CONFIG_FILE,
  listModuleCandidates,
  listRegisteredPackages,
} from "../discovery";
import { BUILT_IN_MODULE_IDS } from "../module-ids";
import type { EnvelopeDocument } from "./execute";

const HASH = "sha256";
/** Directories a package's own code never lives in. */
const SKIPPED_DIRS = ["node_modules", ".git"];

function isBuiltIn(id: string): boolean {
  return BUILT_IN_MODULE_IDS.some((builtIn) => builtIn === id);
}

async function filesUnder(dir: string): Promise<string[]> {
  const entries = await readdir(dir, { withFileTypes: true, recursive: true });
  return entries
    .filter((entry) => entry.isFile())
    .map((entry) => join(entry.parentPath, entry.name))
    .filter((path) => {
      const parts = relative(dir, path).split(sep);
      return !parts.some((part) => SKIPPED_DIRS.includes(part));
    })
    .sort();
}

/** A hash of every file the package ships, so a token cannot apply code that changed after the review. */
async function packageIntegrity(dir: string): Promise<string> {
  const hash = createHash(HASH);
  for (const path of await filesUnder(dir)) {
    hash.update(relative(dir, path));
    hash.update("\0");
    hash.update(await readFile(path));
  }
  return `${HASH}-${hash.digest("hex")}`;
}

/**
 * The review `anbase add <package>` asks a person to confirm before it
 * imports an unregistered third-party module: name, version, where it is
 * declared, its install scripts and a hash of its files. The package itself
 * is never imported; the project's `anbase.config.ts` is, to see what it
 * registers, as every `add` does. `undefined` when there is nothing to
 * review (a built-in module, one already registered, or a package the CLI
 * refuses on its own before importing it).
 */
export async function trustReview(
  packageName: string,
  cwd: string,
): Promise<EnvelopeDocument | undefined> {
  if (isBuiltIn(packageName)) return undefined;
  const registered = await listRegisteredPackages(cwd);
  if (registered.includes(packageName)) return undefined;
  const candidates = await listModuleCandidates(cwd);
  const candidate = candidates.find((entry) => entry.name === packageName);
  if (candidate?.declaredIn === undefined) return undefined;
  const packageDir = join(cwd, "node_modules", candidate.name);
  return {
    v: ENVELOPE_VERSION,
    ok: true,
    command: CLI_COMMAND.add,
    data: {
      module: packageName,
      dryRun: true,
      registers: CONFIG_FILE,
      trust: {
        package: candidate.name,
        version: candidate.version,
        declaredIn: candidate.declaredIn,
        installScripts: candidate.installScripts,
        integrity: await packageIntegrity(packageDir),
      },
    },
  };
}
