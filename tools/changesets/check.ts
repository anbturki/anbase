import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { workspaceMemberManifests } from "../lib/manifests";
import { isSemverRange } from "../lib/range";

/** Workspace members under this directory are published; every other member is ignored by Changesets. */
export const PUBLISHED_DIR = "packages";
export const CONFIG_FILE = ".changeset/config.json";
export const LOCKFILE = "bun.lock";
const INTERNAL_SCOPE = "@anbase/";
const WORKSPACE_PROTOCOL = "workspace:";
const LOCKFILE_FIX =
  "bun install; only if the installed bun does not refresh workspace versions (seen on 1.3.x), regenerate with rm bun.lock && bun install and review the diff: it re-resolves every external dependency";

export const VIOLATION_KIND = {
  ignoreMissing: "ignore-missing",
  ignoreExtra: "ignore-extra",
  peerRange: "peer-range",
  lockfileVersion: "lockfile-version",
} as const;
export type ViolationKind =
  (typeof VIOLATION_KIND)[keyof typeof VIOLATION_KIND];

export interface Violation {
  readonly kind: ViolationKind;
  readonly detail: string;
  readonly fix: string;
}

interface Member {
  readonly dir: string;
  readonly name: string;
  readonly version?: string;
  readonly peerDependencies: Readonly<Record<string, string>>;
}

export function checkChangesets(repoRoot: string): Violation[] {
  const members = readMembers(repoRoot);
  return [
    ...ignoreViolations(readIgnore(repoRoot), members),
    ...peerRangeViolations(members),
    ...lockfileViolations(readLockfileVersions(repoRoot), members),
  ];
}

function ignoreViolations(
  ignore: readonly string[],
  members: readonly Member[],
): Violation[] {
  const expected = members
    .filter((member) => !isPublished(member))
    .map((member) => member.name);
  const missing = expected.filter((name) => !ignore.includes(name));
  const extra = ignore.filter((name) => !expected.includes(name));
  return [
    ...missing.map((name) => ({
      kind: VIOLATION_KIND.ignoreMissing,
      detail: `${name} is a workspace member outside ${PUBLISHED_DIR}/ but not in ${CONFIG_FILE} ignore`,
      fix: `add "${name}" to ignore in ${CONFIG_FILE}`,
    })),
    ...extra.map((name) => ({
      kind: VIOLATION_KIND.ignoreExtra,
      detail: `${CONFIG_FILE} ignores ${name}, which is not a workspace member outside ${PUBLISHED_DIR}/`,
      fix: `remove "${name}" from ignore in ${CONFIG_FILE}`,
    })),
  ];
}

function peerRangeViolations(members: readonly Member[]): Violation[] {
  const versions = new Map(
    members.map((member) => [member.name, member.version]),
  );
  const violations: Violation[] = [];
  for (const member of members.filter(isPublished)) {
    for (const [name, range] of Object.entries(member.peerDependencies)) {
      const siblingVersion = versions.get(name);
      const isHandSetSiblingRange =
        name.startsWith(INTERNAL_SCOPE) &&
        !range.startsWith(WORKSPACE_PROTOCOL) &&
        siblingVersion !== undefined;
      if (!isHandSetSiblingRange) {
        continue;
      }
      const problem = peerRangeProblem(siblingVersion, range);
      if (problem === undefined) {
        continue;
      }
      violations.push({
        kind: VIOLATION_KIND.peerRange,
        detail: `${member.dir}: peerDependencies ${name} "${range}" ${problem} ${name}@${siblingVersion}`,
        fix: `in ${member.dir}: bun pm pkg set 'peerDependencies.${name}=^${siblingVersion}', then add a --patch changeset for ${member.name}`,
      });
    }
  }
  return violations;
}

// Bun.semver.satisfies is true for a range it cannot parse, so only plain
// ranges are handed to it.
function peerRangeProblem(version: string, range: string): string | undefined {
  if (!isSemverRange(range)) {
    return "is not a plain ^/~/exact range this check can verify against";
  }
  if (!Bun.semver.satisfies(version, range)) {
    return "does not allow";
  }
  return undefined;
}

function lockfileViolations(
  locked: ReadonlyMap<string, string | undefined>,
  members: readonly Member[],
): Violation[] {
  const violations: Violation[] = [];
  for (const member of members) {
    if (member.version === undefined) {
      continue;
    }
    const recorded = locked.get(member.dir);
    if (recorded === member.version) {
      continue;
    }
    violations.push({
      kind: VIOLATION_KIND.lockfileVersion,
      detail: lockfileDetail(member, recorded),
      fix: LOCKFILE_FIX,
    });
  }
  return violations;
}

function lockfileDetail(member: Member, recorded: string | undefined): string {
  const subject = `${member.name} (${member.dir})`;
  if (recorded === undefined) {
    return `${LOCKFILE} does not record ${subject}`;
  }
  return `${LOCKFILE} records ${subject} at ${recorded}, package.json has ${member.version}`;
}

function isPublished(member: Member): boolean {
  return member.dir.startsWith(`${PUBLISHED_DIR}/`);
}

function readMembers(repoRoot: string): Member[] {
  return workspaceMemberManifests(repoRoot).map((manifest) => {
    const contents = readRecord(repoRoot, manifest, JSON.parse);
    if (typeof contents.name !== "string") {
      throw new Error(`${manifest} has no name`);
    }
    return {
      dir: dirname(manifest),
      name: contents.name,
      version: optionalString(contents.version),
      peerDependencies: stringRecord(contents.peerDependencies),
    };
  });
}

function readIgnore(repoRoot: string): string[] {
  const config = readRecord(repoRoot, CONFIG_FILE, JSON.parse);
  const ignore = Array.isArray(config.ignore) ? config.ignore : [];
  return ignore.filter((entry): entry is string => typeof entry === "string");
}

// bun.lock is JSONC: trailing commas are allowed.
function readLockfileVersions(
  repoRoot: string,
): Map<string, string | undefined> {
  const lockfile = readRecord(repoRoot, LOCKFILE, Bun.JSONC.parse);
  const workspaces = isRecord(lockfile.workspaces) ? lockfile.workspaces : {};
  const versions = new Map<string, string | undefined>();
  for (const [dir, entry] of Object.entries(workspaces)) {
    const version = isRecord(entry) ? optionalString(entry.version) : undefined;
    versions.set(dir, version);
  }
  return versions;
}

function readRecord(
  repoRoot: string,
  relativePath: string,
  parse: (text: string) => unknown,
): Record<string, unknown> {
  const path = join(repoRoot, relativePath);
  if (!existsSync(path)) {
    throw new Error(`${relativePath} is missing`);
  }
  const parsed = parse(readFileSync(path, "utf8"));
  if (!isRecord(parsed)) {
    throw new Error(`${relativePath} is not a JSON object`);
  }
  return parsed;
}

function stringRecord(value: unknown): Record<string, string> {
  if (!isRecord(value)) {
    return {};
  }
  const entries = Object.entries(value).filter(
    (entry): entry is [string, string] => typeof entry[1] === "string",
  );
  return Object.fromEntries(entries);
}

function optionalString(value: unknown): string | undefined {
  return typeof value === "string" ? value : undefined;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
