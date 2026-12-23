/** How a class stores its state: SQLite (Cloudflare's recommendation for new classes) or the key-value backend. */
export const DURABLE_OBJECT_STORAGE = { sqlite: "sqlite", kv: "kv" } as const;
export type DurableObjectStorage =
  (typeof DURABLE_OBJECT_STORAGE)[keyof typeof DURABLE_OBJECT_STORAGE];
export const DURABLE_OBJECT_STORAGE_VALUES: readonly DurableObjectStorage[] =
  Object.values(DURABLE_OBJECT_STORAGE);

/**
 * Who may open a route's WebSocket: a signed-in session, an MCP OAuth access
 * token, the project's own resolver (`custom`), or anyone.
 */
export const DURABLE_OBJECT_ROUTE_AUTH = {
  session: "session",
  mcpToken: "mcp-token",
  custom: "custom",
  none: "none",
} as const;
export type DurableObjectRouteAuth =
  (typeof DURABLE_OBJECT_ROUTE_AUTH)[keyof typeof DURABLE_OBJECT_ROUTE_AUTH];
export const DURABLE_OBJECT_ROUTE_AUTH_VALUES: readonly DurableObjectRouteAuth[] =
  Object.values(DURABLE_OBJECT_ROUTE_AUTH);

export interface DurableObjectRoute {
  readonly prefix: string;
  readonly auth: DurableObjectRouteAuth;
}

export interface DurableObjectSpec {
  readonly binding: string;
  readonly className: string;
  readonly storage: DurableObjectStorage;
  readonly hibernation: boolean;
  readonly route: DurableObjectRoute | undefined;
}

export const BINDINGS_TYPE = "WorkerBindings";

/** Names a class may not take: the generated and seeded files import or use each. */
export const RESERVED_DURABLE_OBJECT_NAMES: readonly string[] = [
  "DurableObject",
  "DurableObjectNamespace",
  BINDINGS_TYPE,
  "WebSocket",
  "WebSocketPair",
  "Request",
  "Response",
  "Promise",
  "ArrayBuffer",
  "Set",
  "Principal",
];
