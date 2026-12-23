import { classFileName } from "./durable-object-sources";

/** The job helpers, report handler and per-class settings, relative to the backend. */
export const CONTAINER_JOBS_MODULE = "src/lib/container-jobs.ts";

export const CONTAINER_SETTINGS_EXPORT = "CONTAINER_SETTINGS";
export const REPORT_HANDLERS_EXPORT = "containerReportHandlers";

/** The file a seeded image builds from, and the job script it copies and runs. */
export const DOCKERFILE = "Dockerfile";
export const JOB_SCRIPT = "job.ts";

// A Workflows event type is at most 100 characters
// (developers.cloudflare.com/workflows/build/events-and-parameters/), and a
// report's is `<doneEvent>-<job id>`.
const MAX_WORKFLOW_EVENT_LENGTH = 100;
export const MAX_JOB_ID_LENGTH = 40;
export const MAX_DONE_EVENT_LENGTH =
  MAX_WORKFLOW_EVENT_LENGTH - "-".length - MAX_JOB_ID_LENGTH;

/** The variables a job container starts with, by role, under the answers' prefix. */
export function jobEnvNames(prefix: string) {
  return {
    runId: `${prefix}RUN_ID`,
    jobId: `${prefix}ID`,
    workflow: `${prefix}WORKFLOW`,
    reportUrl: `${prefix}REPORT_URL`,
  } as const;
}

export function reportUrl(host: string): string {
  return `http://${host}/`;
}

export function runJobName(className: string): string {
  return `run${className}Job`;
}

/** The directory a class's default image is seeded in, relative to the backend. */
export function imageDir(containersDir: string, className: string): string {
  return `${containersDir}/${classFileName(className)}`;
}

/** The default image: the seeded Dockerfile, as wrangler reads it from the backend. */
export function defaultImage(containersDir: string, className: string): string {
  return `./${imageDir(containersDir, className)}/${DOCKERFILE}`;
}
