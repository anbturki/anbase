import type { AnswerSpec } from "../../answers";
import {
  DIRECTORY_FORMAT,
  DIRECTORY_PATTERN,
  DURABLE_OBJECT_DEFAULTS,
  DURABLE_OBJECTS_FORMAT,
  DURABLE_OBJECTS_PATTERN,
  HIBERNATION_OPTION,
  NAME_MAX_LENGTH_LIMIT,
  ROUTE_AUTH_OPTION,
  ROUTE_SCOPES_FORMAT,
  ROUTE_SCOPES_PATTERN,
  ROUTES_FORMAT,
  ROUTES_PATTERN,
  STORAGE_OPTION,
} from "./durable-objects";

export const DURABLE_OBJECT_ANSWER_SPECS: Readonly<Record<string, AnswerSpec>> =
  {
    durableObjects: {
      kind: "text",
      pattern: DURABLE_OBJECTS_PATTERN,
      format: DURABLE_OBJECTS_FORMAT,
      description:
        "App Durable Objects on the backend Worker: <BINDING>=<Class>, comma-separated. Each gets a durable_objects binding at the top level and in every environment, a migration creating its class (appended, never rewritten), a DurableObjectNamespace<Class> field on WorkerBindings, a typed accessor in src/lib/object-stubs.ts and a class file seeded once in src/<durableObjectsDir>; dropping a class or moving its storage is refused, since that migration deletes or moves its data (default: none).",
      default: DURABLE_OBJECT_DEFAULTS.durableObjects,
    },
    durableObjectStorage: {
      kind: "text",
      pattern: STORAGE_OPTION.pattern,
      format: STORAGE_OPTION.format,
      description: `Each class's storage backend, fixed when its migration runs: sqlite (Cloudflare's recommendation, the only one on the Free plan) or kv (default: ${DURABLE_OBJECT_DEFAULTS.durableObjectStorage}).`,
      default: DURABLE_OBJECT_DEFAULTS.durableObjectStorage,
    },
    durableObjectRoutes: {
      kind: "text",
      pattern: ROUTES_PATTERN,
      format: ROUTES_FORMAT,
      description:
        "WebSocket routes: <BINDING>=<prefix> answers GET <prefix>/<name> with the named object's WebSocket, before Elysia, after durableObjectRouteAuth lets the caller through; a seeded class with a route accepts WebSockets (default: none).",
      default: DURABLE_OBJECT_DEFAULTS.durableObjectRoutes,
    },
    durableObjectRouteAuth: {
      kind: "text",
      pattern: ROUTE_AUTH_OPTION.pattern,
      format: ROUTE_AUTH_OPTION.format,
      description: `Who a route lets through: session (a better-auth session from the auth module, from the app's own origins only), mcp-token (an MCP OAuth access token, with auth.mcpOAuth), custom (the project's own resolvePrincipal in src/<durableObjectsDir>/principal.ts, seeded once to refuse everyone) or none (anyone); the object receives the principal and the name (default: ${DURABLE_OBJECT_DEFAULTS.durableObjectRouteAuth}).`,
      default: DURABLE_OBJECT_DEFAULTS.durableObjectRouteAuth,
    },
    durableObjectHibernation: {
      kind: "text",
      pattern: HIBERNATION_OPTION.pattern,
      format: HIBERNATION_OPTION.format,
      description: `Whether a routed class is seeded on the WebSocket Hibernation API, which bills no duration while its sockets are idle; false seeds the standard API, which keeps the object in memory while a socket is open. Only the seed follows it (default: ${DURABLE_OBJECT_DEFAULTS.durableObjectHibernation}).`,
      default: DURABLE_OBJECT_DEFAULTS.durableObjectHibernation,
    },
    durableObjectNameMaxLength: {
      kind: "integer",
      min: 1,
      max: NAME_MAX_LENGTH_LIMIT,
      description: `The longest object name a route answers for; a longer one gets 404 (default: ${DURABLE_OBJECT_DEFAULTS.durableObjectNameMaxLength}).`,
      default: DURABLE_OBJECT_DEFAULTS.durableObjectNameMaxLength,
    },
    durableObjectRouteScopes: {
      kind: "text",
      pattern: ROUTE_SCOPES_PATTERN,
      format: ROUTE_SCOPES_FORMAT,
      description:
        "The scopes an mcp-token route requires of the access token, each one of auth.mcpScopes; empty requires every scope auth.mcpScopes lists (default: empty).",
      default: DURABLE_OBJECT_DEFAULTS.durableObjectRouteScopes,
    },
    durableObjectsDir: {
      kind: "text",
      pattern: DIRECTORY_PATTERN,
      format: DIRECTORY_FORMAT,
      description: `The directory under src the class files are seeded in, one <class-name>.ts per class (default: ${DURABLE_OBJECT_DEFAULTS.durableObjectsDir}).`,
      default: DURABLE_OBJECT_DEFAULTS.durableObjectsDir,
    },
  };
