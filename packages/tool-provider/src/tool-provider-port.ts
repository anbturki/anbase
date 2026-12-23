/**
 * A catalog of self-describing tools plus an executor for them - the shape
 * shared by Composio, Nango, Paragon, Arcade, Klavis, and any first-party
 * "call this HTTP endpoint" adapter.
 */

/**
 * A tool call either runs on the adapter's own infrastructure against a
 * third party ("delegated" - the adapter holds the credential and makes the
 * call), or the adapter hands back a credential and the caller makes the
 * call itself ("credential"). Declaring `execute` over this closed set,
 * rather than assuming one mode, is what keeps a credential-returning
 * second adapter a pure add instead of an edit to this port's only verb.
 */
export const EXECUTION_MODES = ["delegated", "credential"] as const;
export type ExecutionMode = (typeof EXECUTION_MODES)[number];

/** A vendor grouping of tools. Optional: a first-party adapter may have none. */
export interface ToolProviderToolkit {
  key: string;
  displayName: string;
}

/** A tool's advertisement. `id` is the caller's own namespace, never the vendor's slug. */
export interface ToolProviderTool {
  id: string;
  toolkit?: string;
  name: string;
  description?: string;
  inputSchema: Record<string, unknown>;
  outputSchema?: Record<string, unknown>;
}

/** Which OAuth app (or equivalent auth setup) a connection authorizes against. */
export interface ToolProviderAuthConfig {
  id: string;
  toolkit: string;
}

export interface ToolProviderConnectRequest {
  authConfigId: string;
  redirectUrl?: string;
}

/**
 * `connectionHandle` is present when the adapter can hand one back
 * synchronously; some flows only resolve it once the end user completes the
 * hosted connect page.
 */
export interface ToolProviderConnectResult {
  url: string;
  connectionHandle?: string;
}

export interface ToolProviderExecuteRequest {
  toolId: string;
  /** Opaque, per-end-user reference. Optional: a credential-free tool needs none. */
  connectionHandle?: string;
  input: unknown;
}

/**
 * Shape depends on `executionMode`: under "delegated", `output` is the
 * third party's result; under "credential", it's the resolved credential
 * material for the caller to use.
 */
export interface ToolProviderExecuteResult {
  output: unknown;
}

export interface ToolProvider {
  readonly name: string;
  readonly executionMode: ExecutionMode;

  listToolkits(): Promise<ToolProviderToolkit[]>;
  listTools(toolkitKey?: string): Promise<ToolProviderTool[]>;
  getTool(toolId: string): Promise<ToolProviderTool | undefined>;

  getAuthConfig(
    authConfigId: string,
  ): Promise<ToolProviderAuthConfig | undefined>;
  startConnection(
    request: ToolProviderConnectRequest,
  ): Promise<ToolProviderConnectResult>;

  execute(
    request: ToolProviderExecuteRequest,
  ): Promise<ToolProviderExecuteResult>;
}
