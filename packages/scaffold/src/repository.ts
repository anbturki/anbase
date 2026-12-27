import { join, posix } from "node:path";
import { exec } from "./exec";
import { exists } from "./files";
import { readPkg } from "./pkg";

export interface PackageRepository {
  type: string;
  url: string;
  directory: string;
}

const GIT = "git";
const REMOTE = "origin";

/** Hosts whose SSH and shorthand remotes npm rewrites to HTTPS. */
const SHORTHAND_HOSTS: Readonly<Record<string, string>> = {
  github: "github.com",
  gitlab: "gitlab.com",
  bitbucket: "bitbucket.org",
};
const DEFAULT_SHORTHAND = "github";
const SHORTHAND = /^(?:(github|gitlab|bitbucket):)?([\w.-]+\/[\w.-]+)$/;
/** git's `user@host:path`, which is not a URL. */
const SCP_REMOTE = /^(?:[^@/\s]+@)?([^:/\s]+):(?!\/)(.+)$/;

const PUBLISHED_PROTOCOLS: readonly string[] = ["http:", "https:"];
const SSH_PROTOCOLS: readonly string[] = ["ssh:", "git:"];

function httpsUrl(host: string, path: string): string {
  const repo = path.replace(/^\/+/, "").replace(/(?:\.git)?\/*$/, "");
  return `git+https://${host}/${repo}.git`;
}

function sshUrl(host: string, path: string): string {
  if (Object.values(SHORTHAND_HOSTS).includes(host)) {
    return httpsUrl(host, path);
  }
  return `git+ssh://git@${host}/${path.replace(/^\/+/, "")}`;
}

/**
 * A remote as package.json spells it, without any credentials it carries;
 * undefined for a local path, which means nothing to anyone else.
 */
function publishedUrl(remote: string): string | undefined {
  const bare = remote.trim().replace(/^git\+/, "");
  if (URL.canParse(bare)) {
    const url = new URL(bare);
    if (PUBLISHED_PROTOCOLS.includes(url.protocol)) {
      return `git+${url.protocol}//${url.host}${url.pathname}`;
    }
    if (SSH_PROTOCOLS.includes(url.protocol)) {
      return sshUrl(url.host, url.pathname);
    }
  }
  const [, host, path] = SCP_REMOTE.exec(bare) ?? [];
  if (host?.includes(".") && path !== undefined) return sshUrl(host, path);
  return undefined;
}

/**
 * As `publishedUrl`, but only for an HTTP remote or a known SSH host: any
 * other SSH host may be an alias that only this machine's ssh config knows.
 */
function remoteUrl(remote: string): string | undefined {
  const url = publishedUrl(remote);
  return url?.startsWith("git+http") ? url : undefined;
}

function declaredUrl(value: string): string | undefined {
  const [, kind, path] = SHORTHAND.exec(value) ?? [];
  const host = SHORTHAND_HOSTS[kind ?? DEFAULT_SHORTHAND];
  if (path !== undefined && host !== undefined) return httpsUrl(host, path);
  return publishedUrl(value);
}

function textAt(value: unknown, key: string): string | undefined {
  if (typeof value !== "object" || value === null) return undefined;
  const found: unknown = Reflect.get(value, key);
  return typeof found === "string" ? found : undefined;
}

async function declaredRepository(
  root: string,
  directory: string,
): Promise<PackageRepository | undefined> {
  const path = join(root, "package.json");
  if (!(await exists(path))) return undefined;
  const declared: unknown = Reflect.get(await readPkg(path), "repository");
  const text =
    typeof declared === "string" ? declared : textAt(declared, "url");
  const url = text === undefined ? undefined : declaredUrl(text);
  if (url === undefined) return undefined;
  return {
    type: textAt(declared, "type") ?? GIT,
    url,
    directory: posix.join(textAt(declared, "directory") ?? "", directory),
  };
}

async function gitOutput(
  root: string,
  args: readonly string[],
): Promise<string | undefined> {
  try {
    const { stdout } = await exec(GIT, args, { cwd: root, silent: true });
    return stdout.trim();
  } catch {
    return undefined;
  }
}

async function remoteRepository(
  root: string,
  directory: string,
): Promise<PackageRepository | undefined> {
  const remote = await gitOutput(root, ["remote", "get-url", REMOTE]);
  const url = remote === undefined ? undefined : remoteUrl(remote);
  if (url === undefined) return undefined;
  const prefix = (await gitOutput(root, ["rev-parse", "--show-prefix"])) ?? "";
  return { type: GIT, url, directory: posix.join(prefix, directory) };
}

/**
 * The `repository` of a package at `directory` in the project at `root`: from
 * the root package.json, else the git remote; undefined when there is neither.
 */
export async function packageRepository(
  root: string,
  directory: string,
): Promise<PackageRepository | undefined> {
  const declared = await declaredRepository(root, directory);
  return declared ?? (await remoteRepository(root, directory));
}
