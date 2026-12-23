import { BIOME_LINE_WIDTH } from "../biome";
import type { ContainerEntry } from "../workers";
import {
  CONTAINERS_PACKAGE,
  type ContainerPlan,
  type ContainerSpec,
} from "./container-kinds";
import {
  CONTAINER_SETTINGS_EXPORT,
  jobEnvNames,
  MAX_JOB_ID_LENGTH,
  reportUrl,
  runJobName,
} from "./container-names";
import { REPORT_SOURCE } from "./container-report-source";
import { accessorName, STUBS_SPECIFIER } from "./durable-object-sources";
import { GENERATED_HEADER } from "./sources";
import { DURABLE_PACKAGE } from "./workflow-sources";

/** wrangler's `containers` entry for one class; environments repeat it, since wrangler does not inherit `containers`. */
export function containerEntry(spec: ContainerSpec): ContainerEntry {
  return {
    class_name: spec.className,
    image: spec.image,
    image_build_context: spec.buildContext,
    instance_type: spec.instanceType,
    max_instances: spec.maxInstances,
  };
}

const INDENT = "  ";

/**
 * A string array the way biome writes it: on one line while that fits its
 * line width, else one element per line.
 */
function biomeArray(
  start: string,
  values: readonly string[],
  end: string,
  depth = 0,
): string {
  const indent = INDENT.repeat(depth);
  const items = values.map((value) => JSON.stringify(value));
  const line = `${indent}${start}[${items.join(", ")}]${end}`;
  if (line.length <= BIOME_LINE_WIDTH) return line;
  const inner = `${indent}${INDENT}`;
  return `${indent}${start}[\n${items.map((item) => `${inner}${item},\n`).join("")}${indent}]${end}`;
}

/** A call on one line while it fits biome's width, else its argument on its own line. */
export function biomeCall(
  start: string,
  argument: string,
  end: string,
): string {
  const line = `${start}(${argument})${end}`;
  if (line.length <= BIOME_LINE_WIDTH) return line;
  const indent = start.match(/^ */)?.[0] ?? "";
  return `${start}(\n${indent}${INDENT}${argument},\n${indent})${end}`;
}

// The report host is reachable however the allowlist is set: an allowlist
// gates outboundByHost too (@cloudflare/containers ContainerProxy.fetch).
function allowedHostsField(spec: ContainerSpec, reportHost: string): string {
  const name = "allowedHosts: ";
  if (!spec.allowedHosts.length) return `${INDENT.repeat(2)}${name}undefined,`;
  return biomeArray(name, [reportHost, ...spec.allowedHosts], ",", 2);
}

function settingsLine(spec: ContainerSpec, reportHost: string): string {
  const fields = [
    `${INDENT.repeat(2)}sleepAfter: ${JSON.stringify(spec.sleepAfter)},`,
    `${INDENT.repeat(2)}enableInternet: ${spec.internet},`,
    allowedHostsField(spec, reportHost),
  ];
  return `${INDENT}${spec.className}: {\n${fields.join("\n")}\n${INDENT}},\n`;
}

function constantsSource(plan: ContainerPlan): string {
  const env = jobEnvNames(plan.envPrefix);
  const settings = plan.containers.map((spec) =>
    settingsLine(spec, plan.reportHost),
  );
  return `/** Where a job container POSTs its report; the class's outbound handler answers it in the Worker. */
export const CONTAINER_REPORT_HOST = ${JSON.stringify(plan.reportHost)};
export const CONTAINER_REPORT_URL = ${JSON.stringify(reportUrl(plan.reportHost))};

/** The Workflow event a report arrives as, followed by -<job id>. */
export const CONTAINER_DONE_EVENT = ${JSON.stringify(plan.doneEvent)};

/** The variables a job container is started with. */
export const CONTAINER_JOB_ENV = {
  runId: ${JSON.stringify(env.runId)},
  jobId: ${JSON.stringify(env.jobId)},
  workflow: ${JSON.stringify(env.workflow)},
  reportUrl: ${JSON.stringify(env.reportUrl)},
} as const;

/** The Workflows a container may report to; the first is the default. */
${biomeArray("export const CONTAINER_WORKFLOWS = ", plan.workflows, " as const;")}
export type ContainerWorkflow = (typeof CONTAINER_WORKFLOWS)[number];

${biomeArray(
  "export const CONTAINER_BINDINGS = ",
  plan.containers.map(({ binding }) => binding),
  " as const;",
)}
export type ContainerBinding = (typeof CONTAINER_BINDINGS)[number];

export interface ContainerSettings {
  readonly sleepAfter: string;
  readonly enableInternet: boolean;
  readonly allowedHosts: string[] | undefined;
}

/** Each class's settings, from the backend-workers container answers. */
export const ${CONTAINER_SETTINGS_EXPORT} = {
${settings.join("")}} satisfies Record<string, ContainerSettings>;
`;
}

const JOB_SOURCE = `/** What a job container reports, and the waiting step receives. */
export interface ContainerJobReport {
  readonly ok: boolean;
  readonly output?: unknown;
  readonly error?: string;
}

export interface ContainerJobOptions {
  /** Names the job's steps and its container: letters, digits, - and _, unique within the run. */
  readonly id: string;
  /** How long to wait for the report before resolving null. */
  readonly timeoutMs: number;
  /** More variables for the container, besides CONTAINER_JOB_ENV. */
  readonly envVars?: Readonly<Record<string, string>>;
  /** The Workflow the job runs in (default: the first of CONTAINER_WORKFLOWS). */
  readonly workflow?: ContainerWorkflow;
  /** Destroys the container when the wait times out (default: true). */
  readonly stopOnTimeout?: boolean;
}

/** The job context fields a container job needs. */
export interface ContainerJobContext {
  readonly runId: string;
  readonly step: DurableStep;
}

interface JobContainer {
  start(name: string, envVars: Record<string, string>): Promise<void>;
  destroy(name: string): Promise<void>;
}

const JOB_ID = /^[A-Za-z0-9_-]{1,${MAX_JOB_ID_LENGTH}}$/;

// One container per job: its name ties a report to the run that started it.
function instanceName(workflow: string, runId: string, jobId: string): string {
  return \`\${workflow}:\${runId}:\${jobId}\`;
}

async function runContainerJob(
  container: JobContainer,
  { runId, step }: ContainerJobContext,
  options: ContainerJobOptions,
): Promise<ContainerJobReport | null> {
  if (!JOB_ID.test(options.id)) {
    throw new RangeError(\`container job id must match \${JOB_ID}, got "\${options.id}".\`);
  }
  const workflow = options.workflow ?? CONTAINER_WORKFLOWS[0];
  const name = instanceName(workflow, runId, options.id);
  const envVars = {
    ...options.envVars,
    [CONTAINER_JOB_ENV.runId]: runId,
    [CONTAINER_JOB_ENV.jobId]: options.id,
    [CONTAINER_JOB_ENV.workflow]: workflow,
    [CONTAINER_JOB_ENV.reportUrl]: CONTAINER_REPORT_URL,
  };
  await step.run(\`\${options.id}-start\`, () => container.start(name, envVars));
  const report = await step.waitForEvent<ContainerJobReport>(\`\${options.id}-done\`, {
    event: \`\${CONTAINER_DONE_EVENT}-\${options.id}\`,
    timeoutMs: options.timeoutMs,
  });
  if (report === null && options.stopOnTimeout !== false) {
    await step.run(\`\${options.id}-stop\`, () => container.destroy(name));
  }
  return report;
}
`;

function biomeSignature(start: string, params: readonly string[]): string {
  const line = `${start}(${params.join(", ")}) {`;
  if (line.length <= BIOME_LINE_WIDTH) return `${start}(${params.join(", ")})`;
  return `${start}(\n${params.map((param) => `${INDENT}${param},\n`).join("")})`;
}

function classHelpers(spec: ContainerSpec): string {
  const accessor = accessorName(spec.className);
  return `const ${accessor}Container: JobContainer = {
  start: (name, envVars) => ${accessor}(name).start({ envVars }),
  destroy: (name) => ${accessor}(name).destroy(),
};

/** Starts a ${spec.className} container for this run and waits for its report; null once timeoutMs passes. */
${biomeSignature(`export function ${runJobName(spec.className)}`, ["ctx: ContainerJobContext", "options: ContainerJobOptions"])} {
  return runContainerJob(${accessor}Container, ctx, options);
}
`;
}

/** The CONTAINER_JOBS_MODULE file, regenerated from the answers while unedited. */
export function containerJobsSource(plan: ContainerPlan): string {
  const accessors = plan.containers.map(({ className }) =>
    accessorName(className),
  );
  return `${GENERATED_HEADER}
import type { DurableStep } from "${DURABLE_PACKAGE}";
import type { OutboundHandler } from "${CONTAINERS_PACKAGE}";
import { ${accessors.join(", ")} } from "${STUBS_SPECIFIER}";

${constantsSource(plan)}
${JOB_SOURCE}
${plan.containers.map(classHelpers).join("\n")}
${REPORT_SOURCE}`;
}
