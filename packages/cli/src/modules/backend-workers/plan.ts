import type { Ctx } from "@anbase/scaffold";
import {
  BACKEND_WORKERS_MODULE_ID,
  CONTAINERS_FIELD,
  DURABLE_OBJECTS_FIELD,
  type ObservabilitySettings,
  optionalBoolean,
  type ParsedServices,
  parseServices,
  recordedEnvironments,
  releasedBindings,
  resolveObservability,
  resolveWorkerSettings,
  SERVICES_FIELD,
  WORKFLOWS_FIELD,
  type WorkerSettings,
} from "../workers";
import { DEFAULT_DEPLOY_SCRIPTS } from "../workers/scripts";
import { BACKEND_WORKERS_TARGET } from "../workers/targets";
import { type BuildOutput, resolveBuildOutput } from "./build-outdir";
import type { ContainerPlan } from "./container-kinds";
import { parseContainers } from "./containers";
import type { WorkerBindingTypes } from "./contributions";
import { checkRecordedClassesKept } from "./durable-object-changes";
import { type DurableObjectPlan, parseDurableObjects } from "./durable-objects";
import { serviceBindingTypes } from "./sources";
import type { WorkflowPlan } from "./workflow-files";
import { workerTypesPath, workflowJobsFile } from "./workflow-paths";
import { parseWorkflows } from "./workflows";

export const MODULE_ID = BACKEND_WORKERS_MODULE_ID;

export const TARGET = BACKEND_WORKERS_TARGET;

export type Answers = Readonly<Record<string, unknown>>;

/** What the files a Worker's answers generate depend on, read from either the new or the recorded answers. */
export interface WorkerFilesPlan extends WorkflowPlan {
  readonly durableObjects: DurableObjectPlan;
  readonly containers: ContainerPlan;
}

export interface BackendWorkerPlan extends WorkerFilesPlan {
  readonly settings: WorkerSettings;
  readonly deployScripts: boolean;
  readonly buildOutput: BuildOutput;
  readonly observability: ObservabilitySettings;
  readonly services: ParsedServices;
  /** Service and Workflow bindings the recorded answers wrote and these no longer do. */
  readonly released: ReadonlyMap<string, readonly string[]>;
  /** Container classes whose image_build_context the recorded answers wrote and these no longer do. */
  readonly releasedBuildContexts: readonly string[];
  /** The `env` blocks anbase writes: the recorded environments and these. */
  readonly managedEnvironments: readonly string[];
  readonly serviceTypes: WorkerBindingTypes;
}

export function recordedAnswers(ctx: Ctx): Answers {
  return ctx.manifest.modules[MODULE_ID]?.answers ?? {};
}

function label(key: string): string {
  return `${MODULE_ID}: ${key}`;
}

function filesPlan(
  ctx: Ctx,
  answers: Answers,
  environments: readonly string[],
  strict: boolean,
): WorkerFilesPlan {
  const workflows = parseWorkflows(MODULE_ID, answers, environments);
  const durableObjects = parseDurableObjects(MODULE_ID, answers, {
    manifest: ctx.manifest,
    strict,
  });
  return {
    workflows,
    jobsFile: workflowJobsFile(MODULE_ID, answers.workflowJobsFile),
    typesPath: workerTypesPath(MODULE_ID, answers.workerTypesPath),
    durableObjects,
    containers: parseContainers(MODULE_ID, answers, durableObjects, workflows),
  };
}

function bindingNames(list: readonly { binding: string }[]): string[] {
  return list.map(({ binding }) => binding);
}

/** Every answer checked before anything is written. */
export function planFor(ctx: Ctx, answers: Answers): BackendWorkerPlan {
  const settings = resolveWorkerSettings(TARGET, ctx.appName, answers);
  const { environments } = settings;
  const services = parseServices(
    label("services"),
    answers.services,
    environments,
  );
  const files = filesPlan(ctx, answers, environments, true);
  checkWorkflowClasses(files);
  const recorded = recordedAnswers(ctx);
  checkRecordedClassesKept(MODULE_ID, recordedPlan(ctx), files.durableObjects);
  const recordedEnvs = recordedEnvironments(ctx, MODULE_ID);
  const serviceNames = bindingNames(services.topLevel);
  const workflowNames = bindingNames(files.workflows.topLevel);
  const objectNames = bindingNames(files.durableObjects.objects);
  const containerClasses = files.containers.containers.map(
    ({ className }) => className,
  );
  return {
    ...files,
    settings,
    deployScripts:
      optionalBoolean(label("deployScripts"), answers.deployScripts) ??
      DEFAULT_DEPLOY_SCRIPTS,
    buildOutput: resolveBuildOutput(MODULE_ID, answers),
    observability: resolveObservability(MODULE_ID, answers, environments),
    services,
    released: new Map([
      [SERVICES_FIELD, releasedBindings(recorded.services, serviceNames)],
      [WORKFLOWS_FIELD, releasedBindings(recorded.workflows, workflowNames)],
      [
        DURABLE_OBJECTS_FIELD,
        releasedBindings(recorded.durableObjects, objectNames),
      ],
      [CONTAINERS_FIELD, releasedContainers(ctx, containerClasses)],
    ]),
    releasedBuildContexts: releasedBuildContexts(ctx, files.containers),
    managedEnvironments: [...new Set([...recordedEnvs, ...environments])],
    serviceTypes: serviceBindingTypes(serviceNames),
  };
}

// The classes the recorded answers ran as containers and these no longer do.
function releasedContainers(ctx: Ctx, kept: readonly string[]): string[] {
  const recorded = recordedPlan(ctx)?.containers.containers ?? [];
  return recorded
    .map(({ className }) => className)
    .filter((className) => !kept.includes(className));
}

function releasedBuildContexts(ctx: Ctx, next: ContainerPlan): string[] {
  const recorded = recordedPlan(ctx)?.containers.containers ?? [];
  const kept = next.containers.filter(
    (spec) => spec.buildContext !== undefined,
  );
  return recorded
    .filter((spec) => spec.buildContext !== undefined)
    .map(({ className }) => className)
    .filter((className) => !kept.some((spec) => spec.className === className));
}

// A Workflow class and a Durable Object class are both exported from the
// Worker's main module, so they cannot share a name.
function checkWorkflowClasses(files: WorkerFilesPlan): void {
  const workflowClasses = files.workflows.topLevel.map(
    ({ className }) => className,
  );
  for (const { className } of files.durableObjects.objects) {
    if (workflowClasses.includes(className)) {
      throw new Error(
        `${MODULE_ID}: ${className} is both a Workflow class and a Durable Object class; give each its own name.`,
      );
    }
  }
}

// Lenient: a hand-edited recorded answer must not block the rewrite.
export function recordedPlan(ctx: Ctx): WorkerFilesPlan | undefined {
  const answers = recordedAnswers(ctx);
  try {
    const settings = resolveWorkerSettings(TARGET, ctx.appName, answers);
    return filesPlan(ctx, answers, settings.environments, false);
  } catch {
    return undefined;
  }
}
