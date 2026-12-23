import {
  Composio,
  ComposioAuthConfigNotFoundError,
  ComposioToolNotFoundError,
} from "@composio/core";
import type {
  ToolProvider,
  ToolProviderConnectRequest,
  ToolProviderConnectResult,
  ToolProviderExecuteRequest,
  ToolProviderExecuteResult,
  ToolProviderTool,
  ToolProviderToolkit,
} from "../tool-provider-port";
import type {
  ComposioClientPort,
  RawComposioTool,
  RawComposioToolkit,
} from "./composio-client-port";
import {
  ComposioConnectionLinkError,
  ComposioListFilterRequiredError,
  ComposioToolRunFailedError,
} from "./composio-errors";

export type {
  ComposioClientPort,
  RawComposioTool,
  RawComposioToolkit,
} from "./composio-client-port";
export {
  ComposioConnectionLinkError,
  ComposioListFilterRequiredError,
  ComposioToolRunFailedError,
} from "./composio-errors";

export interface ComposioToolProviderConfig {
  apiKey: string;
  baseUrl?: string;
  /** Toolkit slug -> pinned version. A toolkit not listed here still executes (`dangerouslySkipVersionCheck`), just unpinned. */
  toolkitVersions?: Record<string, string>;
}

/**
 * The port carries no separate caller-identity field of its own - only a
 * `connectionHandle` - so this adapter passes a fixed Composio `userId` and
 * lets the connection handle (Composio's connected-account id) be the only
 * per-caller distinction that actually reaches Composio's API.
 */
const COMPOSIO_USER_ID_PLACEHOLDER = "default";

function toToolkit(toolkit: RawComposioToolkit): ToolProviderToolkit {
  return { key: toolkit.slug, displayName: toolkit.name };
}

/**
 * Composio's tool slug *is* the id this adapter hands back - it's already a
 * stable, caller-facing, globally-namespaced identifier (`GITHUB_CREATE_ISSUE`),
 * so there is no separate internal id/slug table to maintain.
 */
function toTool(tool: RawComposioTool): ToolProviderTool {
  return {
    id: tool.slug,
    toolkit: tool.toolkit?.slug,
    name: tool.name,
    description: tool.description,
    inputSchema: tool.inputParameters ?? {},
    outputSchema: tool.outputParameters,
  };
}

function toLinkOptions(
  redirectUrl: string | undefined,
): { callbackUrl: string } | undefined {
  return redirectUrl ? { callbackUrl: redirectUrl } : undefined;
}

function toExecuteBody(
  request: ToolProviderExecuteRequest,
): Record<string, unknown> {
  return {
    userId: COMPOSIO_USER_ID_PLACEHOLDER,
    connectedAccountId: request.connectionHandle,
    arguments: request.input,
    // Toolkit-version resolution happens once, at client construction, via
    // ComposioToolProviderConfig.toolkitVersions - this only prevents a hard
    // failure on a toolkit that config didn't pin, it doesn't override one
    // that config did.
    dangerouslySkipVersionCheck: true,
  };
}

async function listToolkits(
  client: ComposioClientPort,
): Promise<ToolProviderToolkit[]> {
  const toolkits = await client.toolkits.get({});
  return toolkits.map(toToolkit);
}

async function listTools(
  client: ComposioClientPort,
  toolkitKey: string | undefined,
): Promise<ToolProviderTool[]> {
  if (!toolkitKey) throw new ComposioListFilterRequiredError();

  const tools = await client.tools.getRawComposioTools({
    toolkits: [toolkitKey],
  });
  return tools.map(toTool);
}

async function getTool(
  client: ComposioClientPort,
  toolId: string,
): Promise<ToolProviderTool | undefined> {
  try {
    return toTool(await client.tools.getRawComposioToolBySlug(toolId));
  } catch (error) {
    if (error instanceof ComposioToolNotFoundError) return undefined;
    throw error;
  }
}

async function getAuthConfig(client: ComposioClientPort, authConfigId: string) {
  try {
    const authConfig = await client.authConfigs.get(authConfigId);
    return { id: authConfig.id, toolkit: authConfig.toolkit.slug };
  } catch (error) {
    if (error instanceof ComposioAuthConfigNotFoundError) return undefined;
    throw error;
  }
}

async function startConnection(
  client: ComposioClientPort,
  request: ToolProviderConnectRequest,
): Promise<ToolProviderConnectResult> {
  const connection = await client.connectedAccounts.link(
    COMPOSIO_USER_ID_PLACEHOLDER,
    request.authConfigId,
    toLinkOptions(request.redirectUrl),
  );
  if (!connection.redirectUrl) {
    throw new ComposioConnectionLinkError(connection.id);
  }
  return { url: connection.redirectUrl, connectionHandle: connection.id };
}

async function execute(
  client: ComposioClientPort,
  request: ToolProviderExecuteRequest,
): Promise<ToolProviderExecuteResult> {
  const response = await client.tools.execute(
    request.toolId,
    toExecuteBody(request),
  );
  if (!response.successful) {
    throw new ComposioToolRunFailedError(request.toolId, response.error);
  }
  return { output: response.data };
}

export function composioToolProviderFromClient(
  client: ComposioClientPort,
): ToolProvider {
  return {
    name: "composio",
    executionMode: "delegated",
    listToolkits: () => listToolkits(client),
    listTools: (toolkitKey) => listTools(client, toolkitKey),
    getTool: (toolId) => getTool(client, toolId),
    getAuthConfig: (authConfigId) => getAuthConfig(client, authConfigId),
    startConnection: (request) => startConnection(client, request),
    execute: (request) => execute(client, request),
  };
}

export function composioToolProvider(
  config: ComposioToolProviderConfig,
): ToolProvider {
  const client = new Composio({
    apiKey: config.apiKey,
    baseURL: config.baseUrl,
    toolkitVersions: config.toolkitVersions,
  });
  return composioToolProviderFromClient(client);
}
