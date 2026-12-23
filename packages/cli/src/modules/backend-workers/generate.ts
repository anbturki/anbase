import type { Ctx } from "@anbase/scaffold";
import { syncGeneratedFiles } from "../generated";
import { BACKEND_DIR } from "../paths";
import {
  compatibilityFlags,
  environmentBlocks,
  installedCompatibilityDate,
  MANAGED_BINDING_FIELDS,
  type ManagedKeys,
  mergeBindings,
  NODEJS_COMPAT_FLAGS,
  OBSERVABILITY_FIELD,
  servicesIn,
  subdomainFields,
  type WorkerBindings,
  type WranglerFields,
  withoutNamedEntries,
  wranglerSchemaPath,
  writeManagedConfig,
} from "../workers";
import {
  containerEntries,
  containerFiles,
  withoutBuildContexts,
} from "./container-files";
import {
  type BackendWorkerContributor,
  type Contributor,
  presentContributors,
  type WorkerAroundLayer,
  type WorkerBindingTypes,
} from "./contributions";
import {
  durableObjectFiles,
  durableObjectRouteLayer,
  durableObjectTypes,
} from "./durable-object-files";
import { MIGRATIONS_FIELD, migrationsFor } from "./durable-object-migrations";
import { WRANGLER_CONFIG } from "./files";
import {
  type BackendWorkerPlan,
  MODULE_ID,
  recordedPlan,
  type WorkerFilesPlan,
} from "./plan";
import { BINDINGS_MODULE, bindingsSource, WORKER_ENTRY } from "./sources";
import { workflowEntries } from "./workflow-entries";
import {
  hasWorkflows,
  workflowBindingTypes,
  workflowFiles,
} from "./workflow-files";

export const BINDINGS_PATH = `${BACKEND_DIR}/${BINDINGS_MODULE}`;

// Every key a generated wrangler.jsonc has, in the order a fresh one lists
// them; any other key is the project's, kept where the project put it.
const MANAGED_KEYS: ManagedKeys = {
  leading: ["$schema"],
  trailing: [
    "name",
    "main",
    "compatibility_date",
    "compatibility_flags",
    "workers_dev",
    "preview_urls",
    OBSERVABILITY_FIELD,
    ...MANAGED_BINDING_FIELDS,
    MIGRATIONS_FIELD,
    "env",
  ],
};

function bindingsFor(
  plan: BackendWorkerPlan,
  contributors: readonly Contributor[],
  environment: string | undefined,
): WorkerBindings {
  const contributed = contributors.map(
    ({ contribution, answers }) =>
      contribution.bindings?.(answers, environment) ?? {},
  );
  const services =
    environment === undefined
      ? plan.services.topLevel
      : servicesIn(plan.services, environment);
  const workflows = workflowEntries(plan.workflows, environment);
  const bindings = mergeBindings([
    ...contributed,
    { services, workflows, durable_objects: durableObjectsField(plan) },
  ]);
  return { ...bindings, containers: containerEntries(plan.containers) };
}

// An environment's Worker runs the same classes, so its bindings name them
// as the top level does; each Worker keeps its own objects.
function durableObjectsField(plan: BackendWorkerPlan) {
  const { objects } = plan.durableObjects;
  if (!objects.length) return undefined;
  const bindings = objects.map(({ binding, className }) => ({
    name: binding,
    class_name: className,
  }));
  return { bindings };
}

interface GeneratedConfig {
  readonly schema: string;
  readonly compatibilityDate: string;
}

// compatibility_flags is shared: anbase adds or drops only the flags it
// manages, and keeps the project's own.
function flagsFor(
  date: string,
  current: unknown,
): readonly string[] | undefined {
  const entries: readonly unknown[] = Array.isArray(current) ? current : [];
  const own = entries.filter(
    (flag): flag is string =>
      typeof flag === "string" && !NODEJS_COMPAT_FLAGS.includes(flag),
  );
  const flags = [...compatibilityFlags(date), ...own];
  return flags.length ? flags : undefined;
}

function wranglerConfig(
  plan: BackendWorkerPlan,
  contributors: readonly Contributor[],
  generated: GeneratedConfig,
  current: WranglerFields,
): WranglerFields {
  return {
    $schema: generated.schema,
    name: plan.settings.name,
    main: WORKER_ENTRY,
    compatibility_date: generated.compatibilityDate,
    compatibility_flags: flagsFor(
      generated.compatibilityDate,
      current.compatibility_flags,
    ),
    ...subdomainFields(plan.settings),
    [OBSERVABILITY_FIELD]: plan.observability.topLevel,
    ...bindingsFor(plan, contributors, undefined),
    [MIGRATIONS_FIELD]: migrationsFor(
      plan.durableObjects.objects,
      current[MIGRATIONS_FIELD],
    ),
    env: environmentBlocks(plan.settings.environments, (environment) => ({
      [OBSERVABILITY_FIELD]: plan.observability.environments.get(environment),
      ...bindingsFor(plan, contributors, environment),
    })),
  };
}

async function writeWranglerConfig(
  ctx: Ctx,
  plan: BackendWorkerPlan,
  contributors: readonly Contributor[],
): Promise<void> {
  const generated = {
    schema: await wranglerSchemaPath(ctx, BACKEND_DIR),
    compatibilityDate:
      plan.settings.compatibilityDate ??
      (await installedCompatibilityDate(ctx, BACKEND_DIR)),
  };
  await writeManagedConfig(
    ctx,
    WRANGLER_CONFIG,
    MODULE_ID,
    MANAGED_KEYS,
    (current) => wranglerConfig(plan, contributors, generated, current),
    (current) =>
      withoutBuildContexts(
        withoutNamedEntries(current, plan.released, plan.managedEnvironments),
        plan.releasedBuildContexts,
        plan.managedEnvironments,
      ),
  );
}

function bindingsModule(
  ctx: Ctx,
  plan: BackendWorkerPlan,
  contributors: readonly Contributor[],
): string {
  const types: WorkerBindingTypes[] = [];
  const layers: WorkerAroundLayer[] = [];
  for (const { contribution, answers } of contributors) {
    const typed = contribution.bindingTypes?.(answers);
    if (typed) types.push(typed);
    const layer = contribution.around?.(answers, ctx.scope);
    if (layer) layers.push(layer);
  }
  return bindingsSource(
    [
      ...types,
      plan.serviceTypes,
      workflowBindingTypes(plan),
      durableObjectTypes(plan.durableObjects),
    ],
    layers,
    hasWorkflows(plan),
    durableObjectRouteLayer(plan.durableObjects),
  );
}

/** Every file the Workflow and Durable Object answers generate, by path. */
export function generatedWorkerFiles(
  ctx: Ctx,
  plan: WorkerFilesPlan | undefined,
): ReadonlyMap<string, string> {
  const files = new Map(workflowFiles(plan));
  if (plan === undefined) return files;
  const objects = durableObjectFiles(
    plan.durableObjects,
    plan.typesPath,
    ctx.scope,
    plan.containers,
  );
  for (const [path, content] of objects) files.set(path, content);
  for (const [path, content] of containerFiles(plan.containers)) {
    files.set(path, content);
  }
  return files;
}

/**
 * Every file the manifest drives: the bindings module is rewritten whole,
 * wrangler.jsonc key by key, and the Workflow files while unedited.
 * `excluding` is a contributor being removed.
 */
export async function writeGenerated(
  ctx: Ctx,
  plan: BackendWorkerPlan,
  excluding?: BackendWorkerContributor,
): Promise<void> {
  const contributors = presentContributors(ctx, excluding);
  const bindings = bindingsModule(ctx, plan, contributors);
  await writeWranglerConfig(ctx, plan, contributors);
  await ctx.write(BINDINGS_PATH, bindings, { overwrite: true });
  await syncGeneratedFiles(
    ctx,
    generatedWorkerFiles(ctx, plan),
    generatedWorkerFiles(ctx, recordedPlan(ctx)),
  );
}
