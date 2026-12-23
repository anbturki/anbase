import {
  REQUEST_ID_HEADER,
  type ResolveRequestIdOptions,
  resolveRequestId,
} from "@anbase/logger";
import { Elysia } from "elysia";
import { contextOf, trackRequest } from "./request-context";
import { seedOf } from "./seed";

/**
 * Tracks on `onRequest`, which runs for every request including one that
 * matches no route; `derive` would silently skip that case, leaving a 404
 * with no request id on its header or in its error body.
 */
export function createRequestIdPlugin(options: ResolveRequestIdOptions = {}) {
  const seed = options.generate ? seedOf(options.generate) : undefined;
  return new Elysia({ name: "anbase-request-id", seed })
    .onRequest(({ request, set }) => {
      const requestId = resolveRequestId(
        request.headers.get(REQUEST_ID_HEADER),
        options,
      );
      set.headers[REQUEST_ID_HEADER] = requestId;
      trackRequest(request, requestId);
    })
    .derive({ as: "global" }, ({ request }) => ({
      requestId:
        contextOf(request)?.requestId ?? resolveRequestId(null, options),
    }));
}

export const requestIdPlugin = createRequestIdPlugin();
