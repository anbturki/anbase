import { BIOME_LINE_WIDTH } from "../biome";
import { SEEDED_HEADER } from "../extension";
import { ELYSIA_PACKAGE } from "../paths";
import { GENERATED_HEADER } from "./sources";
import { JOBS_EXPORT } from "./workflow-paths";
import type { WorkflowSpec } from "./workflows";

export const DURABLE_PACKAGE = "@anbase/durable";

export const WORKFLOWS_MODULE = "src/lib/workflows.ts";
export const DURABLE_MODULE = "src/lib/durable.ts";

const WORKFLOW_RUNTIME = "cloudflare:workers";
const WORKFLOW_RUNTIME_VALUES = ["WorkflowEntrypoint"] as const;
const WORKFLOW_RUNTIME_TYPES = ["WorkflowEvent", "WorkflowStep"] as const;
const BINDINGS_TYPE = "WorkerBindings";
// The globals and the type parameter a generated class body names.
const CLASS_BODY_NAMES = ["Promise", "Readonly", "T"] as const;

/** Names a Workflow class may not take: the generated module imports or uses each. */
export const RESERVED_CLASS_NAMES: readonly string[] = [
  ...WORKFLOW_RUNTIME_VALUES,
  ...WORKFLOW_RUNTIME_TYPES,
  BINDINGS_TYPE,
  ...CLASS_BODY_NAMES,
];

// Every line stays within biome's 100 columns for any class name the
// workflows answer takes, so the project's formatter never rewrites it.
function workflowClass(spec: WorkflowSpec): string {
  return `export class ${spec.className} extends WorkflowEntrypoint<${BINDINGS_TYPE}> {
  override run(event: Readonly<WorkflowEvent<unknown>>, step: WorkflowStep): Promise<void> {
    const jobs = ${JOBS_EXPORT}.${spec.className};
    const scope = <T>(fn: () => Promise<T>) => runInBindings(this.env, this.ctx, fn);
    return scope(() => runDurableJob(jobs, event, step, { aroundStep: scope }));
  }
}
`;
}

function runtimeImport(): string {
  const types = WORKFLOW_RUNTIME_TYPES.map((name) => `type ${name}`);
  const names = [...WORKFLOW_RUNTIME_VALUES, ...types].join(", ");
  return `import { ${names} } from "${WORKFLOW_RUNTIME}";`;
}

/** `src/lib/workflows.ts`: one Workflow class per `workflows` entry, each running its jobs in the Worker's bindings. */
export function workflowsSource(
  workflows: readonly WorkflowSpec[],
  jobsFile: string,
  typesPath: string,
): string {
  const classes = workflows.map(workflowClass).join("\n");
  return `/// <reference path="../../${typesPath}" />
${GENERATED_HEADER}
${runtimeImport()}
import { runDurableJob } from "${DURABLE_PACKAGE}";
import { ${JOBS_EXPORT} } from "../${jobsFile}";
import { runInBindings, type ${BINDINGS_TYPE} } from "./bindings";

${classes}`;
}

// One line when it fits biome's width, else one element per line, as biome
// lays out an array literal.
function bindingList(bindings: readonly string[]): string {
  const quoted = bindings.map((binding) => `"${binding}"`);
  const oneLine = `const WORKFLOW_BINDINGS = [${quoted.join(", ")}] as const;`;
  if (oneLine.length <= BIOME_LINE_WIDTH) return oneLine;
  const lines = quoted.map((binding) => `  ${binding},\n`).join("");
  return `const WORKFLOW_BINDINGS = [\n${lines}] as const;`;
}

/**
 * `src/lib/durable.ts`: an executor per Workflow binding (`durableOn`) and
 * `durable`, the one app code starts jobs through by default.
 */
export function durableSource(
  workflows: readonly WorkflowSpec[],
  target: WorkflowSpec,
): string {
  const bindings = workflows.map(({ binding }) => binding);
  const executors = bindings
    .map((binding) => `  ${binding}: onWorkflow("${binding}"),\n`)
    .join("");
  return `${GENERATED_HEADER}
import {
  cloudflareWorkflowsExecutor,
  createRequestScopedExecutor,
  type DurableExecutor,
  inProcessExecutor,
} from "${DURABLE_PACKAGE}";
import { currentWorkerContext, workerEnv } from "${ELYSIA_PACKAGE}";
import type { ${BINDINGS_TYPE} } from "./bindings";

${bindingList(bindings)}

type WorkflowBinding = (typeof WORKFLOW_BINDINGS)[number];

const inProcess = inProcessExecutor();

// Outside a Worker call (Bun, tests, a scheduled or queue handler that did
// not enter runInBindings) there is no binding, so jobs run in process.
function onWorkflow(binding: WorkflowBinding): DurableExecutor {
  return createRequestScopedExecutor({
    resolve: () => {
      if (currentWorkerContext() === undefined) return undefined;
      const workflow = workerEnv<${BINDINGS_TYPE}>()[binding];
      return cloudflareWorkflowsExecutor({ workflow });
    },
    fallback: () => inProcess,
  });
}

/** One executor per Workflow binding, for a job that must start on a given Workflow. */
export const durableOn = {
${executors}} satisfies Record<WorkflowBinding, DurableExecutor>;

/** Starts durable jobs on the ${target.binding} Workflow inside a Worker call, in process anywhere else. */
export const durable = durableOn.${target.binding};
`;
}

/** The project's jobs file, seeded once with an empty list per Workflow class. */
export function workflowJobsSeed(workflows: readonly WorkflowSpec[]): string {
  const entries = workflows
    .map(({ className }) => `  ${className}: [],\n`)
    .join("");
  return `${SEEDED_HEADER}
import type { AnyDurableJob } from "${DURABLE_PACKAGE}";

/** The jobs each Workflow class runs, by class name; src/lib/workflows.ts reads it. */
export const ${JOBS_EXPORT} = {
${entries}} satisfies Record<string, readonly AnyDurableJob[]>;
`;
}

export const WORKFLOWS_EXPORT_LINE = 'export * from "./lib/workflows";\n';
