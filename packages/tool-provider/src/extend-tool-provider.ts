import {
  composeExtensions,
  type ExtendedOperation,
  isUnextended,
  runExtended,
} from "@anbase/extend";
import {
  TOOL_PROVIDER_HOOK_POINTS,
  TOOL_PROVIDER_OPERATION,
  TOOL_PROVIDER_OVERRIDE_POINTS,
  type ToolProviderExtensions,
  type ToolProviderHookContext,
  type ToolProviderHookSignatures,
  type ToolProviderOperation,
  type ToolProviderOverrideSignatures,
} from "./extension-points";
import type {
  ToolProvider,
  ToolProviderConnectRequest,
  ToolProviderConnectResult,
  ToolProviderExecuteRequest,
  ToolProviderExecuteResult,
} from "./tool-provider-port";

/**
 * `provider` with hooks, overrides and plugins around `execute` and
 * `startConnection`; the catalog reads pass straight through. With nothing
 * to add, returns `provider` itself.
 */
export function extendToolProvider(
  provider: ToolProvider,
  extensions: ToolProviderExtensions,
): ToolProvider {
  const composed = composeExtensions<
    ToolProviderHookSignatures,
    ToolProviderOverrideSignatures
  >(extensions, {
    hooks: TOOL_PROVIDER_HOOK_POINTS,
    overrides: TOOL_PROVIDER_OVERRIDE_POINTS,
  });
  const onError = composed.hooks("onError");
  const execute: ExtendedOperation<
    ToolProviderOperation,
    ToolProviderExecuteRequest,
    ToolProviderExecuteResult,
    ToolProviderHookContext
  > = {
    op: TOOL_PROVIDER_OPERATION.execute,
    before: composed.hooks("beforeExecute"),
    after: composed.hooks("afterExecute"),
    onError,
    overrides: composed.overrides("execute"),
  };
  const startConnection: ExtendedOperation<
    ToolProviderOperation,
    ToolProviderConnectRequest,
    ToolProviderConnectResult,
    ToolProviderHookContext
  > = {
    op: TOOL_PROVIDER_OPERATION.startConnection,
    before: composed.hooks("beforeStartConnection"),
    after: composed.hooks("afterStartConnection"),
    onError,
    overrides: composed.overrides("startConnection"),
  };
  if (isUnextended(execute) && isUnextended(startConnection)) return provider;
  const context: ToolProviderHookContext = {
    provider: provider.name,
    executionMode: provider.executionMode,
  };
  return {
    name: provider.name,
    executionMode: provider.executionMode,
    listToolkits: () => provider.listToolkits(),
    listTools: (toolkitKey) => provider.listTools(toolkitKey),
    getTool: (toolId) => provider.getTool(toolId),
    getAuthConfig: (authConfigId) => provider.getAuthConfig(authConfigId),
    startConnection: (request) =>
      runExtended(startConnection, request, context, (input) =>
        provider.startConnection(input),
      ),
    execute: (request) =>
      runExtended(execute, request, context, (input) =>
        provider.execute(input),
      ),
  };
}
