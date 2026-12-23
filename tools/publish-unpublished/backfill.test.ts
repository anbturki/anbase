import { afterEach, describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { RegistryPort } from "../publish-drift/registry";
import {
  applyBackfill,
  BACKFILL_STATUS,
  createGitHistory,
  planBackfill,
} from "./backfill";
import { createGitReleaseTags } from "./release-tag";

const created: string[] = [];

afterEach(() => {
  for (const dir of created.splice(0)) {
    rmSync(dir, { recursive: true, force: true });
  }
});

const GIT_IDENTITY = {
  GIT_AUTHOR_NAME: "test",
  GIT_AUTHOR_EMAIL: "test@example.com",
  GIT_COMMITTER_NAME: "test",
  GIT_COMMITTER_EMAIL: "test@example.com",
};

Object.assign(process.env, GIT_IDENTITY);

function repo(): {
  readonly dir: string;
  git(...args: string[]): Promise<string>;
  writeManifest(name: string, version: string): void;
} {
  const dir = mkdtempSync(join(tmpdir(), "anbase-backfill-"));
  created.push(dir);
  return {
    dir,
    async git(...args) {
      const output = await Bun.$`git ${args}`
        .cwd(dir)
        .env({ ...process.env, ...GIT_IDENTITY })
        .quiet()
        .text();
      return output.trim();
    },
    writeManifest(name, version) {
      const packageDir = join(dir, "packages", name);
      mkdirSync(packageDir, { recursive: true });
      writeFileSync(
        join(packageDir, "package.json"),
        JSON.stringify({ name: `@anbase/${name}`, version }),
      );
    },
  };
}

function fakeRegistry(
  published: Record<string, readonly string[]>,
): RegistryPort {
  return {
    async versions(name) {
      const versions = published[name];
      if (versions === undefined) {
        return null;
      }
      return Object.fromEntries(
        versions.map((version) => [version, { tarball: "" }]),
      );
    },
    async snapshot() {
      throw new Error("backfill never downloads a tarball");
    },
  };
}

async function commit(r: ReturnType<typeof repo>, message: string) {
  await r.git("add", "-A");
  await r.git("commit", "-q", "-m", message);
  return r.git("rev-parse", "HEAD");
}

describe("planBackfill", () => {
  test("tags each published version at the merge that brought it to main", async () => {
    const r = repo();
    await r.git("init", "-q", "-b", "main");
    r.writeManifest("logger", "0.1.0");
    const first = await commit(r, "logger 0.1.0");

    await r.git("checkout", "-q", "-b", "feature");
    r.writeManifest("logger", "0.2.0");
    const branchBump = await commit(r, "bump logger");
    r.writeManifest("logger", "0.2.0");
    writeFileSync(join(r.dir, "packages/logger/fix.txt"), "late fix");
    await commit(r, "late fix on the branch");
    await r.git("checkout", "-q", "main");
    await r.git("merge", "-q", "--no-ff", "-m", "merge feature", "feature");
    const merge = await r.git("rev-parse", "HEAD");

    r.writeManifest("logger", "0.3.0");
    await commit(r, "logger 0.3.0, never published");

    const tags = createGitReleaseTags(r.dir);
    const entries = await planBackfill({
      repoRoot: r.dir,
      packagesDir: "packages",
      scope: "@anbase",
      ref: "HEAD",
      registry: fakeRegistry({ "@anbase/logger": ["0.2.0", "0.1.0", "0.0.9"] }),
      git: createGitHistory(r.dir),
      tags,
    });

    expect(merge).not.toBe(branchBump);
    expect(entries).toEqual([
      { tag: "@anbase/logger@0.0.9", status: BACKFILL_STATUS.notInHistory },
      {
        tag: "@anbase/logger@0.1.0",
        status: BACKFILL_STATUS.create,
        commit: first,
      },
      {
        tag: "@anbase/logger@0.2.0",
        status: BACKFILL_STATUS.create,
        commit: merge,
      },
    ]);
  });

  test("leaves existing tags alone and applies only new ones", async () => {
    const r = repo();
    await r.git("init", "-q", "-b", "main");
    r.writeManifest("ui", "1.0.0");
    const v1 = await commit(r, "ui 1.0.0");
    r.writeManifest("ui", "1.1.0");
    const v11 = await commit(r, "ui 1.1.0");
    await r.git("tag", "-a", "@anbase/ui@1.0.0", "-m", "@anbase/ui@1.0.0", v1);

    const tags = createGitReleaseTags(r.dir);
    const entries = await planBackfill({
      repoRoot: r.dir,
      packagesDir: "packages",
      scope: "@anbase",
      ref: "HEAD",
      registry: fakeRegistry({ "@anbase/ui": ["1.0.0", "1.1.0"] }),
      git: createGitHistory(r.dir),
      tags,
    });

    expect(entries.map((entry) => entry.status)).toEqual([
      BACKFILL_STATUS.exists,
      BACKFILL_STATUS.create,
    ]);
    expect(await r.git("tag", "--list")).toBe("@anbase/ui@1.0.0");

    expect(await applyBackfill(entries, tags)).toEqual(["@anbase/ui@1.1.0"]);
    expect(await r.git("rev-list", "-n", "1", "@anbase/ui@1.1.0")).toBe(v11);
    expect(await r.git("cat-file", "-t", "@anbase/ui@1.1.0")).toBe("tag");
    expect(
      await r.git(
        "tag",
        "-l",
        "--format=%(contents:subject)",
        "@anbase/ui@1.1.0",
      ),
    ).toBe("@anbase/ui@1.1.0");
  });

  test("--current tags only the ref's own published versions, at the ref", async () => {
    const r = repo();
    await r.git("init", "-q", "-b", "main");
    r.writeManifest("ui", "1.0.0");
    r.writeManifest("db", "2.0.0");
    await commit(r, "ui 1.0.0, db 2.0.0");
    r.writeManifest("ui", "1.1.0");
    r.writeManifest("db", "2.1.0");
    const head = await commit(r, "ui 1.1.0, db 2.1.0");

    const entries = await planBackfill({
      repoRoot: r.dir,
      packagesDir: "packages",
      scope: "@anbase",
      ref: "HEAD",
      registry: fakeRegistry({
        "@anbase/ui": ["1.0.0", "1.1.0"],
        "@anbase/db": ["2.0.0"],
      }),
      git: createGitHistory(r.dir),
      tags: createGitReleaseTags(r.dir),
      current: true,
    });

    expect(entries).toEqual([
      { tag: "@anbase/ui@1.1.0", status: BACKFILL_STATUS.create, commit: head },
    ]);
  });
});
