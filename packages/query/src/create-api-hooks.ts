import type { ResponseUnwrapPort } from "./response-unwrap-port";
import { createUseApiMutation } from "./use-api-mutation";
import { createUseApiQuery } from "./use-api-query";

export type ApiHooks = {
  useApiQuery: ReturnType<typeof createUseApiQuery>;
  useApiMutation: ReturnType<typeof createUseApiMutation>;
};

/**
 * Builds both hooks from one unwrap port, so they can't end up built from
 * two different ports - `createUseApiQuery(portA)` beside
 * `createUseApiMutation(portB)` typechecks on its own and would only surface
 * as mis-shaped responses at runtime. Keep `createUseApiQuery`/
 * `createUseApiMutation` for an app that genuinely talks to two backends
 * with different response shapes; this is the composition-root shortcut for
 * the (far more common) one-backend case.
 */
export function createApiHooks(unwrapPort: ResponseUnwrapPort): ApiHooks {
  return {
    useApiQuery: createUseApiQuery(unwrapPort),
    useApiMutation: createUseApiMutation(unwrapPort),
  };
}
