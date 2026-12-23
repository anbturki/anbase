import {
  type PosthogAnalyticsConfig,
  posthogAnalytics,
} from "./adapters/posthog";
import type { AnalyticsPort, AnalyticsProvider } from "./analytics-port";
import { extendAnalyticsPort } from "./extend-analytics-port";
import type { AnalyticsExtensions } from "./extension-points";

function builtInPort(
  provider: AnalyticsProvider,
  config: PosthogAnalyticsConfig,
): AnalyticsPort {
  switch (provider) {
    case "posthog":
      return posthogAnalytics(config);
  }
}

/** The selected adapter, with `extensions` around it when given (see `extendAnalyticsPort`). */
export function createAnalyticsPort(
  provider: AnalyticsProvider,
  config: PosthogAnalyticsConfig,
  extensions: AnalyticsExtensions = {},
): AnalyticsPort {
  return extendAnalyticsPort(builtInPort(provider, config), extensions);
}
