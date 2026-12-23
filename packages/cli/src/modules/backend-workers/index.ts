import type { Ctx, SiblingEvent } from "@anbase/scaffold";
import type { BuiltInModule } from "../../module-ids";
import { anbaseSpec } from "../../versions";
import { checkEntryShareable } from "../backend";
import { externalSpecs } from "../external-packages";
import { syncGeneratedFiles } from "../generated";
import { BACKEND_DIR } from "../paths";
import { projectPorts } from "../ports";
import { removeIfUnused } from "../unused-package";
import {
  answeredEnvironments,
  appendOnce,
  type ObservabilityAnswers,
  recordedEnvironments,
  syncReleaseScripts,
  type WorkersAnswers,
  WRANGLER_EXTERNAL_PACKAGES,
  WRANGLER_GITIGNORE_BLOCK,
  WRANGLER_PACKAGE,
  warnKept,
} from "../workers";
import { CF_TYPEGEN_SCRIPT } from "../workers/scripts";
import { BACKEND_WORKERS_ANSWER_SPECS } from "./answer-specs";
import {
  type BuildOutput,
  isRootIgnored,
  resolveBuildOutput,
} from "./build-outdir";
import { installContainers, releaseContainers } from "./container-files";
import { CONTAINERS_PACKAGE, hasContainers } from "./container-kinds";
import {
  BACKEND_WORKER_CONTRIBUTORS,
  type BackendWorkerContributor,
} from "./contributions";
import { seedDurableObjects, warnPublicRoutes } from "./durable-object-files";
import { hasDurableObjects } from "./durable-objects";
import { WRANGLER_CONFIG } from "./files";
import {
  BINDINGS_PATH,
  generatedWorkerFiles,
  writeGenerated,
} from "./generate";
import {
  type BackendWorkerPlan,
  MODULE_ID,
  planFor,
  recordedAnswers,
  recordedPlan,
  type WorkerFilesPlan,
} from "./plan";
import {
  generatedRelease,
  localScripts,
  releaseScriptsFor,
} from "./release-scripts";
import { WORKER_ENTRY } from "./sources";
import { BACKEND_WORKERS_UPGRADE } from "./upgrade";
import {
  hasWorkflows,
  ignoreWorkerTypes,
  seedWorkflowJobs,
  syncTypegenScripts,
  syncWorkerEntry,
} from "./workflow-files";
import { DEFAULT_WORKER_TYPES_PATH, typegenScripts } from "./workflow-paths";
import { DURABLE_PACKAGE } from "./workflow-sources";

export {
  BACKEND_WORKER_CONTRIBUTIONS,
  BACKEND_WORKER_CONTRIBUTORS,
  type BackendWorkerContribution,
  type WorkerAroundLayer,
  type WorkerBindingTypes,
  type WorkerImport,
} from "./contributions";

const MODULE_VERSION = "0.6.2";

export interface BackendWorkersAnswers
  extends WorkersAnswers,
    ObservabilityAnswers {
  deployScripts?: boolean;
  buildOutdir?: string;
  buildOutdirPerEnvironment?: boolean;
  services?: string;
  workflows?: string;
  workflowSchedules?: string;
  durableWorkflow?: string;
  workflowJobsFile?: string;
  workerTypesPath?: string;
  durableObjects?: string;
  durableObjectStorage?: string;
  durableObjectRoutes?: string;
  durableObjectRouteAuth?: string;
  durableObjectHibernation?: string;
  durableObjectsDir?: string;
  durableObjectNameMaxLength?: number;
  durableObjectRouteScopes?: string;
  containers?: string;
  containerImages?: string;
  containerBuildContexts?: string;
  containerInstanceTypes?: string;
  containerMaxInstances?: string;
  containerSleepAfter?: string;
  containerInternet?: string;
  containerAllowedHosts?: string;
  containerReportHost?: string;
  containerDoneEvent?: string;
  containerEnvPrefix?: string;
  containersDir?: string;
}

const WORKER_ENTRY_PATH = `${BACKEND_DIR}/${WORKER_ENTRY}`;
const BACKEND_GITIGNORE = `${BACKEND_DIR}/.gitignore`;
const GITIGNORE_MARKER = ".wrangler";

/** A build directory the root .gitignore does not cover is ignored next to the backend. */
async function ignoreBuildOutdir(ctx: Ctx, output: BuildOutput) {
  if (isRootIgnored(output.outdir)) return;
  const entry = `/${output.outdir}/`;
  await appendOnce(ctx, BACKEND_GITIGNORE, `${entry}\n`, entry);
}

function isContributor(id: string): id is BackendWorkerContributor {
  return BACKEND_WORKER_CONTRIBUTORS.some((contributor) => contributor === id);
}

function recordedWorkflows(ctx: Ctx): boolean {
  const recorded = recordedPlan(ctx);
  return recorded !== undefined && hasWorkflows(recorded);
}

function entryExports(plan: WorkerFilesPlan | undefined) {
  return {
    workflows: plan !== undefined && hasWorkflows(plan),
    durableObjects: hasDurableObjects(plan?.durableObjects),
  };
}

/** Workflow and Durable Object classes are typed by wrangler's generated types. */
function needsWorkerTypes(plan: WorkerFilesPlan | undefined): boolean {
  const exports = entryExports(plan);
  return exports.workflows || exports.durableObjects;
}

async function writeEntrypoints(
  ctx: Ctx,
  plan: BackendWorkerPlan,
): Promise<void> {
  if (hasWorkflows(plan)) {
    await ctx.bunAdd(BACKEND_DIR, [anbaseSpec(DURABLE_PACKAGE)]);
  }
  const recorded = recordedPlan(ctx);
  await syncWorkerEntry(ctx, entryExports(plan), entryExports(recorded));
  await seedWorkflowJobs(ctx, plan);
  await installContainers(ctx, plan.containers);
  await seedDurableObjects(ctx, plan.durableObjects, plan.containers);
  warnPublicRoutes(ctx, plan.durableObjects);
  await ignoreWorkerTypes(ctx, plan, needsWorkerTypes(plan));
}

function dropsWorkflows(ctx: Ctx, plan: BackendWorkerPlan): boolean {
  return recordedWorkflows(ctx) && !hasWorkflows(plan);
}

function syncScripts(
  ctx: Ctx,
  plan: BackendWorkerPlan,
  scripts: Record<string, string>,
): void {
  for (const [name, command] of Object.entries(
    localScripts(projectPorts(ctx)),
  )) {
    scripts[name] ??= command;
  }
  const generated = generatedRelease(
    [recordedEnvironments(ctx, MODULE_ID), plan.settings.environments],
    [resolveBuildOutput(MODULE_ID, recordedAnswers(ctx)), plan.buildOutput],
  );
  syncReleaseScripts(
    scripts,
    releaseScriptsFor(plan),
    generated,
    (name, command) => warnKept(ctx, BACKEND_DIR, name, command),
  );
  const recordedTypes = recordedPlan(ctx)?.typesPath;
  syncTypegenScripts(scripts, needsWorkerTypes(plan), [
    plan.typesPath,
    recordedTypes ?? DEFAULT_WORKER_TYPES_PATH,
  ]);
}

const backendWorkersModule: BuiltInModule<BackendWorkersAnswers> = {
  id: MODULE_ID,
  name: "Elysia backend on Cloudflare Workers",
  description:
    "Deploys apps/backend to Cloudflare Workers: src/worker.ts over @anbase/elysia's cloudflare-worker runtime, sharing the plugin chain with the Bun entry through src/app.ts; a wrangler.jsonc generated from the answers (Worker name, environments, workers.dev and preview URLs, service bindings, plus bindings db/storage contribute); src/lib/bindings.ts with the binding types and the per-request `around` chain; dev:worker/cf-typegen plus deploy/upload (or build:worker, for IaC-owned Workers), each with wrangler's resource provisioning off, so a deploy never creates a bucket or database, and split into <script>:<env> scripts once there are environments (the bare one fails, or with topLevelRelease releases the top-level Worker; each environment's build gets its own directory); Workers Logs on or off with an optional sampling rate per environment; Cloudflare Workflows for @anbase/durable jobs (the binding, a Workflow class per entry, durable executors, and runInBindings giving each run and step the request's bindings); app Durable Objects (a binding in every Worker, an append-only migration per class, typed stub accessors, a class file seeded once, and an authenticated WebSocket route answered before Elysia); and Cloudflare Containers on those Durable Objects (a containers entry in every Worker, a class on @cloudflare/containers, a seeded Dockerfile, and a job helper that starts one container per job and waits in a Workflow step for its report). wrangler.jsonc is edited key by key, so the project's keys, comments and layout survive every rewrite. Creates no Cloudflare resource.",
  category: "devops",
  version: MODULE_VERSION,
  requires: ["backend"],
  observes: BACKEND_WORKER_CONTRIBUTORS,
  defaultEnabled: false,
  answerSpecs: BACKEND_WORKERS_ANSWER_SPECS,

  async apply(ctx: Ctx, answers: BackendWorkersAnswers) {
    const plan = planFor(ctx, answers);
    await checkEntryShareable(ctx);

    await ctx.bunAddDev(
      BACKEND_DIR,
      await externalSpecs(ctx, BACKEND_DIR, WRANGLER_EXTERNAL_PACKAGES),
    );
    const droppedWorkflows = dropsWorkflows(ctx, plan);
    const recordedContainers = recordedPlan(ctx)?.containers;
    await writeEntrypoints(ctx, plan);
    await writeGenerated(ctx, plan);
    await releaseContainers(ctx, recordedContainers, plan.containers);
    if (droppedWorkflows) {
      await removeIfUnused(ctx, BACKEND_DIR, DURABLE_PACKAGE);
    }
    await appendOnce(
      ctx,
      BACKEND_GITIGNORE,
      WRANGLER_GITIGNORE_BLOCK,
      GITIGNORE_MARKER,
    );
    if (!plan.deployScripts) await ignoreBuildOutdir(ctx, plan.buildOutput);

    await ctx.patchPkg(BACKEND_DIR, (pkg) => {
      pkg.scripts ??= {};
      syncScripts(ctx, plan, pkg.scripts);
    });
  },

  async onSiblingApplied(ctx: Ctx, sibling: SiblingEvent) {
    if (!isContributor(sibling.id)) return;
    await writeGenerated(ctx, planFor(ctx, recordedAnswers(ctx)));
  },

  async onSiblingReverted(ctx: Ctx, sibling: SiblingEvent) {
    if (!isContributor(sibling.id)) return;
    await writeGenerated(ctx, planFor(ctx, recordedAnswers(ctx)), sibling.id);
  },

  async revert(ctx: Ctx, answers: BackendWorkersAnswers) {
    await ctx.bunRemove(BACKEND_DIR, [WRANGLER_PACKAGE]);
    await ctx.deleteFile(WRANGLER_CONFIG);
    await ctx.deleteFile(WORKER_ENTRY_PATH);
    await ctx.deleteFile(BINDINGS_PATH);
    const plan = recordedPlan(ctx);
    await syncGeneratedFiles(ctx, new Map(), generatedWorkerFiles(ctx, plan));
    if (plan !== undefined && hasWorkflows(plan)) {
      await removeIfUnused(ctx, BACKEND_DIR, DURABLE_PACKAGE);
    }
    if (hasContainers(plan?.containers)) {
      await removeIfUnused(ctx, BACKEND_DIR, CONTAINERS_PACKAGE);
    }
    const local = localScripts(projectPorts(ctx));
    const typesPath = plan?.typesPath ?? DEFAULT_WORKER_TYPES_PATH;
    const typegen = typegenScripts(typesPath)[CF_TYPEGEN_SCRIPT]?.workflows;
    const isRelease = generatedRelease(
      [answeredEnvironments(answers)],
      [resolveBuildOutput(MODULE_ID, answers)],
    );
    await ctx.patchPkg(BACKEND_DIR, (pkg) => {
      if (!pkg.scripts) return;
      for (const [name, command] of Object.entries(pkg.scripts)) {
        const generated =
          command === local[name] ||
          command === typegen ||
          isRelease(name, command);
        if (generated) delete pkg.scripts[name];
      }
      syncTypegenScripts(pkg.scripts, false, [typesPath]);
    });
    // The .gitignore entries stay: harmless without wrangler.
  },

  upgrade: BACKEND_WORKERS_UPGRADE,
};

export default backendWorkersModule;
