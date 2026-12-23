import { ForbiddenError, UnauthenticatedError } from "@anbase/errors";

/** The stable codes `anbaseSessionGuardErrors` answers with, one per refusal. */
export const SESSION_GUARD_ERROR_CODES = [
  "unauthenticated",
  "scope_required",
  "permission_denied",
] as const;

export type SessionGuardErrorCode = (typeof SESSION_GUARD_ERROR_CODES)[number];

export const SESSION_GUARD_ERROR_CODE = {
  unauthenticated: "unauthenticated",
  scopeRequired: "scope_required",
  permissionDenied: "permission_denied",
} as const satisfies Record<string, SessionGuardErrorCode>;

/**
 * What `sessionGuard` throws for each refusal. A port, as `RateLimitErrorPort`
 * is: a service with its own error base class maps each refusal to it instead
 * of adopting `@anbase/errors`.
 */
export interface SessionGuardErrorPort {
  /** No principal: the request carries no valid session or credential. */
  unauthenticated(): Error;
  /** The route needs a scope (an active account, team, project) and the principal has none. */
  scopeRequired(): Error;
  /** `authorize` refused one of the route's permissions. */
  forbidden(permission: string): Error;
}

export const anbaseSessionGuardErrors: SessionGuardErrorPort = {
  unauthenticated: () =>
    new UnauthenticatedError(
      "Sign in to continue.",
      undefined,
      SESSION_GUARD_ERROR_CODE.unauthenticated,
    ),
  scopeRequired: () =>
    new ForbiddenError(
      "Choose an active scope before making this request.",
      undefined,
      SESSION_GUARD_ERROR_CODE.scopeRequired,
    ),
  forbidden: (permission) =>
    new ForbiddenError(
      "You do not have permission to do this.",
      { permission },
      SESSION_GUARD_ERROR_CODE.permissionDenied,
    ),
};
