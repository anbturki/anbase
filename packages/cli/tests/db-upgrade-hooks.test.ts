import { afterEach, beforeEach, describe, expect, spyOn, test } from "bun:test";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  type Answers,
  createCtx,
  createLogger,
  type ExecOptions,
  MANIFEST_PATH,
  readManifest,
  run,
} from "@anbase/scaffold";
import { upgradeCommand } from "../src/commands/upgrade";
import { listBuiltInModules, modulesByIds } from "../src/discovery";
import { parseAuditHeader } from "../src/modules/audit/sql";
import { parseAppRoleHeader } from "../src/modules/db/app-role-sql";
import { PRESETS } from "../src/presets";
import { outcomeExit } from "../src/results/command-io";

const JOURNAL = "packages/db/drizzle/meta/_journal.json";
const OK = { stdout: "", stderr: "", exitCode: 0 };
const noFormat = async () => {};

let dir: string;
let generated: string[];

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "anbase-cli-db-upgrade-"));
  generated = [];
  spyOn(console, "log").mockImplementation(() => {});
  spyOn(console, "error").mockImplementation(() => {});
  spyOn(console, "warn").mockImplementation(() => {});
});

afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

function tags(): string[] {
  if (!existsSync(join(dir, JOURNAL))) return [];
  const journal = JSON.parse(readFileSync(join(dir, JOURNAL), "utf8")) as {
    entries: { tag: string }[];
  };
  return journal.entries.map((entry) => entry.tag);
}

function migration(tag: string): string {
  return readFileSync(join(dir, `packages/db/drizzle/${tag}.sql`), "utf8");
}

// Stands in for `bun run db:generate [--custom] --name=<n>`: drizzle-kit 0.31
// appends a journal entry and writes the migration file.
async function fakeExec(
  _cmd: string,
  args: readonly string[],
  _opts?: ExecOptions,
) {
  if (args[1] !== "db:generate") return OK;
  const name = args.find((arg) => arg.startsWith("--name="))?.slice(7);
  const path = join(dir, JOURNAL);
  mkdirSync(join(dir, "packages/db/drizzle/meta"), { recursive: true });
  const existing = tags();
  const tag = `${String(existing.length).padStart(4, "0")}_${name}`;
  const entries = [...existing, tag].map((t, idx) => ({ idx, tag: t }));
  writeFileSync(path, JSON.stringify({ entries }));
  writeFileSync(
    join(dir, `packages/db/drizzle/${tag}.sql`),
    "-- Custom SQL migration file, put your code below! --",
  );
  generated.push(tag);
  return OK;
}

async function init(
  ids: readonly string[],
  answers: Record<string, Answers>,
): Promise<void> {
  const ctx = await createCtx({
    cwd: dir,
    scope: "@demo",
    appName: "demo",
    preset: "api",
    log: createLogger({ quiet: true }),
  });
  ctx.exec = fakeExec;
  await run(ctx, modulesByIds(ids), { answers });
}

function upgrade(answers: readonly string[], apply: boolean) {
  return upgradeCommand({
    moduleIds: [],
    apply,
    adopt: [],
    keep: [],
    take: [],
    answers,
    assumeDefaults: false,
    cwd: dir,
    modules: listBuiltInModules(),
    format: noFormat,
    formatWritten: noFormat,
    exec: fakeExec,
  }).then(outcomeExit);
}

function manifestText(): string {
  return readFileSync(join(dir, MANIFEST_PATH), "utf8");
}

const API = PRESETS.api.modules;

describe("anbase upgrade db app-role answers", () => {
  test("--apply writes the delta migration and records the answer in one command", async () => {
    await init(API, { db: { appRole: "app_user" } });
    expect(tags()).toEqual(["0000_app_role_grants"]);

    const code = await upgrade(["db.appRoleAccess=read"], true);

    expect(code).toBe(0);
    expect(tags()).toEqual(["0000_app_role_grants", "0001_app_role_grants"]);
    expect(parseAppRoleHeader(migration("0001_app_role_grants"))?.access).toBe(
      "read",
    );
    expect(migration("0001_app_role_grants")).toContain(
      `REVOKE INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA "public" FROM "app_user";`,
    );
    const manifest = await readManifest(dir);
    expect(manifest?.modules.db?.answers?.appRoleAccess).toBe("read");
  });

  test("a dry run plans the migration and writes nothing", async () => {
    await init(API, { db: { appRole: "app_user" } });
    const before = manifestText();

    const code = await upgrade(["db.appRoleAccess=read"], false);

    expect(code).toBe(0);
    expect(tags()).toEqual(["0000_app_role_grants"]);
    expect(manifestText()).toBe(before);
  });

  for (const apply of [false, true]) {
    test(`a refused rename fails before the answer is recorded (apply: ${apply})`, async () => {
      await init(API, { db: { appRole: "app_user" } });
      const before = manifestText();

      const code = await upgrade(["db.appRole=other_role"], apply);

      expect(code).toBe(1);
      expect(manifestText()).toBe(before);
      expect(tags()).toEqual(["0000_app_role_grants"]);
    });
  }

  test("turning revokePublicCreate off is refused before anything is recorded", async () => {
    await init(API, { db: { appRole: "app_user" } });
    const before = manifestText();

    const code = await upgrade(["db.revokePublicCreate=false"], true);

    expect(code).toBe(1);
    expect(manifestText()).toBe(before);
  });

  test("an unchanged project runs no generator", async () => {
    await init(API, { db: { appRole: "app_user" } });
    generated = [];

    expect(await upgrade([], true)).toBe(0);
    expect(generated).toEqual([]);
  });
});

describe("anbase upgrade audit answers", () => {
  const WITH_AUDIT = [...API, "audit"];

  test("a moved audit table is refused before the answer is recorded", async () => {
    await init(WITH_AUDIT, { db: {}, audit: {} });
    const before = manifestText();

    const code = await upgrade(["audit.tableName=events_log"], true);

    expect(code).toBe(1);
    expect(manifestText()).toBe(before);
  });

  test("a db grant change is followed by audit's revoke migration, in one --apply", async () => {
    await init(WITH_AUDIT, { db: { appRole: "app_user" }, audit: {} });
    const before = tags();

    const code = await upgrade(["db.appRoleAccess=read"], true);

    expect(code).toBe(0);
    const added = tags().slice(before.length);
    expect(added).toEqual([
      `000${before.length}_app_role_grants`,
      `000${before.length + 1}_audit_append_only`,
    ]);
    const audit = migration(added[1] ?? "");
    expect(parseAuditHeader(audit)?.role).toBe("app_user");
    expect(audit).toContain(`REVOKE ALL ON TABLE "audit_events"`);
  });
});
