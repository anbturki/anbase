import type { Ctx } from "@anbase/scaffold";
import { replaceGenerated } from "../generated";
import { BACKEND_DIR } from "../paths";
import { MODULE_WARNING_CODE, warn } from "../warnings";
import { appendOnce } from "../workers";
import type { WorkerBindingTypes } from "./contributions";
import { DURABLE_OBJECTS_EXPORT_LINE } from "./durable-object-sources";
import { WORKER_ENTRY, WORKER_SOURCE } from "./sources";
import { jobsFilePath, needsOwnIgnore, typegenScripts } from "./workflow-paths";
import {
  DURABLE_MODULE,
  DURABLE_PACKAGE,
  durableSource,
  WORKFLOWS_EXPORT_LINE,
  WORKFLOWS_MODULE,
  workflowJobsSeed,
  workflowsSource,
} from "./workflow-sources";
import type { ParsedWorkflows } from "./workflows";

const WORKER_ENTRY_PATH = `${BACKEND_DIR}/${WORKER_ENTRY}`;
const BACKEND_GITIGNORE = `${BACKEND_DIR}/.gitignore`;

export interface WorkflowPlan {
  readonly workflows: ParsedWorkflows;
  readonly jobsFile: string;
  /** Where cf-typegen writes wrangler's types, relative to the backend. */
  readonly typesPath: string;
}

export function hasWorkflows(plan: WorkflowPlan): boolean {
  return plan.workflows.topLevel.length > 0;
}

/** The generated files, by path; none without Workflows. */
export function workflowFiles(
  plan: WorkflowPlan | undefined,
): ReadonlyMap<string, string> {
  const target = plan?.workflows.target;
  if (plan === undefined || target === undefined) return new Map();
  const { topLevel } = plan.workflows;
  return new Map([
    [
      `${BACKEND_DIR}/${WORKFLOWS_MODULE}`,
      workflowsSource(topLevel, plan.jobsFile, plan.typesPath),
    ],
    [`${BACKEND_DIR}/${DURABLE_MODULE}`, durableSource(topLevel, target)],
  ]);
}

/** Each Workflow binding on `WorkerBindings`, typed by the structural slice `@anbase/durable` dispatches through. */
export function workflowBindingTypes(plan: WorkflowPlan): WorkerBindingTypes {
  const type = "WorkflowBindingLike";
  const fields = plan.workflows.topLevel.map(({ binding }) => [binding, type]);
  if (!fields.length) return { fields: {} };
  return {
    imports: [{ from: DURABLE_PACKAGE, types: [type] }],
    fields: Object.fromEntries(fields),
  };
}

export async function seedWorkflowJobs(
  ctx: Ctx,
  plan: WorkflowPlan,
): Promise<void> {
  if (!hasWorkflows(plan)) return;
  await ctx.seed(
    jobsFilePath(plan.jobsFile),
    workflowJobsSeed(plan.workflows.topLevel),
  );
}

/** A types path outside wrangler's ignored directory is ignored next to the backend. */
export async function ignoreWorkerTypes(
  ctx: Ctx,
  plan: WorkflowPlan,
  typed: boolean,
): Promise<void> {
  if (!typed || !needsOwnIgnore(plan.typesPath)) return;
  const entry = `/${plan.typesPath}`;
  await appendOnce(ctx, BACKEND_GITIGNORE, `${entry}\n`, entry);
}

/** The class exports `src/worker.ts` carries: each is a line wrangler needs in the Worker's main module. */
export interface EntryExports {
  readonly workflows: boolean;
  readonly durableObjects: boolean;
}

interface EntryExportLine {
  readonly key: keyof EntryExports;
  readonly line: string;
  readonly classes: string;
}

const ENTRY_EXPORT_LINES: readonly EntryExportLine[] = [
  { key: "workflows", line: WORKFLOWS_EXPORT_LINE, classes: "Workflow" },
  {
    key: "durableObjects",
    line: DURABLE_OBJECTS_EXPORT_LINE,
    classes: "Durable Object",
  },
];

function workerSource(exports: EntryExports): string {
  const lines = ENTRY_EXPORT_LINES.filter(({ key }) => exports[key]);
  return `${WORKER_SOURCE}${lines.map(({ line }) => line).join("")}`;
}

// Every entry anbase may have written, so any of them reads as generated.
const GENERATED_ENTRIES = [false, true].flatMap((workflows) =>
  [false, true].map((durableObjects) =>
    workerSource({ workflows, durableObjects }),
  ),
);

/**
 * `src/worker.ts` is the project's once written; it gains or loses each
 * class export only while it still reads as generated.
 */
export async function syncWorkerEntry(
  ctx: Ctx,
  wanted: EntryExports,
  had: EntryExports,
): Promise<void> {
  const source = workerSource(wanted);
  if (!(await ctx.exists(WORKER_ENTRY_PATH))) {
    await ctx.write(WORKER_ENTRY_PATH, source);
    return;
  }
  const current = await ctx.read(WORKER_ENTRY_PATH);
  const changed = ENTRY_EXPORT_LINES.filter(
    ({ key, line }) =>
      wanted[key] !== had[key] && current.includes(line.trim()) !== wanted[key],
  );
  if (!changed.length) return;
  if (
    await replaceGenerated(ctx, WORKER_ENTRY_PATH, GENERATED_ENTRIES, source)
  ) {
    return;
  }
  for (const { key, line, classes } of changed) {
    const change = wanted[key] ? "add" : "remove";
    warn(
      ctx,
      MODULE_WARNING_CODE.MANUAL_STEP,
      `${WORKER_ENTRY_PATH}: ${change} \`${line.trim()}\` by hand; wrangler reads the ${classes} classes from the Worker's main module.`,
    );
  }
}

function generatedVariants(
  name: string,
  typesPaths: readonly string[],
): string[] {
  return typesPaths.flatMap((typesPath) => {
    const variants = typegenScripts(typesPath)[name];
    return variants ? [variants.plain, variants.workflows] : [];
  });
}

/**
 * `cf-typegen` and `typecheck` follow Workflows and the types path while they
 * still read as generated for one of `typesPaths`; the first is the wanted one.
 */
export function syncTypegenScripts(
  scripts: Record<string, string>,
  withWorkflows: boolean,
  typesPaths: readonly [string, ...string[]],
): void {
  const wanted = typegenScripts(typesPaths[0]);
  for (const [name, variants] of Object.entries(wanted)) {
    const current = scripts[name];
    if (current === undefined) continue;
    if (!generatedVariants(name, typesPaths).includes(current)) continue;
    scripts[name] = withWorkflows ? variants.workflows : variants.plain;
  }
}
