import type {
  Answers,
  Ctx,
  DeepReadonly,
  Manifest,
  SiblingEvent,
} from "@anbase/scaffold";
import type { RenderCheck } from "../../answers";
import type { BuiltInModule } from "../../module-ids";
import { anbaseSpec } from "../../versions";
import { AUTH_MODULE_ID } from "../auth/files";
import { externalSpecs, modulePackages } from "../external-packages";
import { deleteGenerated, replaceGenerated } from "../generated";
import { BACKEND_DIR, BACKEND_ROUTES_BARREL } from "../paths";
import { mountOnRoutesBarrel, unmountFromRoutesBarrel } from "../routes-barrel";
import { removeIfUnused } from "../unused-package";
import { MODULE_WARNING_CODE, warn } from "../warnings";
import {
  MCP_AUTH_MODE,
  type McpAnswers,
  type McpPlan,
  mcpAnswerSpecs,
  resolveMcp,
} from "./answers";
import { MCP_MODULE_ID } from "./module-id";
import {
  MCP_LIB_PATH,
  MCP_PACKAGE,
  MCP_ROUTE_FILE,
  MCP_ROUTE_PATH,
  MCP_SEEDS,
  mcpAuthenticateSeed,
  mcpLibSource,
  mcpRouteSource,
  mcpToolsSeed,
  mountedPath,
  seedPath,
} from "./sources";

const MODULE_VERSION = "0.1.0";

// The seeded tools file builds its input schemas with zod.
export const MCP_EXTERNAL_PACKAGES = modulePackages(["zod"]);

function planOf(ctx: Ctx, answers: Answers): McpPlan {
  return resolveMcp(answers, ctx.manifest);
}

function recordedAnswers(
  manifest: DeepReadonly<Manifest>,
): DeepReadonly<Answers> | undefined {
  return manifest.modules[MCP_MODULE_ID]?.answers;
}

/** Writes the endpoint file, rewriting it only while it still reads as the previous render. */
async function writeLib(
  ctx: Ctx,
  plan: McpPlan,
  previous: McpPlan | undefined,
): Promise<void> {
  const to = mcpLibSource(plan, ctx.scope);
  if (!(await ctx.exists(MCP_LIB_PATH))) {
    await ctx.write(MCP_LIB_PATH, to);
    return;
  }
  const from =
    previous === undefined ? [] : [mcpLibSource(previous, ctx.scope)];
  await replaceGenerated(ctx, MCP_LIB_PATH, from, to);
}

/**
 * Writes the routes file. Its path can follow auth.mcpResourcePath, which
 * may have changed before this module hears of it, so the render it is
 * compared with is the one for the path the file names.
 */
async function writeRoutes(ctx: Ctx, plan: McpPlan): Promise<void> {
  const to = mcpRouteSource(plan);
  if (!(await ctx.exists(MCP_ROUTE_PATH))) {
    await ctx.write(MCP_ROUTE_PATH, to);
    return;
  }
  const path = mountedPath(await ctx.read(MCP_ROUTE_PATH));
  const from = path === undefined ? [] : [mcpRouteSource({ ...plan, path })];
  await replaceGenerated(ctx, MCP_ROUTE_PATH, from, to);
}

async function seed(ctx: Ctx, plan: McpPlan): Promise<void> {
  await ctx.seed(
    seedPath(plan.dir, MCP_SEEDS.tools.file),
    mcpToolsSeed(ctx.appName),
  );
  if (plan.auth !== MCP_AUTH_MODE.custom) return;
  await ctx.seed(
    seedPath(plan.dir, MCP_SEEDS.authenticate.file),
    mcpAuthenticateSeed(),
  );
}

/** The plan for these answers, or undefined when they no longer resolve (auth already gone). */
function planOrUndefined(ctx: Ctx, answers: Answers): McpPlan | undefined {
  try {
    return planOf(ctx, answers);
  } catch {
    return undefined;
  }
}

/** The routes render for the path the file on disk names, as `writeRoutes` compares it. */
async function routesRender(
  ctx: Ctx,
  plan: McpPlan,
): Promise<string | undefined> {
  if (!(await ctx.exists(MCP_ROUTE_PATH))) return undefined;
  const path = mountedPath(await ctx.read(MCP_ROUTE_PATH));
  return path === undefined ? undefined : mcpRouteSource({ ...plan, path });
}

/** Deletes a generated file while it is as generated; keeps an edited one and says so. True when it is gone. */
async function deleteRendered(
  ctx: Ctx,
  path: string,
  render: string | undefined,
): Promise<boolean> {
  if (!(await ctx.exists(path))) return true;
  if (render !== undefined && (await deleteGenerated(ctx, path, render))) {
    return true;
  }
  warn(
    ctx,
    MODULE_WARNING_CODE.MANUAL_STEP,
    `${path} has local changes, so it stays; delete it (and its mount in ${BACKEND_ROUTES_BARREL}) once nothing uses it.`,
  );
  return false;
}

/** The recorded plan, or undefined when the recorded answers no longer resolve. */
function recordedPlan(ctx: Ctx): McpPlan | undefined {
  const answers = recordedAnswers(ctx.manifest);
  if (answers === undefined) return undefined;
  return planOrUndefined(ctx, answers);
}

const mcpModule: BuiltInModule<McpAnswers> = {
  id: MCP_MODULE_ID,
  name: "MCP endpoint on @anbase/mcp",
  description:
    "An MCP Streamable HTTP endpoint on the backend at the path answer (default /mcp, or auth.mcpResourcePath with token auth): apps/backend/src/lib/mcp.ts builds it with @anbase/mcp/http's createMcpEndpoint, apps/backend/src/routes/mcp.ts mounts it with mcpElysiaPlugin, and the project-owned src/<dir>/tools.ts names the server and the tools each caller may use. Every request is authenticated first (auth: custom, session, mcp-token or mcp-auth); tool errors reach the caller only as client-safe codes, and results over maxResultBytes are refused.",
  category: "backend",
  version: MODULE_VERSION,
  requires: ["base", "anbase", "shared", "backend"],
  observes: [AUTH_MODULE_ID],
  defaultEnabled: false,
  answerSpecs: mcpAnswerSpecs,

  checkRender({ after }: RenderCheck) {
    const answers = recordedAnswers(after.manifest);
    if (answers !== undefined) resolveMcp(answers, after.manifest);
  },

  async apply(ctx: Ctx, answers: McpAnswers) {
    const plan = planOf(ctx, answers);
    await ctx.bunAdd(BACKEND_DIR, [
      anbaseSpec(MCP_PACKAGE),
      anbaseSpec("@anbase/logger"),
      ...(await externalSpecs(ctx, BACKEND_DIR, MCP_EXTERNAL_PACKAGES)),
    ]);
    await seed(ctx, plan);
    await writeLib(ctx, plan, recordedPlan(ctx));
    await writeRoutes(ctx, plan);
    await mountOnRoutesBarrel(ctx, MCP_ROUTE_FILE);
  },

  async revert(ctx: Ctx, answers: McpAnswers) {
    const plan = planOrUndefined(ctx, answers);
    await deleteRendered(
      ctx,
      MCP_LIB_PATH,
      plan && mcpLibSource(plan, ctx.scope),
    );
    const routes = plan && (await routesRender(ctx, plan));
    if (await deleteRendered(ctx, MCP_ROUTE_PATH, routes)) {
      await unmountFromRoutesBarrel(ctx, MCP_ROUTE_FILE);
    }
    await removeIfUnused(ctx, BACKEND_DIR, MCP_PACKAGE);
  },

  // With token auth the path is auth.mcpResourcePath, so a re-applied auth
  // moves the route while the routes file is as generated.
  async onSiblingApplied(ctx: Ctx, sibling: SiblingEvent) {
    if (sibling.id !== AUTH_MODULE_ID) return;
    const answers = recordedAnswers(ctx.manifest);
    if (answers === undefined) return;
    await writeRoutes(ctx, planOf(ctx, answers));
  },
};

export default mcpModule;
