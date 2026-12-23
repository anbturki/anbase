import { edenTreatyUnwrapAdapter } from "./adapters/eden-treaty";
import { passthroughUnwrapAdapter } from "./adapters/passthrough";
import type { ResponseUnwrapPort } from "./response-unwrap-port";

export const RESPONSE_UNWRAP_PROVIDERS = [
  "eden-treaty",
  "passthrough",
] as const;

export type ResponseUnwrapProvider = (typeof RESPONSE_UNWRAP_PROVIDERS)[number];

export function createResponseUnwrapPort(
  provider: ResponseUnwrapProvider,
): ResponseUnwrapPort {
  switch (provider) {
    case "eden-treaty":
      return edenTreatyUnwrapAdapter();
    case "passthrough":
      return passthroughUnwrapAdapter();
  }
}
