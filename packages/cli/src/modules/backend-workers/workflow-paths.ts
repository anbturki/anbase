import type { AnswerSpec } from "../../answers";
import { APP_PATH } from "../backend/entry-templates";
import { BACKEND_DIR, BACKEND_ENTRY } from "../paths";
import { TYPECHECK_SCRIPT, TYPECHECK_SCRIPT_NAME } from "../toolchain";
import { CF_TYPEGEN_SCRIPT, WRANGLER_TYPES_COMMAND } from "../workers/scripts";
import { BUILD_OUTDIR_PATTERN } from "./build-outdir";
import { WORKER_ENTRY } from "./sources";

const SOURCE_DIR = "src";
const TS_EXTENSION = ".ts";

function fileStem(path: string): string {
  const name = path.split("/").at(-1) ?? path;
  return name.slice(0, -TS_EXTENSION.length);
}

// The files src/ already has once backend-workers is applied.
const RESERVED_JOBS_FILES = [BACKEND_ENTRY, APP_PATH, WORKER_ENTRY].map(
  fileStem,
);

export const DEFAULT_JOBS_FILE = "jobs";
const JOBS_FILE = /^[a-z][A-Za-z0-9]{0,62}$/;
const JOBS_FILE_FORMAT = `a camelCase file name without .ts (letters and digits, starting lowercase), not ${RESERVED_JOBS_FILES.join(", ")}`;

export const JOBS_EXPORT = "workflowJobs";

export function jobsFilePath(jobsFile: string): string {
  return `${BACKEND_DIR}/${SOURCE_DIR}/${jobsFile}${TS_EXTENSION}`;
}

export const WORKFLOW_JOBS_FILE_SPEC: AnswerSpec = {
  kind: "text",
  pattern: JOBS_FILE,
  format: JOBS_FILE_FORMAT,
  description: `Project-owned src/<name>.ts listing the jobs each Workflow class runs (export ${JOBS_EXPORT}), written once when workflows is first set and never changed by anbase (default: ${DEFAULT_JOBS_FILE}).`,
  default: DEFAULT_JOBS_FILE,
};

// Compared ignoring case: macOS and Windows open index.ts for Index.ts.
function isReserved(file: string): boolean {
  const lower = file.toLowerCase();
  return RESERVED_JOBS_FILES.some((name) => name === lower);
}

export function workflowJobsFile(label: string, raw: unknown): string {
  const value = raw ?? DEFAULT_JOBS_FILE;
  const wellFormed = typeof value === "string" && JOBS_FILE.test(value);
  if (!wellFormed || isReserved(value)) {
    throw new Error(
      `${label}: workflowJobsFile must be ${JOBS_FILE_FORMAT}, not ${String(raw)}.`,
    );
  }
  return value;
}

/** wrangler's own state directory, ignored next to the backend with wrangler's other files. */
const WRANGLER_STATE_DIR = ".wrangler";

export const DEFAULT_WORKER_TYPES_PATH = `${WRANGLER_STATE_DIR}/types/worker-configuration.d.ts`;

const DECLARATION_EXTENSION = ".d.ts";
const WORKER_TYPES_FORMAT = `a path relative to ${BACKEND_DIR} to a file named <name>${DECLARATION_EXTENSION}: letters, digits, . _ - separated by /, with no . or .. segment`;

export function isWorkerTypesPath(value: string): boolean {
  const name = value.split("/").at(-1) ?? "";
  const hasStem = name.length > DECLARATION_EXTENSION.length;
  return (
    BUILD_OUTDIR_PATTERN.test(value) &&
    name.endsWith(DECLARATION_EXTENSION) &&
    hasStem
  );
}

export const WORKER_TYPES_PATH_SPEC: AnswerSpec = {
  kind: "text",
  pattern: /^.+\.d\.ts$/,
  check: (value) =>
    isWorkerTypesPath(value) ? undefined : `must be ${WORKER_TYPES_FORMAT}`,
  format: WORKER_TYPES_FORMAT,
  description: `Where cf-typegen writes wrangler's types with workflows set, read by src/lib/workflows.ts; a path outside ${WRANGLER_STATE_DIR} is added to ${BACKEND_DIR}/.gitignore (default: ${DEFAULT_WORKER_TYPES_PATH}).`,
  default: DEFAULT_WORKER_TYPES_PATH,
};

export function workerTypesPath(label: string, raw: unknown): string {
  const value = raw ?? DEFAULT_WORKER_TYPES_PATH;
  if (typeof value !== "string" || !isWorkerTypesPath(value)) {
    throw new Error(
      `${label}: workerTypesPath must be ${WORKER_TYPES_FORMAT}, not ${String(raw)}.`,
    );
  }
  return value;
}

/** A types path wrangler's own ignores do not cover. */
export function needsOwnIgnore(typesPath: string): boolean {
  return typesPath.split("/")[0] !== WRANGLER_STATE_DIR;
}

function directoryOf(path: string): string | undefined {
  const at = path.lastIndexOf("/");
  return at === -1 ? undefined : path.slice(0, at);
}

// wrangler types does not create the output directory.
function typegenWith(typesPath: string): string {
  const directory = directoryOf(typesPath);
  const command = `${WRANGLER_TYPES_COMMAND} ${typesPath}`;
  return directory === undefined
    ? command
    : `mkdir -p ${directory} && ${command}`;
}

export interface ScriptVariants {
  readonly plain: string;
  readonly workflows: string;
}

/** The two scripts a Workflow class needs to typecheck, before and with Workflows. */
export function typegenScripts(
  typesPath: string,
): Readonly<Record<string, ScriptVariants>> {
  return {
    [CF_TYPEGEN_SCRIPT]: {
      plain: WRANGLER_TYPES_COMMAND,
      workflows: typegenWith(typesPath),
    },
    [TYPECHECK_SCRIPT_NAME]: {
      plain: TYPECHECK_SCRIPT,
      workflows: `bun run ${CF_TYPEGEN_SCRIPT} && ${TYPECHECK_SCRIPT}`,
    },
  };
}
