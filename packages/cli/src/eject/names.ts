import {
  interpolate,
  isProjectPath,
  isSemverVersion,
  normalizePath,
} from "@anbase/scaffold";
import { flagSpelling } from "../contract/spelling";
import { escapeRegExp } from "../regexp";
import {
  EJECT_DEFAULTS,
  EJECT_SCOPE,
  type TemplateVariable,
} from "./constants";
import { EjectInputError } from "./errors";
import { EJECT_FLAG } from "./flags";

const DIR_FLAG = flagSpelling(EJECT_FLAG.dir);

/** A package's own name segment: no dots, so it is safe as a `bun pm pkg` key path and a ref segment. */
const PACKAGE_SEGMENT = /^[a-z0-9][a-z0-9-]{0,213}$/;
const COMMIT = /^[0-9a-f]{40}(?:[0-9a-f]{24})?$/;
const GITHUB_REPO = /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/;
/** `https://user[:token]@host`: a URL that would put a credential in the manifest and in output. */
const CREDENTIALS_IN_URL = /^https:\/\/[^/]*@/;
/** Transports git runs no helper program for; `ext::` and other remote helpers are refused. */
const GIT_URL = /^(?:https:\/\/|ssh:\/\/|file:\/\/|git@[A-Za-z0-9.-]+:)[^\s]+$/;

/** `errors` or `@anbase/errors` to `@anbase/errors`; anything else is refused. */
export function resolvePackageName(input: string | undefined): string {
  const given = input ?? "";
  const prefix = `${EJECT_SCOPE}/`;
  const segment = given.startsWith(prefix) ? given.slice(prefix.length) : given;
  if (!PACKAGE_SEGMENT.test(segment)) {
    throw new EjectInputError(
      `Name a ${EJECT_SCOPE} package (e.g. ${EJECT_SCOPE}/errors or errors), not "${given}".`,
    );
  }
  return `${prefix}${segment}`;
}

export function shortName(packageName: string): string {
  return packageName.slice(EJECT_SCOPE.length + 1);
}

export function assertVersion(flag: string, version: string): void {
  if (!isSemverVersion(version)) {
    throw new EjectInputError(
      `${flag} takes a version such as 0.4.0, not "${version}".`,
    );
  }
}

export function assertCommit(ref: string): void {
  if (!COMMIT.test(ref)) {
    throw new EjectInputError(`"${ref}" is not a commit id.`);
  }
}

/** Below this code point a character is a control character (newline, NUL, escape). */
const FIRST_PRINTABLE = 0x20;

export function hasControlCharacter(text: string): boolean {
  return [...text].some((char) => char.charCodeAt(0) < FIRST_PRINTABLE);
}

/** A git URL with a transport that runs no helper, or an absolute local path. */
export function assertGitRepo(flag: string, repo: string): void {
  const isAbsolutePath = repo.startsWith("/") && !hasControlCharacter(repo);
  if (!isAbsolutePath && !GIT_URL.test(repo)) {
    throw new EjectInputError(
      `${flag} takes an https://, ssh://, file:// or git@host: URL, or an absolute path, not "${repo}".`,
    );
  }
  if (CREDENTIALS_IN_URL.test(repo)) {
    throw new EjectInputError(
      `${flag} must not carry credentials; anbase records the URL. Let git supply them (a credential helper, e.g. gh auth setup-git, or an SSH key).`,
    );
  }
}

export function assertGithubRepo(flag: string, repo: string): void {
  if (!GITHUB_REPO.test(repo)) {
    throw new EjectInputError(`${flag} takes OWNER/REPO, not "${repo}".`);
  }
}

/** Renders a `{{variable}}` template; an unknown variable is a usage error naming the flag. */
export function renderTemplate(
  flag: string,
  template: string,
  vars: Partial<Record<TemplateVariable, string>>,
): string {
  try {
    return interpolate(template, vars);
  } catch {
    const known = Object.keys(vars)
      .map((key) => `{{${key}}}`)
      .join(", ");
    throw new EjectInputError(`${flag} takes the placeholders ${known}.`);
  }
}

/** The ejected copy's directory, checked to stay inside the project. */
export function ejectDir(
  template: string | undefined,
  packageName: string,
): string {
  const rendered = renderTemplate(DIR_FLAG, template ?? EJECT_DEFAULTS.dir, {
    package: packageName,
    name: shortName(packageName),
  });
  const dir = normalizePath(rendered).replace(/\/$/, "");
  if (!isProjectPath(dir) || dir === "." || dir.split("/").includes("..")) {
    throw new EjectInputError(
      `${DIR_FLAG} must be a directory inside the project, not "${rendered}".`,
    );
  }
  return dir;
}

export function releaseTag(packageName: string, version: string): string {
  return interpolate(EJECT_DEFAULTS.tag, { package: packageName, version });
}

/** A flag value from a closed set, or `fallback` when the flag is not given. */
export function pickOne<T extends string>(
  flag: string,
  set: readonly T[],
  value: string | undefined,
  fallback: T,
): T {
  if (value === undefined) return fallback;
  const found = set.find((item) => item === value);
  if (found === undefined) {
    throw new EjectInputError(
      `${flagSpelling(flag)} takes one of ${set.join(", ")}, not "${value}".`,
    );
  }
  return found;
}

const HOSTNAME =
  /^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)*(:\d{1,5})?$/;

/** A GitHub hostname such as github.com or a GitHub Enterprise host. */
export function assertGithubHost(flag: string, host: string): void {
  if (!HOSTNAME.test(host)) {
    throw new EjectInputError(
      `${flag} takes a host name such as github.com, not "${host}".`,
    );
  }
}

function sshHost(host: string): string {
  return `${EJECT_DEFAULTS.githubSshUser}@${host}`;
}

/** The URL forms git accepts for a repository on `host`, each capturing OWNER/REPO. */
function githubUrls(host: string): RegExp[] {
  const https = escapeRegExp(`https://${host}/`);
  const ssh = escapeRegExp(`ssh://${sshHost(host)}/`);
  const scp = escapeRegExp(`${sshHost(host)}:`);
  const repo = "([^/]+\\/[^/]+?)(?:\\.git)?";
  return [
    new RegExp(`^${https}${repo}\\/?$`),
    new RegExp(`^${ssh}${repo}\\/?$`),
    new RegExp(`^${scp}${repo}$`),
  ];
}

/** OWNER/REPO of a git URL on `host`, or `undefined` for any other repository (a local clone). */
export function githubRepoOf(
  url: string,
  host: string = EJECT_DEFAULTS.githubHost,
): string | undefined {
  for (const pattern of githubUrls(host)) {
    const match = pattern.exec(url)?.[1];
    if (match !== undefined && GITHUB_REPO.test(match)) return match;
  }
  return undefined;
}

/** The host of an https, ssh or scp-style git URL, or `undefined` for a local path. */
export function gitHostOf(url: string): string | undefined {
  const scp = /^[A-Za-z0-9._-]+@([A-Za-z0-9.-]+):/.exec(url)?.[1];
  if (scp !== undefined) return scp;
  if (!URL.canParse(url)) return undefined;
  const { protocol, hostname } = new URL(url);
  const isRemote = protocol === "https:" || protocol === "ssh:";
  return isRemote && hostname !== "" ? hostname : undefined;
}

function usesSsh(url: string): boolean {
  return (
    url.startsWith("ssh://") || /^[A-Za-z0-9._-]+@[A-Za-z0-9.-]+:/.test(url)
  );
}

/** The URL to push OWNER/REPO over, on the same transport as the recorded repository: SSH stays SSH. */
export function pushUrlFor(
  recordedRepo: string,
  pushRepo: string,
  host: string = EJECT_DEFAULTS.githubHost,
): string {
  if (usesSsh(recordedRepo)) return `${sshHost(host)}:${pushRepo}.git`;
  return `https://${host}/${pushRepo}.git`;
}
