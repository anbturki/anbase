import type {
  Ctx,
  DeepReadonly,
  Manifest,
  SiblingEvent,
} from "@anbase/scaffold";
import { readsAsGenerated } from "@anbase/scaffold";
import type { RenderCheck } from "../../answers";
import type { BuiltInModule } from "../../module-ids";
import { anbaseSpec } from "../../versions";
import { DB_MODULE_ID } from "../db/worker";
import { replaceGenerated } from "../generated";
import { ANBASE_DB_PACKAGE, BACKEND_DIR } from "../paths";
import { mountOnRoutesBarrel, unmountFromRoutesBarrel } from "../routes-barrel";
import { removeIfUnused } from "../unused-package";
import { MODULE_WARNING_CODE, warn } from "../warnings";
import {
  DEV_MCP_DEFAULTS,
  type DevMcpAnswers,
  type DevMcpPlan,
  devMcpAnswerSpecs,
  isDbApplied,
  recordedDevMcp,
  resolveDevMcp,
} from "./answers";
import { DEV_MCP_MODULE_ID } from "./module-id";
import { DEV_MCP_GATE, DEV_MCP_LIB_PATH } from "./paths";
import {
  DEV_MCP_MOUNT,
  DEV_MCP_PACKAGE,
  devMcpExtensionPath,
  devMcpExtensionSeed,
  devMcpLibSource,
} from "./sources";

const MODULE_VERSION = "0.1.0";

const LOGGER_PACKAGE = "@anbase/logger";

type RecordedAnswers = DeepReadonly<DevMcpAnswers>;

function recordedAnswers(
  manifest: DeepReadonly<Manifest>,
): RecordedAnswers | undefined {
  return manifest.modules[DEV_MCP_MODULE_ID]?.answers;
}

/** Every render anbase may have written for `answers`: with and without the db module, which may have come or gone since. */
function generatedRenders(ctx: Ctx, answers: RecordedAnswers): string[] {
  return [true, false].map((database) =>
    devMcpLibSource(resolveDevMcp(answers, database), ctx.scope, ctx.appName),
  );
}

async function writeLib(
  ctx: Ctx,
  plan: DevMcpPlan,
  previous: RecordedAnswers | undefined,
): Promise<void> {
  const to = devMcpLibSource(plan, ctx.scope, ctx.appName);
  if (!(await ctx.exists(DEV_MCP_LIB_PATH))) {
    await ctx.write(DEV_MCP_LIB_PATH, to);
    return;
  }
  const from = previous === undefined ? [] : generatedRenders(ctx, previous);
  await replaceGenerated(ctx, DEV_MCP_LIB_PATH, from, to);
}

/** The gate variable is in .env.example while the module is applied; a renamed one is taken out. */
async function syncEnableEnv(
  ctx: Ctx,
  plan: DevMcpPlan,
  previous: DevMcpPlan | undefined,
): Promise<void> {
  if (previous && previous.enableEnv !== plan.enableEnv) {
    await ctx.removeEnv([previous.enableEnv]);
  }
  await ctx.addEnv({
    [plan.enableEnv]: {
      description:
        "Serve the dev MCP endpoint (introspection tools for a coding agent): local runs only, never in a deploy",
      value: DEV_MCP_GATE.enabledValue,
    },
  });
}

async function seedExtension(
  ctx: Ctx,
  plan: DevMcpPlan,
  previous: DevMcpPlan | undefined,
): Promise<void> {
  if (plan.extension) {
    await ctx.seed(
      devMcpExtensionPath(plan.extension),
      devMcpExtensionSeed(plan.extension),
    );
  }
  const stale = previous?.extension;
  if (!stale || stale.file === plan.extension?.file) return;
  if (!(await ctx.exists(devMcpExtensionPath(stale)))) return;
  warn(
    ctx,
    MODULE_WARNING_CODE.REMOVED_FILE_KEPT,
    `${devMcpExtensionPath(stale)} is no longer read by ${DEV_MCP_LIB_PATH}; move its additions, then delete it.`,
  );
}

async function install(ctx: Ctx, plan: DevMcpPlan): Promise<void> {
  const specs = [anbaseSpec(DEV_MCP_PACKAGE), anbaseSpec(LOGGER_PACKAGE)];
  if (plan.database) specs.push(anbaseSpec(ANBASE_DB_PACKAGE));
  await ctx.bunAdd(BACKEND_DIR, specs);
}

/** With db come or gone, the database tools join or leave, while the file is as generated. */
async function rewriteForDb(ctx: Ctx, database: boolean): Promise<void> {
  const answers = recordedAnswers(ctx.manifest);
  if (answers === undefined || !(await ctx.exists(DEV_MCP_LIB_PATH))) return;
  const plan = resolveDevMcp(answers, database);
  if (database) await install(ctx, plan);
  const rewritten = await replaceGenerated(
    ctx,
    DEV_MCP_LIB_PATH,
    generatedRenders(ctx, answers),
    devMcpLibSource(plan, ctx.scope, ctx.appName),
  );
  if (!database && rewritten) {
    await removeIfUnused(ctx, BACKEND_DIR, ANBASE_DB_PACKAGE);
  }
}

const devMcpModule: BuiltInModule<DevMcpAnswers> = {
  id: DEV_MCP_MODULE_ID,
  name: "Dev-only MCP endpoint for coding agents",
  description: `A dev-only MCP endpoint on the backend at <path> (default ${DEV_MCP_DEFAULTS.path}) for the agent working on the project: recent_errors, recent_logs, recent_traces, list_routes, db_schema, query_db (read only, enforced by Postgres) and typecheck, from @anbase/mcp/dev. Mounted only where ${DEV_MCP_DEFAULTS.enableEnv}=${DEV_MCP_GATE.enabledValue}, which .env.example sets for local runs, and answering only clients on this machine by default. ${DEV_MCP_LIB_PATH} holds it; the project-owned ${DEV_MCP_DEFAULTS.extensionFile}.ts adds sources, options and tools.`,
  category: "backend",
  version: MODULE_VERSION,
  requires: ["base", "shared", "backend"],
  observes: [DB_MODULE_ID],
  defaultEnabled: false,
  answerSpecs: devMcpAnswerSpecs,

  checkRender({ after }: RenderCheck) {
    const answers = recordedAnswers(after.manifest);
    if (answers !== undefined)
      resolveDevMcp(answers, isDbApplied(after.manifest));
  },

  async apply(ctx: Ctx, answers: DevMcpAnswers) {
    const plan = resolveDevMcp(answers, isDbApplied(ctx.manifest));
    const previous = recordedDevMcp(ctx.manifest);
    await install(ctx, plan);
    await seedExtension(ctx, plan, previous);
    await writeLib(ctx, plan, recordedAnswers(ctx.manifest));
    await syncEnableEnv(ctx, plan, previous);
    await mountOnRoutesBarrel(ctx, DEV_MCP_MOUNT);
  },

  async revert(ctx: Ctx, answers: DevMcpAnswers) {
    const plan = resolveDevMcp(answers, false);
    await ctx.removeEnv([plan.enableEnv]);
    const present = await ctx.exists(DEV_MCP_LIB_PATH);
    const generated =
      present &&
      readsAsGenerated(
        ctx,
        DEV_MCP_LIB_PATH,
        await ctx.read(DEV_MCP_LIB_PATH),
        generatedRenders(ctx, answers),
      );
    if (generated) await ctx.deleteFile(DEV_MCP_LIB_PATH);
    if (present && !generated) {
      warn(
        ctx,
        MODULE_WARNING_CODE.MANUAL_STEP,
        `${DEV_MCP_LIB_PATH} has local changes, so it stays; delete it (and its mount in the routes barrel) once nothing uses it.`,
      );
      return;
    }
    await unmountFromRoutesBarrel(ctx, DEV_MCP_MOUNT);
    await removeIfUnused(ctx, BACKEND_DIR, DEV_MCP_PACKAGE);
    await removeIfUnused(ctx, BACKEND_DIR, ANBASE_DB_PACKAGE);
  },

  async onSiblingApplied(ctx: Ctx, sibling: SiblingEvent) {
    if (sibling.id === DB_MODULE_ID) await rewriteForDb(ctx, true);
  },

  async onSiblingReverted(ctx: Ctx, sibling: SiblingEvent) {
    if (sibling.id === DB_MODULE_ID) await rewriteForDb(ctx, false);
  },
};

export default devMcpModule;
