#!/usr/bin/env bun
/**
 * Starts `anbase mcp` for the session's project, from the first source in
 * ANBASE_MCP_SOURCES that has an @anbase/cli with an MCP server. Every source
 * runs code: `plugin-data` a copy installed here (the default), `project` the
 * project's own installed CLI and modules, `checkout` an anbase clone's source.
 */
import {
  existsSync,
  mkdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { join, resolve } from "node:path";

const SOURCES = ["project", "checkout", "plugin-data"] as const;
type Source = (typeof SOURCES)[number];
const SOURCE = {
  project: "project",
  checkout: "checkout",
  pluginData: "plugin-data",
} as const satisfies Record<string, Source>;

/** The @anbase/cli this plugin release installs into its data directory; ANBASE_MCP_CLI_VERSION overrides it. */
const PLUGIN_CLI_RANGE = "^0.45.0";

const DEFAULTS = {
  sources: [SOURCE.pluginData],
  registry: "https://registry.npmjs.org/",
  cliVersion: PLUGIN_CLI_RANGE,
  /** How often an installed range is resolved again, so patch releases arrive. */
  recheckHours: 24,
  /** How old another session's install lock must be before it counts as abandoned: longer than any install. */
  lockStaleSeconds: 1800,
} as const;

// ANBASE_MCP_PROJECT_DIR is the server's own variable (MCP_ENV.projectDir in @anbase/cli's MCP config).
const ENV = {
  projectDir: "ANBASE_MCP_PROJECT_DIR",
  claudeProjectDir: "CLAUDE_PROJECT_DIR",
  pluginData: "CLAUDE_PLUGIN_DATA",
  sources: "ANBASE_MCP_SOURCES",
  registry: "ANBASE_MCP_REGISTRY",
  tokenEnv: "ANBASE_MCP_REGISTRY_TOKEN_ENV",
  cliVersion: "ANBASE_MCP_CLI_VERSION",
  lockStaleSeconds: "ANBASE_MCP_INSTALL_LOCK_SECONDS",
} as const;

const CLI_PACKAGE = "@anbase/cli";
const MCP_EXPORT = "./mcp";
const MCP_COMMAND = "mcp";
const CHECKOUT_ENTRY = "packages/cli/src/index.ts";
const CHECKOUT_NAME = "anbase";
const INSTALLED_STAMP = ".installed.json";
const INSTALL_LOCK = ".install.lock";
const MANIFEST = "package.json";
const STDERR_FD = 2;
const LIST_SEPARATOR = ",";
const ENV_NAME = /^[A-Z_][A-Z0-9_]*$/;
const LOOPBACK_HOSTS = ["127.0.0.1", "localhost", "[::1]"] as const;
const PLAIN_HTTP = "http:";
const SECURE_HTTP = "https:";
const FORWARDED_SIGNALS = ["SIGINT", "SIGTERM", "SIGHUP"] as const;
const MS_PER_SECOND = 1000;
const MS_PER_HOUR = 3_600_000;
const LOCK_POLL_MS = 250;
/** Extra time a waiter gives a lock beyond its stale age, so a just-abandoned lock is reclaimed rather than given up on. */
const LOCK_WAIT_MARGIN_MS = 60_000;
const LOCK_OWNER_FILE = "owner";
const ALREADY_EXISTS = "EEXIST";
const NOT_FOUND = "ENOENT";
/** `latest`, or one version or caret/tilde range of up to three numbers with an optional prerelease. */
const VERSION_SPEC = /^(latest|[~^]?\d+(\.\d+){0,2}(-[0-9A-Za-z.-]+)?)$/;

/** A package.json read as data: every field is checked where it is used. */
type PackageManifest = Readonly<Record<string, unknown>>;

interface Registry {
  url: URL;
  /** The variable whose value bunfig sends as the token; none for a registry that takes no token. */
  tokenEnv: string | undefined;
}

interface LaunchSettings {
  lockStaleSeconds: number;
  projectDir: string;
  sources: readonly Source[];
  registry: Registry;
  cliVersion: string;
  pluginData: string | undefined;
}

class LaunchError extends Error {}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

/** A package.json, or undefined when it is missing or unreadable: a broken file skips the source. */
function readManifest(path: string): PackageManifest | undefined {
  if (!existsSync(path)) return undefined;
  try {
    const parsed: unknown = JSON.parse(readFileSync(path, "utf8"));
    return isRecord(parsed) ? parsed : undefined;
  } catch {
    return undefined;
  }
}

function binOf(manifest: PackageManifest): string | undefined {
  if (typeof manifest.bin === "string") return manifest.bin;
  if (!isRecord(manifest.bin)) return undefined;
  const bin = manifest.bin.anbase;
  return typeof bin === "string" ? bin : undefined;
}

function servesMcp(manifest: PackageManifest): boolean {
  return (
    isRecord(manifest.exports) && manifest.exports[MCP_EXPORT] !== undefined
  );
}

/** The CLI entry of an @anbase/cli installed in `dir` itself (no parent directory is searched) that serves MCP. */
function installedEntry(dir: string): string | undefined {
  const packageDir = join(resolve(dir), "node_modules", CLI_PACKAGE);
  const manifest = readManifest(join(packageDir, MANIFEST));
  const bin = manifest && binOf(manifest);
  if (bin === undefined || !manifest || !servesMcp(manifest)) return undefined;
  return join(packageDir, bin);
}

function checkoutEntry(dir: string): string | undefined {
  const manifest = readManifest(join(dir, MANIFEST));
  const entry = join(dir, CHECKOUT_ENTRY);
  if (manifest?.name !== CHECKOUT_NAME || !existsSync(entry)) return undefined;
  return entry;
}

function tomlString(value: string): string {
  return `"${value.replaceAll("\\", "\\\\").replaceAll('"', '\\"')}"`;
}

function bunfigOf(registry: Registry): string {
  const url = `url = ${tomlString(registry.url.href)}`;
  if (registry.tokenEnv === undefined) {
    return `[install.scopes]\n"@anbase" = { ${url} }\n`;
  }
  const token = `token = ${tomlString(`$${registry.tokenEnv}`)}`;
  return `[install.scopes]\n"@anbase" = { ${token}, ${url} }\n`;
}

interface InstallStamp {
  spec: string;
  version: string;
  checkedAt: number;
}

function readStamp(path: string): InstallStamp | undefined {
  const stamp = readManifest(path);
  const { spec, version, checkedAt } = stamp ?? {};
  if (typeof spec !== "string" || typeof version !== "string") return undefined;
  if (typeof checkedAt !== "number") return undefined;
  return { spec, version, checkedAt };
}

function installedVersion(dir: string): string | undefined {
  const manifest = readManifest(
    join(dir, "node_modules", CLI_PACKAGE, MANIFEST),
  );
  return typeof manifest?.version === "string" ? manifest.version : undefined;
}

function errorCode(error: unknown): unknown {
  return isRecord(error) ? error.code : undefined;
}

/** Creates the lock with this process's owner token; `false` while another process holds it. */
function acquire(lock: string, owner: string): boolean {
  try {
    mkdirSync(lock);
  } catch (error) {
    if (errorCode(error) === ALREADY_EXISTS) return false;
    throw error;
  }
  writeFileSync(join(lock, LOCK_OWNER_FILE), owner);
  return true;
}

/** Removes a lock older than `staleSeconds`: its holder died mid-install. A lock already gone is fine. */
function removeIfStale(lock: string, staleSeconds: number): void {
  let modified: number;
  try {
    modified = statSync(lock).mtimeMs;
  } catch (error) {
    if (errorCode(error) === NOT_FOUND) return;
    throw error;
  }
  if (Date.now() - modified > staleSeconds * MS_PER_SECOND) {
    rmSync(lock, { recursive: true, force: true });
  }
}

/** Removes the lock only while it still carries this process's owner token. */
function releaseOwn(lock: string, owner: string): void {
  const path = join(lock, LOCK_OWNER_FILE);
  if (!existsSync(path) || readFileSync(path, "utf8") !== owner) return;
  rmSync(lock, { recursive: true, force: true });
}

/** Holds a lock directory (mkdir is atomic) while `work` runs, so two sessions never install at once. */
async function withInstallLock<T>(
  dir: string,
  staleSeconds: number,
  work: () => T,
): Promise<T> {
  const lock = join(dir, INSTALL_LOCK);
  const owner = `${process.pid}-${crypto.randomUUID()}`;
  const deadline =
    Date.now() + staleSeconds * MS_PER_SECOND + LOCK_WAIT_MARGIN_MS;
  while (!acquire(lock, owner)) {
    if (Date.now() > deadline) {
      throw new LaunchError(
        `another session holds ${lock}; remove it if no install is running.`,
      );
    }
    removeIfStale(lock, staleSeconds);
    await Bun.sleep(LOCK_POLL_MS);
  }
  try {
    return work();
  } finally {
    releaseOwn(lock, owner);
  }
}

function isCurrent(
  stamp: InstallStamp | undefined,
  spec: string,
  dir: string,
): boolean {
  const fresh =
    stamp !== undefined &&
    Date.now() - stamp.checkedAt < DEFAULTS.recheckHours * MS_PER_HOUR;
  return (
    fresh && stamp.spec === spec && stamp.version === installedVersion(dir)
  );
}

/**
 * Installs @anbase/cli into the plugin's data directory: again when the
 * requested version changes, the installed one moved, or a day has passed
 * (so a range picks up new patch releases). The stamp records what resolved.
 */
async function pluginDataEntry(
  settings: LaunchSettings,
): Promise<string | undefined> {
  if (settings.pluginData === undefined) return undefined;
  const dir = join(settings.pluginData, "cli");
  mkdirSync(dir, { recursive: true });
  const spec = `${CLI_PACKAGE}@${settings.cliVersion}`;
  const stampPath = join(dir, INSTALLED_STAMP);
  await withInstallLock(dir, settings.lockStaleSeconds, () => {
    if (isCurrent(readStamp(stampPath), spec, dir)) return;
    writeFileSync(join(dir, "bunfig.toml"), bunfigOf(settings.registry));
    if (!existsSync(join(dir, MANIFEST)))
      writeFileSync(join(dir, MANIFEST), `{ "private": true }\n`);
    const add = Bun.spawnSync([process.execPath, "add", "--exact", spec], {
      cwd: dir,
      stdin: "ignore",
      stdout: STDERR_FD,
      stderr: "inherit",
    });
    const version = installedVersion(dir);
    if (add.exitCode !== 0 || version === undefined) return;
    writeFileSync(
      stampPath,
      `${JSON.stringify({ spec, version, checkedAt: Date.now() })}\n`,
    );
  });
  return installedEntry(dir);
}

async function entryFrom(
  source: Source,
  settings: LaunchSettings,
): Promise<string | undefined> {
  switch (source) {
    case SOURCE.project:
      return installedEntry(settings.projectDir);
    case SOURCE.checkout:
      return checkoutEntry(settings.projectDir);
    case SOURCE.pluginData:
      return await pluginDataEntry(settings);
  }
}

/** Sources are tried in order and stop at the first hit: a later one (an install) never runs needlessly. */
async function firstEntry(
  settings: LaunchSettings,
): Promise<string | undefined> {
  for (const source of settings.sources) {
    const entry = await entryFrom(source, settings);
    if (entry !== undefined) return entry;
  }
  return undefined;
}

function sourcesOf(value: string | undefined): readonly Source[] {
  if (value === undefined) return DEFAULTS.sources;
  const listed = value.split(LIST_SEPARATOR).map((entry) => entry.trim());
  const unknown = listed.filter(
    (entry) => !SOURCES.some((source) => source === entry),
  );
  if (unknown.length) {
    throw new LaunchError(
      `${ENV.sources} names ${unknown.join(", ")}; valid: ${SOURCES.join(", ")}.`,
    );
  }
  return SOURCES.filter((source) => listed.includes(source));
}

/** https, or plain http on this machine only. */
function registryUrl(value: string | undefined): URL {
  const raw = value ?? DEFAULTS.registry;
  const url = URL.canParse(raw) ? new URL(raw) : undefined;
  const loopback = LOOPBACK_HOSTS.some((host) => host === url?.hostname);
  const secure = url?.protocol === SECURE_HTTP;
  const localPlain = url?.protocol === PLAIN_HTTP && loopback;
  if (url === undefined || (!secure && !localPlain)) {
    throw new LaunchError(
      `${ENV.registry} must be an https URL, or http on ${LOOPBACK_HOSTS.join(", ")}; got ${raw}.`,
    );
  }
  return url;
}

/** A registry gets a token only from the variable named for it, and none when no variable is named. */
function registryOf(env: NodeJS.ProcessEnv): Registry {
  const url = registryUrl(env[ENV.registry]);
  const named = env[ENV.tokenEnv];
  if (named !== undefined && !ENV_NAME.test(named)) {
    throw new LaunchError(
      `${ENV.tokenEnv} must be a variable name, not ${named}.`,
    );
  }
  return { url, tokenEnv: named };
}

function cliVersionOf(value: string | undefined): string {
  const spec = value ?? DEFAULTS.cliVersion;
  if (!VERSION_SPEC.test(spec)) {
    throw new LaunchError(
      `${ENV.cliVersion} must be latest, a version or a ^/~ range (e.g. ^0.45.0), not ${spec}.`,
    );
  }
  return spec;
}

function positiveSecondsOf(
  value: string | undefined,
  fallback: number,
): number {
  if (value === undefined) return fallback;
  const seconds = Number(value);
  if (!Number.isSafeInteger(seconds) || seconds < 1) {
    throw new LaunchError(
      `${ENV.lockStaleSeconds} must be a whole number of seconds, not ${value}.`,
    );
  }
  return seconds;
}

function settingsOf(env: NodeJS.ProcessEnv): LaunchSettings {
  const pluginData = env[ENV.pluginData];
  return {
    projectDir:
      env[ENV.projectDir] ?? env[ENV.claudeProjectDir] ?? process.cwd(),
    sources: sourcesOf(env[ENV.sources]),
    registry: registryOf(env),
    cliVersion: cliVersionOf(env[ENV.cliVersion]),
    lockStaleSeconds: positiveSecondsOf(
      env[ENV.lockStaleSeconds],
      DEFAULTS.lockStaleSeconds,
    ),
    pluginData: pluginData === "" ? undefined : pluginData,
  };
}

function notFound(settings: LaunchSettings): string {
  return (
    `no ${CLI_PACKAGE} with an MCP server found (tried ${settings.sources.join(", ")} for ${settings.projectDir}). ` +
    `Check that ${CLI_PACKAGE}@${settings.cliVersion} installs from ${settings.registry.url.href} (${ENV.cliVersion} picks the version, ${ENV.registry} the registry, ${ENV.tokenEnv} its token variable), ` +
    `or add ${SOURCE.project} to ${ENV.sources} to run the project's own pinned CLI.`
  );
}

// stdout is the MCP protocol stream: everything this launcher says goes to stderr.
async function main(): Promise<number> {
  const settings = settingsOf(process.env);
  const found = await firstEntry(settings);
  if (found === undefined) throw new LaunchError(notFound(settings));
  const child = Bun.spawn(
    [process.execPath, found, MCP_COMMAND, ...process.argv.slice(2)],
    {
      cwd: settings.projectDir,
      env: { ...process.env, [ENV.projectDir]: settings.projectDir },
      stdin: "inherit",
      stdout: "inherit",
      stderr: "inherit",
    },
  );
  for (const signal of FORWARDED_SIGNALS)
    process.on(signal, () => child.kill(signal));
  return await child.exited;
}

main().then(
  (code) => process.exit(code),
  (error: unknown) => {
    const reason = error instanceof Error ? error.message : String(error);
    process.stderr.write(`anbase-mcp: ${reason}\n`);
    process.exit(1);
  },
);
