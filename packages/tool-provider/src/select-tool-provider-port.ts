import {
  type ComposioToolProviderConfig,
  composioToolProvider,
} from "./adapters/composio";
import { extendToolProvider } from "./extend-tool-provider";
import type { ToolProviderExtensions } from "./extension-points";
import type { ToolProvider } from "./tool-provider-port";

export const TOOL_PROVIDERS = ["composio"] as const;

export type ToolProviderName = (typeof TOOL_PROVIDERS)[number];

export type ToolProviderConfig = {
  provider: "composio";
  config: ComposioToolProviderConfig;
};

function builtInProvider(config: ToolProviderConfig): ToolProvider {
  switch (config.provider) {
    case "composio":
      return composioToolProvider(config.config);
  }
}

/** The selected adapter, with `extensions` around it when given (see `extendToolProvider`). */
export function createToolProviderPort(
  config: ToolProviderConfig,
  extensions: ToolProviderExtensions = {},
): ToolProvider {
  return extendToolProvider(builtInProvider(config), extensions);
}
