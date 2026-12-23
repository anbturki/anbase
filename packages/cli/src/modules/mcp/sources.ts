import { API_KEY_VERIFIER_FILE } from "../auth/api-key-verifier-source";
import { AUTH_CONFIG_FILE } from "../auth/files";
import { MCP_AUTH_FILE } from "../auth/mcp-auth-source";
import { MCP_GUARD_FILE } from "../auth/mcp-resource-source";
import { SEEDED_HEADER } from "../extension";
import {
  BACKEND_DIR,
  BACKEND_ROUTES_DIR,
  sharedConfigSpecifier,
} from "../paths";
import { mountRoutes, unmountRoutes } from "../routes-barrel";
import { MCP_AUTH_MODE, type McpAuthMode, type McpPlan } from "./answers";
import { MCP_ROUTE_FILE } from "./files";

export { MCP_ROUTE_FILE } from "./files";

export const MCP_PACKAGE = "@anbase/mcp";
const MCP_HTTP = `${MCP_PACKAGE}/http`;
const MCP_ELYSIA = `${MCP_PACKAGE}/elysia`;

/** The generated endpoint, and the routes file the backend's barrel mounts. */
export const MCP_LIB_FILE = { file: "mcp", exported: "mcpEndpoint" } as const;
export const MCP_LIB_PATH = `${BACKEND_DIR}/src/lib/${MCP_LIB_FILE.file}.ts`;
export const MCP_ROUTE_PATH = `${BACKEND_ROUTES_DIR}/${MCP_ROUTE_FILE.file}.ts`;

/** The project-owned files in src/<dir>, and what each exports. */
export const MCP_SEEDS = {
  tools: { file: "tools", exported: "mcpApp" },
  authenticate: { file: "authenticate", exported: "authenticate" },
} as const;

const CALLER_TYPE = "McpCaller";
const APP_TYPE = "McpApp";
const LOGGER_NAME = "mcp";
const SEED_SERVER_VERSION = "0.0.0";

export function seedPath(dir: string, file: string): string {
  return `${BACKEND_DIR}/src/${dir}/${file}.ts`;
}

interface AuthSource {
  imports: readonly string[];
  /** Names this mode adds to the @anbase/mcp/http import. */
  httpNames?: readonly string[];
  body: string;
}

function stringList(values: readonly string[]): string {
  return `[${values.map((value) => `"${value}"`).join(", ")}]`;
}

// The guard's refusal code goes to the client as the error code, next to
// the RFC 9728 challenge an MCP client follows to sign in.
const REFUSAL_MESSAGE = "The credentials were refused.";

const REFUSAL = `  return refusalResponse({
    status: result.status,
    code: result.refusal,
    message: "${REFUSAL_MESSAGE}",
    wwwAuthenticate: result.wwwAuthenticate,
  });`;

const REFUSAL_NAME = "refusalResponse";

function customAuth(plan: McpPlan): AuthSource {
  const { file, exported } = MCP_SEEDS.authenticate;
  return {
    imports: [
      `import { ${exported}, type ${CALLER_TYPE} } from "../${plan.dir}/${file}";`,
    ],
    body: `export type { ${CALLER_TYPE} };`,
  };
}

function sessionAuth(): AuthSource {
  const { file, exported } = AUTH_CONFIG_FILE;
  return {
    imports: [`import { ${exported} } from "./${file}";`],
    body: `export type ${CALLER_TYPE} = NonNullable<Awaited<ReturnType<typeof ${exported}.api.getSession>>>;

function authenticate(request: Request): Promise<${CALLER_TYPE} | null> {
  return ${exported}.api.getSession({ headers: request.headers });
}`,
  };
}

function tokenAuth(plan: McpPlan): AuthSource {
  return {
    imports: [
      `import type { AccessTokenPrincipal } from "@anbase/auth";`,
      `import { ${MCP_GUARD_FILE.exported} } from "./${MCP_GUARD_FILE.file}";`,
    ],
    body: `export type ${CALLER_TYPE} = AccessTokenPrincipal;

const REQUIRED_SCOPES: readonly string[] = ${stringList(plan.scopes)};

async function authenticate(request: Request): Promise<${CALLER_TYPE} | Response> {
  const result = await ${MCP_GUARD_FILE.exported}.authenticate(request, { scopes: REQUIRED_SCOPES });
  if (result.ok) return result.principal;
${REFUSAL}
}`,
    httpNames: [REFUSAL_NAME],
  };
}

function tokenOrKeyAuth(plan: McpPlan): AuthSource {
  return {
    imports: [
      `import { ${API_KEY_VERIFIER_FILE.exported} } from "./${API_KEY_VERIFIER_FILE.file}";`,
      `import { ${MCP_AUTH_FILE.exported}, type McpPrincipal } from "./${MCP_AUTH_FILE.file}";`,
    ],
    body: `export type ${CALLER_TYPE} = McpPrincipal;

const REQUIRED_SCOPES: readonly string[] = ${stringList(plan.scopes)};

const mcpAuth = ${MCP_AUTH_FILE.exported}({ apiKeys: ${API_KEY_VERIFIER_FILE.exported}(logger) });

async function authenticate(request: Request): Promise<${CALLER_TYPE} | Response> {
  const result = await mcpAuth.authenticate(request, { scopes: REQUIRED_SCOPES });
  if (result.ok) return result.principal;
${REFUSAL}
}`,
    httpNames: [REFUSAL_NAME],
  };
}

function authSource(plan: McpPlan): AuthSource {
  const modes: Record<McpAuthMode, () => AuthSource> = {
    [MCP_AUTH_MODE.custom]: () => customAuth(plan),
    [MCP_AUTH_MODE.session]: sessionAuth,
    [MCP_AUTH_MODE["mcp-token"]]: () => tokenAuth(plan),
    [MCP_AUTH_MODE["mcp-auth"]]: () => tokenOrKeyAuth(plan),
  };
  return modes[plan.auth]();
}

// Imports in the order the project's biome sorts them: packages, then
// relative paths, each by specifier.
function sortedImports(lines: readonly string[]): string {
  const specifier = (line: string) => /from "([^"]+)"/.exec(line)?.[1] ?? "";
  const relative = (line: string) => specifier(line).startsWith(".");
  const bySpecifier = (a: string, b: string) =>
    specifier(a) < specifier(b) ? -1 : 1;
  const packages = lines.filter((line) => !relative(line)).sort(bySpecifier);
  const local = lines.filter(relative).sort(bySpecifier);
  return [...packages, ...local].join("\n");
}

/** apps/backend/src/lib/mcp.ts: the endpoint the routes file mounts. */
export function mcpLibSource(plan: McpPlan, scope: string): string {
  const auth = authSource(plan);
  const { file, exported } = MCP_SEEDS.tools;
  const imports = sortedImports([
    `import { createLogger } from "@anbase/logger";`,
    `import { ${["createMcpEndpoint", "type McpEndpointConfig", ...(auth.httpNames ?? [])].join(", ")} } from "${MCP_HTTP}";`,
    `import { config } from "${sharedConfigSpecifier(scope)}";`,
    `import { ${exported} } from "../${plan.dir}/${file}";`,
    ...auth.imports,
  ]);
  return `${imports}

const logger = createLogger({ name: "${LOGGER_NAME}", level: config.log.level });

${auth.body}

/** What src/${plan.dir}/${file}.ts sets: the server's name and each caller's tools, plus any endpoint option, which wins over the generated ones. */
export type ${APP_TYPE} = Pick<McpEndpointConfig<${CALLER_TYPE}>, "info" | "tools"> &
  Partial<Omit<McpEndpointConfig<${CALLER_TYPE}>, "info" | "tools">>;

export const ${MCP_LIB_FILE.exported} = createMcpEndpoint<${CALLER_TYPE}>({
  authenticate,
  logger,
  maxResultBytes: ${plan.maxResultBytes},
  legacy: "${plan.legacy}",
  allowedOriginHosts: ${stringList(plan.allowedOriginHosts)},
  allowedHosts: ${stringList(plan.allowedHosts)},
  ...${exported},
});
`;
}

/** apps/backend/src/routes/mcp.ts: the Elysia plugin answering on the plan's path. */
export function mcpRouteSource(plan: McpPlan): string {
  return `import { mcpElysiaPlugin } from "${MCP_ELYSIA}";
import { ${MCP_LIB_FILE.exported} } from "../lib/${MCP_LIB_FILE.file}";

export const ${MCP_ROUTE_FILE.exported} = mcpElysiaPlugin(${MCP_LIB_FILE.exported}, { path: "${plan.path}" });
`;
}

const MOUNTED_PATH = /mcpElysiaPlugin\(\w+, \{ path: "([^"]+)" \}\)/;

/** The path a routes file mounts the endpoint on, when it still names one the generated way. */
export function mountedPath(source: string): string | undefined {
  return MOUNTED_PATH.exec(source)?.[1];
}

/** src/<dir>/tools.ts, seeded once: the project's server info and tools. */
export function mcpToolsSeed(appName: string): string {
  return `${SEEDED_HEADER}
import type { ${APP_TYPE} } from "../lib/${MCP_LIB_FILE.file}";

// Build each tool with mcpTool from "${MCP_HTTP}" and return the ones this caller may use.
export const ${MCP_SEEDS.tools.exported} = {
  info: { name: "${appName}", version: "${SEED_SERVER_VERSION}" },
  tools: () => [],
} satisfies ${APP_TYPE};
`;
}

/** src/<dir>/authenticate.ts, seeded once with auth=custom: refuses everyone until the project writes it. */
export function mcpAuthenticateSeed(): string {
  return `${SEEDED_HEADER}
import type { McpAuthenticate } from "${MCP_HTTP}";

/** Who an MCP request acts for. */
export interface ${CALLER_TYPE} {
  readonly id: string;
}

// Return the caller, null to answer 401, or a Response to answer with as it is.
// Until you write it, every request is refused.
export const ${MCP_SEEDS.authenticate.exported}: McpAuthenticate<${CALLER_TYPE}> = () => null;
`;
}

/** Mounts the MCP routes on the routes barrel; null when the barrel no longer has the generated shape. */
export function mountMcpRoutes(source: string): string | null {
  return mountRoutes(source, MCP_ROUTE_FILE);
}

/** Takes the mount back out; null when the barrel no longer has the generated shape. */
export function unmountMcpRoutes(source: string): string | null {
  return unmountRoutes(source, MCP_ROUTE_FILE);
}
