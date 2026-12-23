import type { Ctx } from "@anbase/scaffold";
import { BACKEND_DIR } from "../paths";
import { removeIfUnused } from "../unused-package";
import { MODULE_WARNING_CODE, warn } from "../warnings";
import { CONTAINERS_FIELD, type ContainerEntry } from "../workers";
import { ENV_FIELD } from "../workers/bindings";
import {
  CONTAINERS_PACKAGE,
  type ContainerPlan,
  type ContainerSpec,
  containersSpec,
  hasContainers,
} from "./container-kinds";
import {
  CONTAINER_JOBS_MODULE,
  DOCKERFILE,
  imageDir,
  JOB_SCRIPT,
} from "./container-names";
import {
  containerClassSeed,
  dockerfileSeed,
  jobScriptSeed,
} from "./container-seeds";
import { containerEntry, containerJobsSource } from "./container-sources";

/** The generated job helpers, by path; none without containers. */
export function containerFiles(
  plan: ContainerPlan | undefined,
): ReadonlyMap<string, string> {
  if (plan === undefined || !hasContainers(plan)) return new Map();
  return new Map([
    [`${BACKEND_DIR}/${CONTAINER_JOBS_MODULE}`, containerJobsSource(plan)],
  ]);
}

/** wrangler's `containers` list, the same in every Worker; undefined without containers. */
export function containerEntries(
  plan: ContainerPlan,
): readonly ContainerEntry[] | undefined {
  if (!hasContainers(plan)) return undefined;
  return plan.containers.map(containerEntry);
}

export function containerFor(
  plan: ContainerPlan,
  binding: string,
): ContainerSpec | undefined {
  return plan.containers.find((spec) => spec.binding === binding);
}

const BUILD_CONTEXT_FIELD = "image_build_context";

type Fields = Record<string, unknown>;

function isFields(value: unknown): value is Fields {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function stripBuildContext(list: unknown, classes: readonly string[]): unknown {
  if (!Array.isArray(list)) return list;
  return list.map((entry) => {
    const owned = isFields(entry) && classes.includes(String(entry.class_name));
    if (!owned) return entry;
    const { [BUILD_CONTEXT_FIELD]: _released, ...rest } = entry;
    return rest;
  });
}

function stripBlock(block: Fields, classes: readonly string[]): Fields {
  if (block[CONTAINERS_FIELD] === undefined) return block;
  return {
    ...block,
    [CONTAINERS_FIELD]: stripBuildContext(block[CONTAINERS_FIELD], classes),
  };
}

/**
 * `config` without the image_build_context anbase wrote for `classes`, whose
 * answer no longer sets one, at the top level and in the `env` blocks anbase
 * writes. Field-by-field merging would otherwise keep it.
 */
export function withoutBuildContexts(
  config: Fields,
  classes: readonly string[],
  environments: readonly string[],
): Fields {
  if (!classes.length) return config;
  const top = stripBlock(config, classes);
  const env = config[ENV_FIELD];
  if (!isFields(env)) return top;
  const blocks = Object.entries(env).map(([name, block]) => {
    const managed = isFields(block) && environments.includes(name);
    return [name, managed ? stripBlock(block, classes) : block];
  });
  return { ...top, [ENV_FIELD]: Object.fromEntries(blocks) };
}

/** The default image's Dockerfile and job script, written once; a custom image gets neither. */
export async function seedContainerImages(
  ctx: Ctx,
  plan: ContainerPlan,
): Promise<void> {
  for (const spec of plan.containers) {
    if (!spec.seeded) continue;
    const dir = `${BACKEND_DIR}/${imageDir(plan.dir, spec.className)}`;
    await ctx.seed(`${dir}/${DOCKERFILE}`, dockerfileSeed());
    await ctx.seed(`${dir}/${JOB_SCRIPT}`, jobScriptSeed(plan));
  }
}

/** The class file a container's Durable Object binding seeds in place of a plain class. */
export function containerSeedFor(
  plan: ContainerPlan,
  binding: string,
  durableObjectsDir: string,
): string | undefined {
  const spec = containerFor(plan, binding);
  if (spec === undefined) return undefined;
  return containerClassSeed(spec, durableObjectsDir);
}

/**
 * A class the answers stop running as a container keeps its project-owned
 * file, which still extends Container and imports the deleted job helpers:
 * said on the apply that drops it. The package goes once nothing names it.
 */
export async function releaseContainers(
  ctx: Ctx,
  recorded: ContainerPlan | undefined,
  plan: ContainerPlan | undefined,
): Promise<void> {
  const kept = plan?.containers.map(({ binding }) => binding) ?? [];
  const dropped = (recorded?.containers ?? []).filter(
    ({ binding }) => !kept.includes(binding),
  );
  for (const { className } of dropped) {
    warn(
      ctx,
      MODULE_WARNING_CODE.MANUAL_STEP,
      `backend-workers: ${className} is no longer a container; its class file still extends Container and imports ${CONTAINER_JOBS_MODULE}, which is gone: make it extend DurableObject from cloudflare:workers, or remove the class.`,
    );
  }
  if (hasContainers(recorded) && !hasContainers(plan)) {
    await removeIfUnused(ctx, BACKEND_DIR, CONTAINERS_PACKAGE);
  }
}

/** `@cloudflare/containers`, pinned, in the backend the classes extend it from. */
export async function installContainers(
  ctx: Ctx,
  plan: ContainerPlan,
): Promise<void> {
  if (!hasContainers(plan)) return;
  await ctx.bunAdd(BACKEND_DIR, [containersSpec()]);
}
