import { BACKEND_DIR } from "../paths";

/** The generated lib the routes barrel mounts, and the plugin it exports. */
export const DEV_MCP_LIB_FILE = {
  file: "dev-mcp",
  exported: "devMcpRoutes",
} as const;

export const DEV_MCP_LIB_DIR = `${BACKEND_DIR}/src/lib`;
export const DEV_MCP_LIB_PATH = `${DEV_MCP_LIB_DIR}/${DEV_MCP_LIB_FILE.file}.ts`;

const PATH_SEPARATOR = "/";
const PARENT = "..";

/** From the lib's directory back to the project root (`../../../..` for apps/backend/src/lib). */
export const ROOT_FROM_LIB = DEV_MCP_LIB_DIR.split(PATH_SEPARATOR)
  .map(() => PARENT)
  .join(PATH_SEPARATOR);

/** The project root, as a project-relative directory. */
export const PROJECT_ROOT_DIR = ".";

/** Where `typecheck` looks for the script by default: the root (turbo), then the backend. */
export const DEFAULT_TYPECHECK_DIRS = [PROJECT_ROOT_DIR, BACKEND_DIR] as const;

/**
 * What turns the endpoint on: the variable holding `enabledValue`. Unset
 * serves nothing, so a deploy that never sets it stays closed; nothing
 * reads NODE_ENV, which a deployed backend need not set.
 */
export const DEV_MCP_GATE = { enabledValue: "true" } as const;
