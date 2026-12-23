import { join } from "node:path";
import { exists, readPkg } from "@anbase/scaffold";
import { EjectError } from "../../errors";
import type { InstalledPackage } from "../port";

export const LOCKFILE = "bun.lock";
const INTEGRITY = /^sha\d+-/;
/** A registry version; a `workspace:` or `file:` entry is not one. */
const REGISTRY_VERSION = /^\d/;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** `bun.lock` `packages` entries for `name`: `[ "<name>@<version>", registry, info, integrity ]`. */
function lockEntries(lock: unknown, name: string): unknown[][] {
  if (!isRecord(lock) || !isRecord(lock.packages)) return [];
  const prefix = `${name}@`;
  return Object.values(lock.packages).filter(
    (entry): entry is unknown[] =>
      Array.isArray(entry) &&
      typeof entry[0] === "string" &&
      entry[0].startsWith(prefix),
  );
}

function versionOf(entry: unknown[], name: string): string {
  return String(entry[0]).slice(name.length + 1);
}

/** The version (and its integrity) `bun.lock` installs, refused when it installs none or several. */
async function lockedVersion(
  cwd: string,
  name: string,
): Promise<{ version: string; integrity?: string }> {
  const path = join(cwd, LOCKFILE);
  if (!(await exists(path))) {
    throw new EjectError(`No ${LOCKFILE} at ${cwd}; run bun install first.`);
  }
  const lock: unknown = Bun.JSONC.parse(await Bun.file(path).text());
  const entries = lockEntries(lock, name);
  const registryEntries = entries.filter((entry) =>
    REGISTRY_VERSION.test(versionOf(entry, name)),
  );
  const versions = [
    ...new Set(registryEntries.map((entry) => versionOf(entry, name))),
  ];
  if (!versions.length) {
    throw new EjectError(
      `${name} is not installed in this project (${LOCKFILE} has no entry for it).`,
    );
  }
  if (versions.length > 1) {
    throw new EjectError(
      `${LOCKFILE} installs ${name} at several versions (${versions.join(", ")}); align them on one version first.`,
    );
  }
  const [entry] = registryEntries;
  const last = entry?.[entry.length - 1];
  const integrity =
    typeof last === "string" && INTEGRITY.test(last) ? last : undefined;
  return { version: versions[0] ?? "", integrity };
}

const INSTALL_GLOBS = (name: string) => [
  `node_modules/${name}/package.json`,
  `node_modules/.bun/${name.replace("/", "+")}@*/node_modules/${name}/package.json`,
  `*/*/node_modules/${name}/package.json`,
];

/** The version the project installed, read from `bun.lock`, and its installed package.json. */
export async function installedFromLock(
  cwd: string,
  name: string,
): Promise<InstalledPackage> {
  const locked = await lockedVersion(cwd, name);
  for (const pattern of INSTALL_GLOBS(name)) {
    for await (const path of new Bun.Glob(pattern).scan({ cwd, dot: true })) {
      const manifest = await readPkg(join(cwd, path));
      if (manifest.version === locked.version) return { ...locked, manifest };
    }
  }
  throw new EjectError(
    `${name}@${locked.version} is in ${LOCKFILE} but not in node_modules; run bun install first.`,
  );
}
