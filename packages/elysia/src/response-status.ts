import type { Context } from "elysia";

type SetStatus = Context["set"]["status"];

// A handler that returns its own Response (an auth library's handler, a
// proxied upstream) carries the real status on it; Elysia leaves `set.status`
// at 200 in that case.
export function responseStatus(
  set: { status?: SetStatus },
  responseValue: unknown,
): SetStatus {
  if (responseValue instanceof Response) return responseValue.status;
  return set.status;
}
