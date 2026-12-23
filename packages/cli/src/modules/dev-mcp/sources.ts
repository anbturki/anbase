import { SEEDED_HEADER } from "../extension";
import { ANBASE_DB_PACKAGE, sharedConfigSpecifier } from "../paths";
import type { RoutesFile } from "../routes-barrel";
import type { DevMcpExtension, DevMcpPlan } from "./answers";
import { arrayLiteral, type ImportLine, quoted, sortedImports } from "./layout";
import {
  DEV_MCP_GATE,
  DEV_MCP_LIB_DIR,
  DEV_MCP_LIB_FILE,
  ROOT_FROM_LIB,
} from "./paths";

export const DEV_MCP_PACKAGE = "@anbase/mcp";
const DEV = `${DEV_MCP_PACKAGE}/dev`;
const DEV_ELYSIA = `${DEV_MCP_PACKAGE}/dev-elysia`;
const HTTP = `${DEV_MCP_PACKAGE}/http`;

export const DEV_MCP_MOUNT: RoutesFile = {
  ...DEV_MCP_LIB_FILE,
  dir: DEV_MCP_LIB_DIR,
};

const LOGGER_NAME = "dev-mcp";
const SERVER_VERSION = "0.0.0";
const SERVER_SUFFIX = "-dev";
// The dev endpoint's own database connection: one, so session state a query
// leaves behind stays on it.
const DEV_CONNECTIONS = 1;

export function devMcpExtensionPath(extension: DevMcpExtension): string {
  return `${DEV_MCP_LIB_DIR}/${extension.file}.ts`;
}

function devNames(plan: DevMcpPlan): string[] {
  const names = [
    "createRequestRecorder",
    "type DevToolOptions",
    "type DevToolSources",
    "devTools",
    "packageScriptRunner",
    "type RequestRecorderOptions",
  ];
  if (plan.database)
    names.push("type DevDatabase", "POSTGRES_JS_ONE_STATEMENT");
  if (!plan.allowedHosts.length) names.push("DEV_MCP_ENDPOINT_DEFAULTS");
  return names;
}

function imports(plan: DevMcpPlan, scope: string): string {
  const lines: ImportLine[] = [
    {
      names: ["createLogger", "createLogRing", "type LogRingOptions"],
      from: "@anbase/logger",
    },
    { names: devNames(plan), from: DEV },
    {
      names: [
        "createDevMcpElysia",
        "type DevMcpElysia",
        "type DevMcpElysiaOptions",
      ],
      from: DEV_ELYSIA,
    },
    {
      names: ["createMcpEndpoint", "type McpServerInfo", "type McpTool"],
      from: HTTP,
    },
    { names: ["config"], from: sharedConfigSpecifier(scope) },
    { names: ["fileURLToPath"], from: "node:url" },
  ];
  if (plan.database) {
    lines.push({
      names: ["createLazySingleton", "createPostgresDb"],
      from: ANBASE_DB_PACKAGE,
    });
  }
  if (plan.extension) {
    lines.push({
      names: [plan.extension.exported],
      from: `./${plan.extension.file}`,
    });
  }
  return sortedImports(lines);
}

const DATABASE_SOURCE = `
function databaseUrl(): string {
  const url = config.database.url;
  if (url === undefined) {
    throw new Error("DATABASE_URL is not set, so the database tools have no database.");
  }
  return url;
}

// A connection of its own, not the app's pool: session state a query leaves
// behind (an advisory lock) never reaches a request.
const devConnection = createLazySingleton(() =>
  createPostgresDb({ url: databaseUrl(), schema: {}, options: { max: ${DEV_CONNECTIONS} } }),
);

// One statement per message; query_db makes the transaction read only, runs
// as a role that reads tables only, and rolls it back.
const devDatabase: DevDatabase = {
  transaction: (work) =>
    devConnection.queryClient.begin((tx) =>
      work((text) => tx.unsafe(text, [], POSTGRES_JS_ONE_STATEMENT)),
    ),
};
`;

function allowedHostsSource(plan: DevMcpPlan): string {
  if (!plan.allowedHosts.length) {
    return "allowedHosts: DEV_MCP_ENDPOINT_DEFAULTS.allowedHosts,";
  }
  return arrayLiteral("allowedHosts: ", quoted(plan.allowedHosts), 2);
}

function typecheckDirsSource(plan: DevMcpPlan): string {
  const calls = plan.typecheckDirs.map(
    (dir) => `projectDir(${JSON.stringify(dir)})`,
  );
  return arrayLiteral("dirs: ", calls, 3);
}

/** The keys of the generated `DevMcpApp` interface the generated code spreads. */
const APP_KEYS = [
  "sources",
  "options",
  "elysia",
  "recorder",
  "logRing",
  "info",
] as const;
type AppKey = (typeof APP_KEYS)[number];

/** `...<extension>.<key>,` on its own line at `depth`, or nothing without an extension file. */
function extensionSpread(plan: DevMcpPlan, key: AppKey, depth: number): string {
  if (!plan.extension) return "";
  return `\n${"  ".repeat(depth)}...${plan.extension.exported}.${key},`;
}

function logRingSource(plan: DevMcpPlan): string {
  const capacity = `capacity: ${plan.logCapacity}`;
  if (!plan.extension)
    return `const logRing: LogRingOptions = { ${capacity} };`;
  return `const logRing: LogRingOptions = {\n  ${capacity},${extensionSpread(plan, "logRing", 1)}\n};`;
}

function extensionTools(plan: DevMcpPlan): string {
  return plan.extension ? `, ...(${plan.extension.exported}.tools ?? [])` : "";
}

function allowClientSource(plan: DevMcpPlan): string {
  return plan.loopbackOnly ? "" : "\n    allowClient: () => true,";
}

/** apps/backend/src/lib/dev-mcp.ts: the dev MCP endpoint, mounted on the routes barrel, off unless the gate variable is set. */
export function devMcpLibSource(
  plan: DevMcpPlan,
  scope: string,
  appName: string,
): string {
  const database = plan.database ? "\n    database: devDatabase," : "";
  return `${imports(plan, scope)}

// Mounted, and recording, only where ${plan.enableEnv} is "${DEV_MCP_GATE.enabledValue}" (.env.example sets it
// for local runs), read when the backend starts: a deploy that does not set it
// serves and records nothing.
export const devMcpEnabled = process.env.${plan.enableEnv} === "${DEV_MCP_GATE.enabledValue}";

/** Who every dev MCP request acts for: a client on this machine, with no credentials. */
export interface DevMcpCaller {
  readonly local: true;
}

/** What the extension file adds, each winning over the generated value. */
export interface DevMcpApp {
  readonly sources?: DevToolSources;
  readonly options?: DevToolOptions;
  readonly tools?: readonly McpTool<DevMcpCaller>[];
  /** allowClient, onRefused, recordPath; the path is the dev-mcp.path answer and the recorder is \`recorder\` below. */
  readonly elysia?: Omit<DevMcpElysiaOptions, "path" | "recorder">;
  readonly recorder?: RequestRecorderOptions;
  readonly logRing?: LogRingOptions;
  readonly info?: Partial<McpServerInfo>;
}

${logRingSource(plan)}
const logs = devMcpEnabled ? createLogRing(logRing) : undefined;

/** Pass as createLogger's destination so recent_logs reads the lines; undefined (stdout, as before) while the endpoint is off. */
export const devLogDestination = logs?.destination;

const LOCAL_CALLER: DevMcpCaller = { local: true };
${plan.database ? DATABASE_SOURCE : ""}
function projectDir(relative: string): string {
  return fileURLToPath(new URL(\`${ROOT_FROM_LIB}/\${relative}/\`, import.meta.url));
}

function createDevMcpRoutes() {
  const recorder: RequestRecorderOptions = {
    capacity: ${plan.requestCapacity},${extensionSpread(plan, "recorder", 2)}
  };
  const dev = createDevMcpElysia({
    path: "${plan.path}",
    recorder: createRequestRecorder(recorder),${allowClientSource(plan)}${extensionSpread(plan, "elysia", 2)}
  });
  const sources: DevToolSources = {
    logs,
    requests: dev.requests,
    routes: dev.routes,${database}
    typecheck: packageScriptRunner({
      ${typecheckDirsSource(plan)}
      script: "${plan.typecheckScript}",
      timeoutMs: ${plan.typecheckTimeoutMs},
    }),${extensionSpread(plan, "sources", 2)}
  };
  const options: DevToolOptions = {
    ${arrayLiteral("tools: ", quoted(plan.tools), 2)}
    queryMaxRows: ${plan.queryMaxRows},
    queryTimeoutMs: ${plan.queryTimeoutMs},${extensionSpread(plan, "options", 2)}
  };
  const info: McpServerInfo = {
    name: "${appName}${SERVER_SUFFIX}",
    version: "${SERVER_VERSION}",${extensionSpread(plan, "info", 2)}
  };
  const endpoint = createMcpEndpoint<DevMcpCaller>({
    info,
    authenticate: () => LOCAL_CALLER,
    tools: () => [...devTools<DevMcpCaller>(sources, options)${extensionTools(plan)}],
    logger: createLogger({
      name: "${LOGGER_NAME}",
      level: config.log.level,
      destination: devLogDestination,
    }),
    ${allowedHostsSource(plan)}
  });
  return dev.plugin(endpoint);
}

const off: ReturnType<DevMcpElysia["plugin"]> = (app) => app;

/** Mounted on the routes barrel; changes nothing while the endpoint is off. */
export const ${DEV_MCP_LIB_FILE.exported} = devMcpEnabled ? createDevMcpRoutes() : off;
`;
}

/** The project-owned additions file, seeded once. */
export function devMcpExtensionSeed(extension: DevMcpExtension): string {
  return `${SEEDED_HEADER}
import type { DevMcpApp } from "./${DEV_MCP_LIB_FILE.file}";

// Read by ./${DEV_MCP_LIB_FILE.file} while the dev endpoint is on, each field winning
// over the generated value: sources, options (limits, refusedFunctions,
// readRole), tools of your own (built with mcpTool), elysia (allowClient,
// onRefused), recorder, logRing (maxLineLength) and info.
export const ${extension.exported}: DevMcpApp = {};
`;
}
