import {
  DEV_MCP_ENDPOINT_DEFAULTS,
  DEV_TOOL_NAMES,
  DEV_TOOLS_DEFAULTS,
  type DevToolName,
} from "@anbase/mcp/defaults";
import type { Answers, DeepReadonly, Manifest } from "@anbase/scaffold";
import { type AnswerSpecs, isUnset } from "../../answers";
import { generatedMountCollision, ROUTE_PATH_PATTERN } from "../backend/health";
import { ENV_NAME, ENV_NAME_FORMAT } from "../db/app-role-answers";
import { DB_MODULE_ID } from "../db/worker";
import {
  EXTENSION_FILE_STYLE,
  type ExtensionAnswers,
  type ExtensionPoint,
  extensionAnswerSpecs,
  extensionExport,
  extensionFile,
} from "../extension";
import { libIdentifiers } from "./identifiers";
import { DEV_MCP_MODULE_ID } from "./module-id";
import {
  DEFAULT_TYPECHECK_DIRS,
  DEV_MCP_GATE,
  DEV_MCP_LIB_FILE,
  DEV_MCP_LIB_PATH,
} from "./paths";

const MS_PER_SECOND = 1_000;
const LIST_SEPARATOR = ",";

export const DEV_MCP_DEFAULTS = {
  path: DEV_MCP_ENDPOINT_DEFAULTS.path,
  enableEnv: "DEV_MCP_ENABLED",
  tools: DEV_TOOL_NAMES,
  loopbackOnly: true,
  allowedHosts: "",
  logCapacity: DEV_TOOLS_DEFAULTS.logCapacity,
  requestCapacity: DEV_TOOLS_DEFAULTS.requestCapacity,
  queryMaxRows: DEV_TOOLS_DEFAULTS.queryMaxRows,
  queryTimeoutMs: DEV_TOOLS_DEFAULTS.queryTimeoutMs,
  typecheckScript: DEV_TOOLS_DEFAULTS.typecheckScript,
  typecheckDirs: DEFAULT_TYPECHECK_DIRS.join(LIST_SEPARATOR),
  typecheckTimeoutSeconds: DEV_TOOLS_DEFAULTS.scriptTimeoutMs / MS_PER_SECOND,
  extensionFile: "dev-mcp-app",
  extensionExport: "appDevMcp",
} as const;

export interface DevMcpAnswers extends ExtensionAnswers {
  path?: string;
  enableEnv?: string;
  tools?: readonly DevToolName[];
  loopbackOnly?: boolean;
  allowedHosts?: string;
  logCapacity?: number;
  requestCapacity?: number;
  queryMaxRows?: number;
  queryTimeoutMs?: number;
  typecheckScript?: string;
  typecheckDirs?: string;
  typecheckTimeoutSeconds?: number;
}

const LIMITS = {
  logCapacity: { min: 1, max: 10_000 },
  requestCapacity: { min: 1, max: 5_000 },
  queryMaxRows: { min: 1, max: 10_000 },
  queryTimeoutMs: { min: 100, max: 600_000 },
  typecheckTimeoutSeconds: { min: 1, max: 3_600 },
} as const;

const HOST = "[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?";
const HOSTNAME = `${HOST}(?:\\.${HOST})*`;
// A bracketed IPv6 literal, as a Host header names one (`[::1]`).
const IPV6_HOST = "\\[[0-9a-f:.]+\\]";
const HOST_ENTRY = `(?:${HOSTNAME}|${IPV6_HOST})`;
const HOST_LIST = new RegExp(`^(?:${HOST_ENTRY}(?:,${HOST_ENTRY})*)?$`);
const SCRIPT_NAME = /^[a-z][a-z0-9:_-]{0,63}$/;
// Project-relative directories: `.`, or lowercase segments, never `..`.
const DIR = "(?:\\.|[a-z0-9_-][a-z0-9._-]*(?:/[a-z0-9_-][a-z0-9._-]*)*)";
const DIR_LIST = new RegExp(`^${DIR}(?:,${DIR})*$`);

export const DEV_MCP_EXTENSION: ExtensionPoint = {
  module: DEV_MCP_MODULE_ID,
  reservedFiles: [DEV_MCP_LIB_FILE.file],
  // Read when an answer is checked, off the generated file's own renders.
  get reservedExports() {
    return libIdentifiers();
  },
  fileStyle: EXTENSION_FILE_STYLE.kebab,
  defaultFile: DEV_MCP_DEFAULTS.extensionFile,
};

function integerSpec(
  key: keyof typeof LIMITS,
  description: string,
): AnswerSpecs[string] {
  return {
    kind: "integer",
    ...LIMITS[key],
    description: `${description} (default: ${DEV_MCP_DEFAULTS[key]}).`,
    default: DEV_MCP_DEFAULTS[key],
  };
}

export const devMcpAnswerSpecs: AnswerSpecs = {
  path: {
    kind: "text",
    pattern: ROUTE_PATH_PATTERN,
    format: `a lowercase path such as ${DEV_MCP_DEFAULTS.path}`,
    check: generatedMountCollision,
    description: `Path the backend answers the dev MCP endpoint on, in local runs only (default: ${DEV_MCP_DEFAULTS.path}).`,
    default: DEV_MCP_DEFAULTS.path,
  },
  enableEnv: {
    kind: "text",
    pattern: ENV_NAME,
    format: ENV_NAME_FORMAT,
    description: `The variable that turns the endpoint on when it is ${DEV_MCP_GATE.enabledValue}, read when the backend starts; .env.example sets it for local runs, and anywhere it is unset the endpoint is not mounted and nothing is recorded (default: ${DEV_MCP_DEFAULTS.enableEnv}).`,
    default: DEV_MCP_DEFAULTS.enableEnv,
  },
  tools: {
    kind: "choices",
    values: DEV_TOOL_NAMES,
    description: `The tools served; db_schema and query_db only with the db module (default: ${DEV_TOOL_NAMES.join(",")}).`,
    default: DEV_MCP_DEFAULTS.tools,
  },
  loopbackOnly: {
    kind: "boolean",
    description: `Answer only clients on this machine (127.0.0.0/8, ::1), so a backend listening on every interface is not open to the network; false lets any client the Host check passes through, which a backend in a container needs, since published ports arrive from the bridge address (default: ${DEV_MCP_DEFAULTS.loopbackOnly}).`,
    default: DEV_MCP_DEFAULTS.loopbackOnly,
  },
  allowedHosts: {
    kind: "text",
    pattern: HOST_LIST,
    format:
      "comma-separated hostnames or bracketed IPv6 literals ([::1]), or empty",
    description: `Host header names the endpoint answers (DNS rebinding protection); empty means ${DEV_MCP_ENDPOINT_DEFAULTS.allowedHosts.join(", ")} (default: empty).`,
    default: DEV_MCP_DEFAULTS.allowedHosts,
  },
  logCapacity: integerSpec(
    "logCapacity",
    "Log lines recent_logs can read back",
  ),
  requestCapacity: integerSpec(
    "requestCapacity",
    "Requests recent_traces and recent_errors can read back",
  ),
  queryMaxRows: integerSpec("queryMaxRows", "Rows query_db returns"),
  queryTimeoutMs: integerSpec(
    "queryTimeoutMs",
    "Postgres statement_timeout of query_db and db_schema, in milliseconds",
  ),
  typecheckScript: {
    kind: "text",
    pattern: SCRIPT_NAME,
    format: "a package.json script name such as typecheck",
    description: `The package.json script the typecheck tool runs with bun run (default: ${DEV_MCP_DEFAULTS.typecheckScript}).`,
    default: DEV_MCP_DEFAULTS.typecheckScript,
  },
  typecheckDirs: {
    kind: "text",
    pattern: DIR_LIST,
    format: "comma-separated project-relative directories (. for the root)",
    description: `Where the typecheck tool looks for the script, in order; it runs in the first whose package.json has it, read on every call (default: ${DEV_MCP_DEFAULTS.typecheckDirs}).`,
    default: DEV_MCP_DEFAULTS.typecheckDirs,
  },
  typecheckTimeoutSeconds: integerSpec(
    "typecheckTimeoutSeconds",
    "How long the typecheck script may run before it is stopped, in seconds",
  ),
  ...extensionAnswerSpecs(
    DEV_MCP_LIB_PATH,
    {
      what: "dev endpoint additions (sources, tool options, tools)",
      defaultExport: DEV_MCP_DEFAULTS.extensionExport,
    },
    DEV_MCP_EXTENSION,
  ),
};

export interface DevMcpExtension {
  readonly file: string;
  readonly exported: string;
}

export interface DevMcpPlan {
  readonly path: string;
  readonly enableEnv: string;
  readonly tools: readonly DevToolName[];
  readonly loopbackOnly: boolean;
  /** Empty: the package's own localhost names. */
  readonly allowedHosts: readonly string[];
  readonly logCapacity: number;
  readonly requestCapacity: number;
  readonly queryMaxRows: number;
  readonly queryTimeoutMs: number;
  readonly typecheckScript: string;
  readonly typecheckDirs: readonly string[];
  readonly typecheckTimeoutMs: number;
  readonly extension: DevMcpExtension | undefined;
  /** Whether the db module is applied, so the database tools have a client. */
  readonly database: boolean;
}

type TextKey =
  | "path"
  | "enableEnv"
  | "allowedHosts"
  | "typecheckScript"
  | "typecheckDirs";
type NumberKey = keyof typeof LIMITS;

function text(answers: DeepReadonly<Answers>, key: TextKey): string {
  const value = answers[key];
  return isUnset(value) ? DEV_MCP_DEFAULTS[key] : String(value);
}

function integer(answers: DeepReadonly<Answers>, key: NumberKey): number {
  const value = answers[key];
  if (isUnset(value)) return DEV_MCP_DEFAULTS[key];
  const { min, max } = LIMITS[key];
  const inRange =
    typeof value === "number" &&
    Number.isInteger(value) &&
    value >= min &&
    value <= max;
  if (!inRange) {
    throw new Error(
      `${DEV_MCP_MODULE_ID}: ${key} must be a whole number from ${min} to ${max}, not ${String(value)}.`,
    );
  }
  return value;
}

function listOf(value: string): string[] {
  return value.split(LIST_SEPARATOR).filter((item) => item !== "");
}

function toolsOf(value: unknown): readonly DevToolName[] {
  if (isUnset(value)) return DEV_MCP_DEFAULTS.tools;
  const listed: readonly unknown[] = Array.isArray(value) ? value : [];
  const known = DEV_TOOL_NAMES.filter((name) => listed.includes(name));
  if (!known.length || known.length !== listed.length) {
    throw new Error(
      `${DEV_MCP_MODULE_ID}: tools must list one or more of ${DEV_TOOL_NAMES.join(", ")}, not ${String(value)}.`,
    );
  }
  return known;
}

function booleanOf(value: unknown, fallback: boolean): boolean {
  return typeof value === "boolean" ? value : fallback;
}

function resolveExtension(answers: DevMcpAnswers): DevMcpExtension | undefined {
  const file = extensionFile(DEV_MCP_EXTENSION, answers);
  if (file === undefined) return undefined;
  const exported = extensionExport(
    DEV_MCP_EXTENSION,
    answers,
    DEV_MCP_DEFAULTS.extensionExport,
  );
  return { file, exported };
}

/** The answers resolved; `database` says whether the db module is applied. */
export function resolveDevMcp(
  answers: DeepReadonly<DevMcpAnswers>,
  database: boolean,
): DevMcpPlan {
  return {
    path: text(answers, "path"),
    enableEnv: text(answers, "enableEnv"),
    tools: toolsOf(answers.tools),
    loopbackOnly: booleanOf(
      answers.loopbackOnly,
      DEV_MCP_DEFAULTS.loopbackOnly,
    ),
    allowedHosts: listOf(text(answers, "allowedHosts")),
    logCapacity: integer(answers, "logCapacity"),
    requestCapacity: integer(answers, "requestCapacity"),
    queryMaxRows: integer(answers, "queryMaxRows"),
    queryTimeoutMs: integer(answers, "queryTimeoutMs"),
    typecheckScript: text(answers, "typecheckScript"),
    typecheckDirs: listOf(text(answers, "typecheckDirs")),
    typecheckTimeoutMs:
      integer(answers, "typecheckTimeoutSeconds") * MS_PER_SECOND,
    extension: resolveExtension({ ...answers }),
    database,
  };
}

export function isDbApplied(manifest: DeepReadonly<Manifest>): boolean {
  return DB_MODULE_ID in manifest.modules;
}

/** The plan the manifest records, or undefined while the module is not applied or its answers no longer resolve. */
export function recordedDevMcp(
  manifest: DeepReadonly<Manifest>,
): DevMcpPlan | undefined {
  const answers = manifest.modules[DEV_MCP_MODULE_ID]?.answers;
  if (answers === undefined) return undefined;
  try {
    return resolveDevMcp(answers, isDbApplied(manifest));
  } catch {
    return undefined;
  }
}
