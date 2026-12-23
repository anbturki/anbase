import { SEEDED_HEADER } from "../extension";
import { BUN_VERSION } from "../toolchain";
import {
  CONTAINERS_PACKAGE,
  type ContainerPlan,
  type ContainerSpec,
} from "./container-kinds";
import {
  CONTAINER_JOBS_MODULE,
  CONTAINER_SETTINGS_EXPORT,
  JOB_SCRIPT,
  jobEnvNames,
  REPORT_HANDLERS_EXPORT,
  runJobName,
} from "./container-names";
import { biomeCall } from "./container-sources";
import { BINDINGS_TYPE } from "./durable-object-kinds";
import { seedImport } from "./durable-object-sources";
import { BINDINGS_MODULE } from "./sources";

const DOCKERFILE_HEADER = SEEDED_HEADER.replace(/^\/\//, "#");

/** The class's own file, seeded once on @cloudflare/containers. */
export function containerClassSeed(spec: ContainerSpec, dir: string): string {
  const { className } = spec;
  return `${SEEDED_HEADER}
import { Container } from "${CONTAINERS_PACKAGE}";
import type { ${BINDINGS_TYPE} } from "${seedImport(dir, BINDINGS_MODULE)}";
import { ${CONTAINER_SETTINGS_EXPORT}, ${REPORT_HANDLERS_EXPORT} } from "${seedImport(dir, CONTAINER_JOBS_MODULE)}";

const settings = ${CONTAINER_SETTINGS_EXPORT}.${className};

/** One container per job: start it with ${runJobName(className)} from ${CONTAINER_JOBS_MODULE}, which waits for its report. */
export class ${className} extends Container<${BINDINGS_TYPE}> {
  static {
    // Assigned, not declared: the inherited setter registers the handler under this class's name.
${biomeCall(`    ${className}.outboundByHost = ${REPORT_HANDLERS_EXPORT}`, JSON.stringify(spec.binding), ";")}
  }

  override sleepAfter = settings.sleepAfter;
  override enableInternet = settings.enableInternet;
  override allowedHosts = settings.allowedHosts;
}
`;
}

/** The default image's Dockerfile, seeded once next to its job script. */
export function dockerfileSeed(): string {
  return `${DOCKERFILE_HEADER}
FROM oven/bun:${BUN_VERSION}-alpine
WORKDIR /job
COPY ${JOB_SCRIPT} .
CMD ["bun", "${JOB_SCRIPT}"]
`;
}

/** The job the default image runs: does its work, then reports to the Workflow waiting on it. */
export function jobScriptSeed(plan: ContainerPlan): string {
  const env = jobEnvNames(plan.envPrefix);
  return `${SEEDED_HEADER}
// Runs once per container: do the work, then report the outcome to the
// Workflow step waiting on it. The report URL is answered inside the Worker.

async function work(): Promise<unknown> {
  // Replace with the job (render, transcode, build); return what the Workflow receives.
  return { done: true };
}

function describe(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

let outcome: { ok: boolean; output?: unknown; error?: string };
try {
  outcome = { ok: true, output: await work() };
} catch (error) {
  outcome = { ok: false, error: describe(error) };
}

const response = await fetch(process.env.${env.reportUrl} ?? "", {
  method: "POST",
  headers: { "content-type": "application/json" },
  body: JSON.stringify({
    runId: process.env.${env.runId},
    jobId: process.env.${env.jobId},
    workflow: process.env.${env.workflow},
    ...outcome,
  }),
});
if (!response.ok) process.exitCode = 1;
`;
}
