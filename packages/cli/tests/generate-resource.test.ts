import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  createCtx,
  createLogger,
  ExecError,
  type ExecResult,
  readManifest,
  run,
  writeManifest,
} from "@anbase/scaffold";
import { runDoctor } from "../src/commands/doctor";
import { generateResourceOutcome } from "../src/commands/generate-resource";
import { listCommand } from "../src/commands/list";
import { CLI_ERROR_CODE } from "../src/contract/codes";
import { modulesByIds } from "../src/discovery";
import { RESOURCE_GENERATOR_VERSION } from "../src/generators/resource/answers";
import type { BuiltInModuleId } from "../src/module-ids";
import { anbaseSpec } from "../src/versions";

const JSON_IO = { json: true };
const API: readonly BuiltInModuleId[] = [
  "base",
  "biome",
  "anbase",
  "shared",
  "db",
  "backend",
  "compose",
];
const NOTE_FIELDS =
  "resource.fields=title:text,body:text?,dueAt:timestamp?:index";
const ROUTES_BARREL = "apps/backend/src/routes/index.ts";
const SCHEMAS_BARREL = "packages/db/src/schemas/index.ts";
const FEATURE = "apps/backend/src/features/note";

let dir: string;
let calls: string[][];

async function scaffold(ids: readonly BuiltInModuleId[] = API): Promise<void> {
  const ctx = await createCtx({
    cwd: dir,
    scope: "@demo",
    appName: "demo",
    preset: "api",
    target: "render",
    log: createLogger({ quiet: true }),
  });
  await run(ctx, modulesByIds([...ids]), {});
  await ctx.saveManifest();
}

const OK: ExecResult = { exitCode: 0, stdout: "", stderr: "" };

async function recordingExec(
  cmd: string,
  args: readonly string[],
): Promise<ExecResult> {
  calls.push([cmd, ...args]);
  return OK;
}

async function generate(
  name: string,
  answers: readonly string[],
  dryRun = false,
) {
  return generateResourceOutcome(
    {
      name,
      answers,
      dryRun,
      yes: true,
      cwd: dir,
      exec: recordingExec,
      format: async () => {},
    },
    JSON_IO,
  );
}

async function text(path: string): Promise<string> {
  return readFile(join(dir, path), "utf8");
}

async function snapshot(
  paths: readonly string[],
): Promise<Record<string, string | null>> {
  const files: Record<string, string | null> = {};
  for (const path of paths) {
    files[path] = await text(path).catch(() => null);
  }
  return files;
}

const WATCHED = [
  ROUTES_BARREL,
  SCHEMAS_BARREL,
  ".anbase/manifest.json",
  "apps/backend/package.json",
  "packages/db/src/schemas/note.ts",
  `${FEATURE}/routes.ts`,
  "apps/backend/src/features/session.ts",
];

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), "anbase-generate-resource-"));
  calls = [];
});

afterEach(async () => {
  await rm(dir, { recursive: true, force: true });
});

describe("generate resource --dry-run", () => {
  test("lists every file, edit and install, and writes nothing", async () => {
    await scaffold();
    const before = await snapshot(WATCHED);
    const outcome = await generate("note", [NOTE_FIELDS], true);
    expect(outcome.failure).toBeUndefined();
    const data = outcome.data;
    expect(data.dryRun).toBe(true);
    expect(data.files).toEqual([
      { path: "packages/db/src/schemas/note.ts", change: "create" },
      { path: `${FEATURE}/schemas.ts`, change: "create" },
      { path: `${FEATURE}/repository.ts`, change: "create" },
      { path: `${FEATURE}/service.ts`, change: "create" },
      { path: `${FEATURE}/routes.ts`, change: "create" },
      { path: `${FEATURE}/service.test.ts`, change: "create" },
      { path: `${FEATURE}/routes.test.ts`, change: "create" },
      { path: "apps/backend/src/features/session.ts", change: "create" },
      { path: SCHEMAS_BARREL, change: "update" },
      { path: ROUTES_BARREL, change: "update" },
    ]);
    expect(data.installs?.[0]?.workspace).toBe("apps/backend");
    expect(data.installs?.[0]?.specs).toContain("@demo/db@workspace:*");
    expect(data.installs?.[0]?.specs).toContain("drizzle-zod@0.8.3");
    expect(data.answers).toMatchObject({
      fields: "title:text,body:text?,dueAt:timestamp?:index",
      plural: "notes",
      path: "/api/notes",
      scope: "none",
      timestamps: true,
      softDelete: false,
      pageSize: 20,
      maxPageSize: 100,
      dir: "features",
    });
    expect(await snapshot(WATCHED)).toEqual(before);
    expect(calls).toEqual([]);
  });
});

describe("generate resource", () => {
  test("writes the files, mounts the routes, exports the table, installs and records it", async () => {
    await scaffold();
    const outcome = await generate("note", [
      NOTE_FIELDS,
      "resource.scope=account_id",
    ]);
    expect(outcome.failure).toBeUndefined();
    expect(outcome.data.applied).toBe(true);

    const table = await text("packages/db/src/schemas/note.ts");
    expect(table).toContain('accountId: text("account_id").notNull(),');
    expect(table).toContain(
      'index("notes_keyset_idx").on(table.accountId, table.createdAt, table.id),',
    );
    expect(table).toContain(
      'index("notes_due_at_idx").on(table.accountId, table.dueAt),',
    );
    expect(await text(SCHEMAS_BARREL)).toEndWith('export * from "./note";\n');
    const barrel = await text(ROUTES_BARREL);
    expect(barrel).toContain(
      'import { noteRoutes } from "../features/note/routes";',
    );
    expect(barrel).toContain(".use(noteRoutes)");
    const routes = await text(`${FEATURE}/routes.ts`);
    expect(routes).toContain('import { resourceSession } from "../session";');
    expect(routes).toContain("scoped: true,");
    expect(await text("apps/backend/src/features/session.ts")).toContain(
      "return null;",
    );

    const pkg = JSON.parse(await text("apps/backend/package.json"));
    expect(pkg.scripts.test).toBe("bun --env-file=../../.env test");
    const install = calls.find((call) => call[1] === "add");
    expect(install).toContain(anbaseSpec("@anbase/resource"));

    const manifest = await readManifest(dir);
    expect(manifest?.resources?.note).toMatchObject({
      generator: "resource",
      version: RESOURCE_GENERATOR_VERSION,
      answers: { scope: "account_id", plural: "notes" },
    });
  });

  test("a second resource reuses the session file and mounts beside the first", async () => {
    await scaffold();
    await generate("note", [NOTE_FIELDS]);
    const session = await text("apps/backend/src/features/session.ts");
    const outcome = await generate("blogPost", ["resource.fields=title:text"]);
    expect(outcome.failure).toBeUndefined();
    const data = outcome.data;
    expect(data.files?.map((file) => file.path)).not.toContain(
      "apps/backend/src/features/session.ts",
    );
    expect(await text("apps/backend/src/features/session.ts")).toBe(session);
    const barrel = await text(ROUTES_BARREL);
    expect(barrel).toContain(".use(noteRoutes)");
    expect(barrel).toContain(".use(blogPostRoutes)");
    expect(await text("packages/db/src/schemas/blog-post.ts")).toContain(
      'export const blogPosts = pgTable(\n  "blog_posts",',
    );
    expect(
      await text("apps/backend/src/features/blog-post/routes.ts"),
    ).toContain('prefix: "/api/blog_posts",');
  });

  test("tests=off writes no test files and no test script", async () => {
    await scaffold();
    await generate("note", [NOTE_FIELDS, "resource.tests=off"]);
    expect(
      await text(`${FEATURE}/routes.test.ts`).catch(() => null),
    ).toBeNull();
    const pkg = JSON.parse(await text("apps/backend/package.json"));
    expect(pkg.scripts.test).toBeUndefined();
  });

  test("operations and guards reach the routes file", async () => {
    await scaffold();
    await generate("note", [
      NOTE_FIELDS,
      "resource.operations=list,get,create",
      "resource.guards=list:public,get:public",
      "resource.path=/api/v1/notes",
      "resource.pageSize=5",
      "resource.maxPageSize=50",
      "resource.softDelete=true",
      "resource.timestamps=false",
    ]);
    const routes = await text(`${FEATURE}/routes.ts`);
    expect(routes).toContain('operations: ["list", "get", "create"],');
    expect(routes).toContain("list: ROUTE_GUARD.public,");
    expect(routes).toContain("create: ROUTE_GUARD.session,");
    expect(routes).not.toContain("update:");
    expect(routes).toContain('prefix: "/api/v1/notes",');
    const repository = await text(`${FEATURE}/repository.ts`);
    expect(repository).toContain("pageSize: { default: 5, max: 50 },");
    expect(repository).toContain('softDelete: "deletedAt",');
    expect(repository).not.toContain("sort:");
    const table = await text("packages/db/src/schemas/note.ts");
    expect(table).toContain("...softDelete,");
    expect(table).not.toContain("timestamps");
  });

  test("with the auth module, the session file reads better-auth's session", async () => {
    await scaffold();
    const manifest = await readManifest(dir);
    if (manifest === null) throw new Error("no manifest");
    manifest.modules.auth = {
      version: "0.27.1",
      appliedAt: manifest.createdAt,
      answers: { organizations: true },
    };
    await writeManifest(dir, manifest);
    await generate("note", [NOTE_FIELDS, "resource.scope=organization_id"]);
    const session = await text("apps/backend/src/features/session.ts");
    expect(session).toContain('import { auth } from "../lib/auth";');
    expect(session).toContain(
      "auth.api.getSession({ headers: request.headers })",
    );
    expect(session).toContain('model: "member"');
    expect(session).toContain("scopeId: member === null ? null");
  });
});

describe("anbase list", () => {
  test("names the generator with every answer it takes", async () => {
    const outcome = await listCommand({}, JSON_IO);
    const [generator] = outcome.data.generators ?? [];
    expect(generator).toMatchObject({
      id: "resource",
      command: "anbase generate resource <name>",
      requires: ["db", "backend"],
    });
    expect(generator?.answers.fields?.kind).toBe("text");
    expect(generator?.answers.pageSize).toMatchObject({
      kind: "integer",
      default: 20,
    });
  });
});

describe("doctor and recorded resources", () => {
  test("lists recorded resources and warns when their files are gone", async () => {
    await scaffold();
    await generate("note", [NOTE_FIELDS]);
    const healthy = await runDoctor(
      { cwd: dir, fields: "resources,findings" },
      JSON_IO,
    );
    expect(healthy.data.resources).toEqual([
      {
        name: "note",
        generator: "resource",
        version: RESOURCE_GENERATOR_VERSION,
        missing: undefined,
      },
    ]);
    await rm(join(dir, `${FEATURE}/routes.ts`));
    const outcome = await runDoctor(
      { cwd: dir, fields: "resources,findings" },
      JSON_IO,
    );
    const finding = outcome.data.findings?.find(
      (f) => f.code === "RESOURCE_FILES_MISSING",
    );
    expect(finding?.message).toContain(`${FEATURE}/routes.ts`);
  });
});

describe("generate resource refusals", () => {
  test("a resource recorded under the same name is RESOURCE_EXISTS and changes nothing", async () => {
    await scaffold();
    await generate("note", [NOTE_FIELDS]);
    const before = await snapshot(WATCHED);
    calls = [];
    const outcome = await generate("note", [NOTE_FIELDS]);
    expect(outcome.failure?.code).toBe(CLI_ERROR_CODE.RESOURCE_EXISTS);
    expect(await snapshot(WATCHED)).toEqual(before);
    expect(calls).toEqual([]);
  });

  test("a file already at a target path is RESOURCE_EXISTS, naming it", async () => {
    await scaffold();
    await writeFile(join(dir, "packages/db/src/schemas/note.ts"), "// mine\n");
    const before = await snapshot(WATCHED);
    const outcome = await generate("note", [NOTE_FIELDS]);
    expect(outcome.failure?.code).toBe(CLI_ERROR_CODE.RESOURCE_EXISTS);
    expect(outcome.data.existing).toEqual(["packages/db/src/schemas/note.ts"]);
    expect(await snapshot(WATCHED)).toEqual(before);
  });

  test("another resource's plural or path is RESOURCE_EXISTS", async () => {
    await scaffold();
    await generate("note", [NOTE_FIELDS]);
    const samePath = await generate("memo", [
      NOTE_FIELDS,
      "resource.path=/api/notes",
    ]);
    expect(samePath.failure?.code).toBe(CLI_ERROR_CODE.RESOURCE_EXISTS);
    const samePlural = await generate("memo", [
      NOTE_FIELDS,
      "resource.plural=notes",
    ]);
    expect(samePlural.failure?.code).toBe(CLI_ERROR_CODE.RESOURCE_EXISTS);
  });

  test("a project without db or backend is MISSING_DEPENDENCY with the add to run", async () => {
    await scaffold(["base", "biome"]);
    const outcome = await generate("note", [NOTE_FIELDS]);
    expect(outcome.failure?.code).toBe(CLI_ERROR_CODE.MISSING_DEPENDENCY);
    expect(outcome.failure?.next?.map((step) => step.command)).toEqual([
      "anbase add db --yes",
      "anbase add backend --yes",
    ]);
  });

  test("no manifest is NOT_A_PROJECT", async () => {
    const outcome = await generate("note", [NOTE_FIELDS]);
    expect(outcome.failure?.code).toBe(CLI_ERROR_CODE.NOT_A_PROJECT);
  });

  test("a bad name is a usage error before anything is read", async () => {
    const outcome = await generate("Note", [NOTE_FIELDS]);
    expect(outcome.failure?.code).toBe(CLI_ERROR_CODE.INVALID_FLAG_VALUE);
    expect(outcome.failure?.exit).toBe(2);
  });

  test.each([
    [
      ["resource.scope=account_id", "resource.guards=public"],
      "cannot be public on a scoped resource",
    ],
    [["resource.pageSize=200"], "above maxPageSize 100"],
    [["resource.tests=off,route"], "cannot be combined"],
    [["resource.colour=red"], "unknown key"],
    [["auth.methods=password"], "resource.<key>=<value>"],
    [["resource.path=/api/auth/notes"], "generated routes use"],
    [["resource.path=/api/Notes"], "snake_case path"],
  ])("refuses %p", async (answers, message) => {
    await scaffold();
    const outcome = await generate("note", [NOTE_FIELDS, ...answers]);
    expect(outcome.failure?.code).toBe(CLI_ERROR_CODE.INVALID_ANSWER);
    expect(outcome.failure?.message).toContain(message);
  });

  test.each([
    ["", "fields"],
    ["title:string", '"string" is not a type'],
    ["id:text", "the name is taken"],
    ["title:text,title:text", "the name is taken"],
    ["flag:boolean:default=yes", "default=yes is not a boolean default"],
    ["data:jsonb:default=x", "takes no default"],
    ["title:text:primary", 'unknown modifier "primary"'],
  ])("refuses fields %p", async (fields, message) => {
    await scaffold();
    const outcome = await generate("note", [`resource.fields=${fields}`]);
    expect(outcome.failure?.code).toBe(CLI_ERROR_CODE.INVALID_ANSWER);
    expect(outcome.failure?.message).toContain(message);
  });

  test("dir=lib writes beside the project's lib, and refuses a lib/session.ts that is not the guard", async () => {
    await scaffold();
    const ok = await generate("note", [NOTE_FIELDS, "resource.dir=lib"]);
    expect(ok.failure).toBeUndefined();
    expect(await text("apps/backend/src/lib/note/routes.ts")).toContain(
      'import { resourceSession } from "../session";',
    );
    await mkdir(join(dir, "apps/backend/src/other"), { recursive: true });
    await writeFile(
      join(dir, "apps/backend/src/other/session.ts"),
      "export const x = 1;\n",
    );
    const before = await snapshot(WATCHED);
    const refused = await generate("memo", [NOTE_FIELDS, "resource.dir=other"]);
    expect(refused.failure?.code).toBe(CLI_ERROR_CODE.RENDER_REFUSED);
    expect(refused.failure?.message).toContain("exports no resourceSession");
    expect(await snapshot(WATCHED)).toEqual(before);
  });

  test("an unscoped resource with update or delete carries RESOURCE_SHARED_ROWS; a scoped one does not", async () => {
    await scaffold();
    const shared = await generate("note", [NOTE_FIELDS], true);
    expect(shared.data.warnings?.map((w) => w.code)).toEqual([
      "RESOURCE_SHARED_ROWS",
    ]);
    const scoped = await generate(
      "note",
      [NOTE_FIELDS, "resource.scope=account_id"],
      true,
    );
    expect(scoped.data.warnings).toEqual([]);
  });

  test("RESOURCE_SHARED_ROWS names who can write: signed-in callers, or anyone for a public write", async () => {
    await scaffold();
    const session = await generate("note", [NOTE_FIELDS], true);
    expect(session.data.warnings?.[0]?.message).toBe(
      "note has no scope, so any signed-in caller can update and delete every row.",
    );
    const mixed = await generate(
      "note",
      [NOTE_FIELDS, "resource.guards=update:public"],
      true,
    );
    expect(mixed.data.warnings?.[0]?.message).toBe(
      "note has no scope, so any signed-in caller can delete, and anyone, signed in or not, can update every row.",
    );
  });

  test("an unscoped resource that serves no update or delete carries no warning", async () => {
    await scaffold();
    const readOnly = await generate(
      "note",
      [NOTE_FIELDS, "resource.operations=list,get,create"],
      true,
    );
    expect(readOnly.data.warnings).toEqual([]);
  });

  test("a failed install that touched package.json puts it back too", async () => {
    await scaffold();
    const before = await snapshot(WATCHED);
    const pkgPath = join(dir, "apps/backend/package.json");
    const outcome = await generateResourceOutcome(
      {
        name: "note",
        answers: [NOTE_FIELDS],
        dryRun: false,
        yes: true,
        cwd: dir,
        exec: async (cmd, args) => {
          const pkg = JSON.parse(await readFile(pkgPath, "utf8"));
          pkg.dependencies = { ...pkg.dependencies, half: "1.0.0" };
          await writeFile(pkgPath, JSON.stringify(pkg));
          throw new ExecError(
            "bun add failed",
            cmd,
            args,
            1,
            "",
            "registry down",
          );
        },
        format: async () => {},
      },
      JSON_IO,
    );
    expect(outcome.failure?.code).toBe(CLI_ERROR_CODE.COMMAND_FAILED);
    expect(await snapshot(WATCHED)).toEqual(before);
  });

  test("a failed install deletes what it wrote and puts the barrels back", async () => {
    await scaffold();
    const before = await snapshot(WATCHED);
    const outcome = await generateResourceOutcome(
      {
        name: "note",
        answers: [NOTE_FIELDS],
        dryRun: false,
        yes: true,
        cwd: dir,
        exec: async (cmd, args) => {
          throw new ExecError(
            "bun add failed",
            cmd,
            args,
            1,
            "",
            "registry down",
          );
        },
        format: async () => {},
      },
      JSON_IO,
    );
    expect(outcome.failure?.code).toBe(CLI_ERROR_CODE.COMMAND_FAILED);
    expect(await snapshot(WATCHED)).toEqual(before);
    expect((await readManifest(dir))?.resources).toBeUndefined();
  });
});
