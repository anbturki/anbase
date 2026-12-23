import type { Answers, Ctx, SiblingEvent } from "@anbase/scaffold";
import type { RenderCheck } from "../../answers";
import type { BuiltInModule } from "../../module-ids";
import { anbaseSpec } from "../../versions";
import { withExtensionExport } from "../extension";
import { externalSpecs, modulePackages } from "../external-packages";
import { deleteGenerated, replaceGenerated } from "../generated";
import {
  ANBASE_DB_PACKAGE,
  BACKEND_DIR,
  DB_DIR,
  DB_SCHEMAS_BARREL,
  dbPackage,
  workspaceSpec,
} from "../paths";
import { removeIfUnused } from "../unused-package";
import { MODULE_WARNING_CODE, warn } from "../warnings";
import { BACKEND_WORKERS_MODULE_ID } from "../workers/module-id";
import {
  RATE_LIMIT_STORAGE,
  type RateLimitAnswers,
  type RateLimitPlan,
  rateLimitAnswerSpecs,
  resolveRateLimit,
} from "./answers";
import {
  planRateLimitMigration,
  refuseAppendOnly,
  refuseTableMove,
  syncRateLimitMigration,
} from "./migration";
import { RATE_LIMIT_MODULE_ID } from "./module-id";
import {
  RATE_LIMIT_LIB_PATH,
  RATE_LIMIT_SCHEMA_FILE,
  RATE_LIMIT_SCHEMA_PATH,
  rateLimitLibFile,
  rateLimitLibFiles,
  rateLimitSchemaFile,
} from "./sources";

const MODULE_VERSION = "0.1.0";

// The table and the limiter are built from one drizzle-orm, the db package's.
export const RATE_LIMIT_EXTERNAL_PACKAGES = modulePackages(["drizzle-orm"]);

const RATE_LIMIT_PACKAGE = "@anbase/rate-limit";
const SCHEMA_EXPORT = `export * from "./${RATE_LIMIT_SCHEMA_FILE}";`;

function isDatabase(plan: RateLimitPlan): boolean {
  return plan.storage === RATE_LIMIT_STORAGE.database;
}

function recordedPlan(ctx: Ctx): RateLimitPlan {
  return resolveRateLimit(
    ctx.manifest.modules[RATE_LIMIT_MODULE_ID]?.answers ?? {},
  );
}

async function exportSchema(ctx: Ctx): Promise<void> {
  if (!(await ctx.exists(DB_SCHEMAS_BARREL))) return;
  const current = await ctx.read(DB_SCHEMAS_BARREL);
  if (current.includes(SCHEMA_EXPORT)) return;
  await ctx.write(
    DB_SCHEMAS_BARREL,
    withExtensionExport(current, RATE_LIMIT_SCHEMA_FILE),
    { overwrite: true },
  );
}

async function unexportSchema(ctx: Ctx): Promise<void> {
  if (!(await ctx.exists(DB_SCHEMAS_BARREL))) return;
  const current = await ctx.read(DB_SCHEMAS_BARREL);
  if (!current.includes(SCHEMA_EXPORT)) return;
  const kept = current.split("\n").filter((line) => line !== SCHEMA_EXPORT);
  await ctx.write(DB_SCHEMAS_BARREL, kept.join("\n"), { overwrite: true });
}

async function writeLib(ctx: Ctx, plan: RateLimitPlan): Promise<void> {
  const to = rateLimitLibFile(plan.storage, dbPackage(ctx.scope));
  if (!(await ctx.exists(RATE_LIMIT_LIB_PATH))) {
    await ctx.write(RATE_LIMIT_LIB_PATH, to);
    return;
  }
  await replaceGenerated(
    ctx,
    RATE_LIMIT_LIB_PATH,
    rateLimitLibFiles(dbPackage(ctx.scope)),
    to,
  );
}

async function addTable(ctx: Ctx, plan: RateLimitPlan): Promise<void> {
  await ctx.bunAdd(DB_DIR, [anbaseSpec(RATE_LIMIT_PACKAGE)]);
  if (!(await ctx.exists(RATE_LIMIT_SCHEMA_PATH))) {
    await ctx.write(RATE_LIMIT_SCHEMA_PATH, rateLimitSchemaFile(plan));
  }
  await exportSchema(ctx);
}

/** Back to memory: the schema file goes while unedited; the table stays until db:generate drops it. */
async function dropTable(ctx: Ctx, recorded: RateLimitPlan): Promise<void> {
  const deleted = await deleteGenerated(
    ctx,
    RATE_LIMIT_SCHEMA_PATH,
    rateLimitSchemaFile(recorded),
  );
  if (!deleted) {
    if (await ctx.exists(RATE_LIMIT_SCHEMA_PATH)) {
      warn(
        ctx,
        MODULE_WARNING_CODE.EDIT_KEPT,
        `rate-limit: ${RATE_LIMIT_SCHEMA_PATH} has local changes, so it stays; delete it and its line in ${DB_SCHEMAS_BARREL} once nothing uses the ${recorded.tableName} table.`,
      );
    }
    return;
  }
  await unexportSchema(ctx);
  await removeIfUnused(ctx, DB_DIR, RATE_LIMIT_PACKAGE);
  warnTableKept(ctx, recorded);
}

function warnTableKept(ctx: Ctx, plan: RateLimitPlan): void {
  warn(
    ctx,
    MODULE_WARNING_CODE.DATA_KEPT,
    `rate-limit: removed the ${plan.tableName} schema; the table stays in the database until the next bun run db:generate writes a DROP TABLE for it.`,
  );
}

function warnPerIsolate(ctx: Ctx, plan: RateLimitPlan): void {
  if (isDatabase(plan)) return;
  if (ctx.manifest.modules[BACKEND_WORKERS_MODULE_ID] === undefined) return;
  warn(
    ctx,
    MODULE_WARNING_CODE.RATE_LIMIT_PER_ISOLATE,
    "rate-limit: storage=memory counts per Workers isolate, so the backend Worker does not enforce its limits.",
  );
}

const rateLimitModule: BuiltInModule<RateLimitAnswers> = {
  id: RATE_LIMIT_MODULE_ID,
  name: "Rate limiting on @anbase/rate-limit",
  description:
    "apps/backend/src/lib/rate-limit.ts: a rateLimiter(options) factory and a rateLimitPlugin(options) that mounts @anbase/elysia's rateLimit route macro on it. storage=memory counts per process; storage=database adds a rate-limit table to packages/db from createRateLimitTable, its migration through the project's own db:generate, and a pruneRateLimits() for a scheduled job.",
  category: "backend",
  version: MODULE_VERSION,
  requires: ["base", "anbase", "shared", "db", "backend"],
  observes: [BACKEND_WORKERS_MODULE_ID],
  defaultEnabled: false,
  answerSpecs: rateLimitAnswerSpecs,

  async checkRender({ before, after, applying }: RenderCheck) {
    if (!applying) return;
    const answers = after.manifest.modules[RATE_LIMIT_MODULE_ID]?.answers;
    const plan = resolveRateLimit(answers ?? {});
    refuseAppendOnly(after, plan);
    const recorded = before.manifest.modules[RATE_LIMIT_MODULE_ID]?.answers;
    await refuseTableMove(after, plan, recorded);
  },

  async apply(ctx: Ctx, answers: RateLimitAnswers) {
    const plan = resolveRateLimit(answers);
    const recorded: Answers | undefined =
      ctx.manifest.modules[RATE_LIMIT_MODULE_ID]?.answers;
    refuseAppendOnly(ctx, plan);

    await ctx.bunAdd(BACKEND_DIR, [
      anbaseSpec(RATE_LIMIT_PACKAGE),
      anbaseSpec("@anbase/elysia"),
    ]);
    if (isDatabase(plan)) {
      await ctx.bunAdd(BACKEND_DIR, [
        workspaceSpec(dbPackage(ctx.scope)),
        anbaseSpec(ANBASE_DB_PACKAGE),
        ...(await externalSpecs(
          ctx,
          BACKEND_DIR,
          RATE_LIMIT_EXTERNAL_PACKAGES,
        )),
      ]);
      await addTable(ctx, plan);
    } else if (recorded !== undefined && isDatabase(recordedPlan(ctx))) {
      await dropTable(ctx, recordedPlan(ctx));
    }
    await writeLib(ctx, plan);
    await syncRateLimitMigration(ctx, plan, recorded);
    warnPerIsolate(ctx, plan);
  },

  async revert(ctx: Ctx, answers: RateLimitAnswers) {
    const plan = resolveRateLimit(answers);
    await ctx.deleteFile(RATE_LIMIT_LIB_PATH);
    await removeIfUnused(ctx, BACKEND_DIR, RATE_LIMIT_PACKAGE);
    if (!isDatabase(plan)) return;
    await ctx.deleteFile(RATE_LIMIT_SCHEMA_PATH);
    await unexportSchema(ctx);
    await removeIfUnused(ctx, DB_DIR, RATE_LIMIT_PACKAGE);
    warnTableKept(ctx, plan);
  },

  async onSiblingApplied(ctx: Ctx, sibling: SiblingEvent) {
    if (sibling.id === BACKEND_WORKERS_MODULE_ID)
      warnPerIsolate(ctx, recordedPlan(ctx));
  },

  upgrade: {
    plan: (project, answers) =>
      planRateLimitMigration(project, resolveRateLimit(answers)),
    // The manifest on disk already holds the new answers by now; the plan
    // refused a table move against the old ones before anything was written.
    apply: (ctx, answers) =>
      syncRateLimitMigration(ctx, resolveRateLimit(answers), undefined),
  },
};

export default rateLimitModule;
