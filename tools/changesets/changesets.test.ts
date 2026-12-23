import { afterEach, describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import {
  CONFIG_FILE,
  checkChangesets,
  LOCKFILE,
  VIOLATION_KIND,
  type Violation,
} from "./check";

type Json = Record<string, unknown>;

const created: string[] = [];

afterEach(() => {
  for (const dir of created.splice(0)) {
    rmSync(dir, { recursive: true, force: true });
  }
});

const MEMBERS: Record<string, Json> = {
  "packages/errors": { name: "@anbase/errors", version: "0.3.1" },
  "packages/auth": {
    name: "@anbase/auth",
    version: "0.3.0",
    peerDependencies: { "@anbase/errors": "^0.3.0", react: "^19.0.0" },
    devDependencies: { "@anbase/errors": "workspace:*" },
  },
  "docs/site": { name: "site", version: "0.0.15" },
};

interface Fixture {
  readonly members?: Record<string, Json>;
  readonly ignore?: readonly string[];
  /** Overrides the version bun.lock records per member directory; `null` leaves the member out. */
  readonly locked?: Record<string, string | null>;
  /** The root manifest's `workspaces` value. */
  readonly workspaces?: unknown;
  /** Files left out of the fixture. */
  readonly omit?: readonly string[];
}

function run(fixture: Fixture = {}): Violation[] {
  return checkChangesets(repoWith(fixture));
}

function repoWith(fixture: Fixture): string {
  const repoRoot = mkdtempSync(join(tmpdir(), "anbase-changesets-"));
  created.push(repoRoot);
  const members = fixture.members ?? MEMBERS;
  const omit = fixture.omit ?? [];
  const workspaces = fixture.workspaces ?? ["packages/*", "docs/*"];
  write(repoRoot, "package.json", { workspaces });
  for (const [dir, manifest] of Object.entries(members)) {
    write(repoRoot, `${dir}/package.json`, manifest);
  }
  if (!omit.includes(CONFIG_FILE)) {
    write(repoRoot, CONFIG_FILE, { ignore: fixture.ignore ?? ["site"] });
  }
  if (!omit.includes(LOCKFILE)) {
    writeText(repoRoot, LOCKFILE, lockfile(members, fixture.locked ?? {}));
  }
  return repoRoot;
}

// Written the way bun writes it, with trailing commas.
function lockfile(
  members: Record<string, Json>,
  locked: Record<string, string | null>,
): string {
  const entries: string[] = ['    "": { "name": "root", },'];
  for (const [dir, manifest] of Object.entries(members)) {
    const version = dir in locked ? locked[dir] : manifest.version;
    if (version === null) {
      continue;
    }
    entries.push(
      `    "${dir}": { "name": "${manifest.name}", "version": "${version}", },`,
    );
  }
  return `{\n  "lockfileVersion": 1,\n  "workspaces": {\n${entries.join("\n")}\n  },\n}\n`;
}

function write(repoRoot: string, relativePath: string, contents: Json): void {
  writeText(repoRoot, relativePath, JSON.stringify(contents));
}

function writeText(
  repoRoot: string,
  relativePath: string,
  contents: string,
): void {
  const absolute = join(repoRoot, relativePath);
  mkdirSync(dirname(absolute), { recursive: true });
  writeFileSync(absolute, contents, "utf8");
}

describe("checkChangesets", () => {
  test("a consistent tree has no violations", () => {
    expect(run()).toEqual([]);
  });

  test("names a non-published member missing from ignore", () => {
    const violations = run({ ignore: [] });
    expect(violations).toEqual([
      {
        kind: VIOLATION_KIND.ignoreMissing,
        detail:
          "site is a workspace member outside packages/ but not in .changeset/config.json ignore",
        fix: 'add "site" to ignore in .changeset/config.json',
      },
    ]);
  });

  test("names an ignore entry that is published or not a member", () => {
    const violations = run({ ignore: ["site", "@anbase/auth", "gone"] });
    expect(violations.map((violation) => violation.kind)).toEqual([
      VIOLATION_KIND.ignoreExtra,
      VIOLATION_KIND.ignoreExtra,
    ]);
    expect(violations.map((violation) => violation.fix)).toEqual([
      'remove "@anbase/auth" from ignore in .changeset/config.json',
      'remove "gone" from ignore in .changeset/config.json',
    ]);
  });

  test("flags a hand-set peer range the sibling's version left behind", () => {
    const members = {
      ...MEMBERS,
      "packages/errors": { name: "@anbase/errors", version: "0.4.0" },
    };
    expect(run({ members })).toEqual([
      {
        kind: VIOLATION_KIND.peerRange,
        detail:
          'packages/auth: peerDependencies @anbase/errors "^0.3.0" does not allow @anbase/errors@0.4.0',
        fix: "in packages/auth: bun pm pkg set 'peerDependencies.@anbase/errors=^0.4.0', then add a --patch changeset for @anbase/auth",
      },
    ]);
  });

  test("flags a peer range Bun.semver cannot parse, which it would otherwise accept", () => {
    expect(peerDetails("latest")).toEqual([
      'packages/auth: peerDependencies @anbase/errors "latest" is not a plain ^/~/exact range this check can verify against @anbase/errors@0.3.1',
    ]);
  });

  test("flags a valid range that is not a plain ^/~/exact range, even when it allows the version", () => {
    expect(Bun.semver.satisfies("0.3.1", ">=0.3.0 <1.0.0")).toBe(true);
    expect(peerDetails(">=0.3.0 <1.0.0")).toEqual([
      'packages/auth: peerDependencies @anbase/errors ">=0.3.0 <1.0.0" is not a plain ^/~/exact range this check can verify against @anbase/errors@0.3.1',
    ]);
  });

  test("leaves workspace: peers and non-sibling peers alone", () => {
    const auth = MEMBERS["packages/auth"];
    const members = {
      ...MEMBERS,
      "packages/auth": {
        ...auth,
        peerDependencies: {
          "@anbase/errors": "workspace:*",
          "@anbase/elsewhere": "^9.0.0",
        },
      },
    };
    expect(run({ members })).toEqual([]);
  });

  test("flags a bun.lock workspace version that differs from package.json", () => {
    const violations = run({ locked: { "packages/errors": "0.3.0" } });
    expect(violations).toEqual([
      {
        kind: VIOLATION_KIND.lockfileVersion,
        detail:
          "bun.lock records @anbase/errors (packages/errors) at 0.3.0, package.json has 0.3.1",
        fix: "bun install; only if the installed bun does not refresh workspace versions (seen on 1.3.x), regenerate with rm bun.lock && bun install and review the diff: it re-resolves every external dependency",
      },
    ]);
  });

  test("flags a member bun.lock does not record", () => {
    const violations = run({ locked: { "docs/site": null } });
    expect(violations.map((violation) => violation.detail)).toEqual([
      "bun.lock does not record site (docs/site)",
    ]);
  });

  test("reads members from the object form of workspaces", () => {
    const violations = run({
      workspaces: { packages: ["packages/*", "docs/*"] },
      ignore: [],
    });
    expect(violations.map((violation) => violation.kind)).toEqual([
      VIOLATION_KIND.ignoreMissing,
    ]);
  });

  test.each([CONFIG_FILE, LOCKFILE])("names %s when it is missing", (file) => {
    const repoRoot = repoWith({ omit: [file] });
    expect(() => checkChangesets(repoRoot)).toThrow(`${file} is missing`);
  });

  test("names a member manifest with no name", () => {
    const members = { ...MEMBERS, "packages/nameless": { version: "1.0.0" } };
    const repoRoot = repoWith({
      members,
      locked: { "packages/nameless": null },
    });
    expect(() => checkChangesets(repoRoot)).toThrow(
      "packages/nameless/package.json has no name",
    );
  });
});

function peerDetails(range: string): string[] {
  const auth = MEMBERS["packages/auth"];
  const members = {
    ...MEMBERS,
    "packages/auth": { ...auth, peerDependencies: { "@anbase/errors": range } },
  };
  return run({ members }).map((violation) => violation.detail);
}
