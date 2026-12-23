import { Elysia } from "elysia";
import { seedOf } from "./seed";
import {
  anbaseSessionGuardErrors,
  type SessionGuardErrorPort,
} from "./session-guard-errors";

type MaybePromise<T> = T | Promise<T>;

/**
 * Reads who a request acts for, or `null`/`undefined` when it carries no valid
 * session or credential. The guard's port: a better-auth `getSession`, an API
 * key verifier, an OAuth access-token check and a test stub are all adapters.
 * A thrown error is not a refusal: it reaches the error handler as a 500, so
 * an outage of the session store never lets a request through.
 */
export type ResolvePrincipal<Principal> = (
  request: Request,
) => MaybePromise<Principal | null | undefined>;

/** The principal's active scope (account, team, project), or nothing when it has none. */
export type ScopeOf<Principal> = (
  principal: Principal,
) => string | null | undefined;

export interface PermissionCheck<Principal> {
  readonly principal: Principal;
  readonly permission: string;
  readonly scopeId: string | null;
  readonly request: Request;
}

/** Decides one permission for one request; false refuses with `errors.forbidden`. */
export type Authorize<Principal> = (
  check: PermissionCheck<Principal>,
) => MaybePromise<boolean>;

/** A route's option: `true` for any signed-in principal, or the extra checks it needs. */
export interface SessionRequirement {
  /** Refuse a principal whose `scopeOf` is empty. Needs the guard's `scopeOf`. */
  readonly scope?: boolean;
  /** Every one must pass `authorize`, in order. Needs the guard's `authorize`. */
  readonly permissions?: readonly string[];
}

export type SessionRouteOption = true | SessionRequirement;

export const DEFAULT_SESSION_GUARD = {
  name: "session",
  contextKeys: { principal: "principal", scopeId: "scopeId" },
} as const;

type DefaultContextKeys = typeof DEFAULT_SESSION_GUARD.contextKeys;
type DefaultPrincipalKey = DefaultContextKeys["principal"];
type DefaultScopeKey = DefaultContextKeys["scopeId"];

/** The handler context keys a guard writes; two guards on one route need distinct keys. */
export interface SessionContextKeys<
  PrincipalKey extends string = DefaultPrincipalKey,
  ScopeKey extends string = DefaultScopeKey,
> {
  readonly principal?: PrincipalKey;
  readonly scopeId?: ScopeKey;
}

export interface SessionGuardOptions<
  Principal,
  PrincipalKey extends string = DefaultPrincipalKey,
  ScopeKey extends string = DefaultScopeKey,
> {
  readonly scopeOf?: ScopeOf<Principal>;
  readonly authorize?: Authorize<Principal>;
  readonly errors?: SessionGuardErrorPort;
  readonly contextKeys?: SessionContextKeys<PrincipalKey, ScopeKey>;
}

/**
 * What a guarded handler reads from its context: the principal, and
 * `scopeOf(principal)` (null without `scopeOf` or when the principal has
 * none). A type alias, not an interface: Elysia's resolve handler must return
 * a `Record<string, unknown>`, which an interface never satisfies.
 */
export type SessionContext<
  Principal,
  PrincipalKey extends string = DefaultPrincipalKey,
  ScopeKey extends string = DefaultScopeKey,
> = { readonly [Key in PrincipalKey]: Principal } & {
  readonly [Key in ScopeKey]: string | null;
};

/** Thrown when a route asks for a check the guard was built without: a startup error, never a request one. */
export class SessionGuardConfigError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "SessionGuardConfigError";
  }
}

function requirementOf(option: SessionRouteOption): SessionRequirement {
  return option === true ? {} : option;
}

type GuardChecks<Principal> = Pick<
  SessionGuardOptions<Principal>,
  "scopeOf" | "authorize"
>;

function checkedRequirement<Principal>(
  name: string,
  requirement: SessionRequirement,
  options: GuardChecks<Principal>,
): readonly string[] {
  if (requirement.scope === true && options.scopeOf === undefined) {
    throw new SessionGuardConfigError(
      `sessionGuard "${name}": a route asks for { scope: true }, but the guard was built without scopeOf.`,
    );
  }
  const permissions = requirement.permissions ?? [];
  if (permissions.length && options.authorize === undefined) {
    throw new SessionGuardConfigError(
      `sessionGuard "${name}": a route asks for permissions, but the guard was built without authorize.`,
    );
  }
  if (permissions.some((permission) => permission.trim() === "")) {
    throw new SessionGuardConfigError(
      `sessionGuard "${name}": a route lists an empty permission.`,
    );
  }
  return permissions;
}

function scopeIdOf<Principal>(
  scopeOf: ScopeOf<Principal> | undefined,
  principal: Principal,
): string | null {
  const scopeId = scopeOf?.(principal);
  if (scopeId === undefined || scopeId === null || scopeId === "") return null;
  return scopeId;
}

interface ResolvedKeys {
  readonly principal: string;
  readonly scopeId: string;
}

function contextKeysOf(
  name: string,
  keys: SessionContextKeys<string, string> | undefined,
): ResolvedKeys {
  const resolved = {
    principal: keys?.principal ?? DEFAULT_SESSION_GUARD.contextKeys.principal,
    scopeId: keys?.scopeId ?? DEFAULT_SESSION_GUARD.contextKeys.scopeId,
  };
  const blank = resolved.principal === "" || resolved.scopeId === "";
  if (blank || resolved.principal === resolved.scopeId) {
    throw new SessionGuardConfigError(
      `sessionGuard "${name}": contextKeys needs two different, non-empty keys, not principal "${resolved.principal}" and scopeId "${resolved.scopeId}".`,
    );
  }
  return resolved;
}

function seedFor<Principal>(
  name: string,
  resolve: ResolvePrincipal<Principal>,
  options: GuardChecks<Principal>,
  errors: SessionGuardErrorPort,
  keys: ResolvedKeys,
): string {
  const parts = [
    name,
    seedOf(resolve),
    seedOf(errors),
    `keys:${keys.principal},${keys.scopeId}`,
  ];
  if (options.scopeOf) parts.push(`scope:${seedOf(options.scopeOf)}`);
  if (options.authorize) parts.push(`authorize:${seedOf(options.authorize)}`);
  return parts.join(":");
}

/**
 * A `.macro()` plugin that resolves the request's principal before the
 * handler runs and refuses with a coded error, opted into per route:
 * `{ session: true }`, `{ session: { scope: true } }` or
 * `{ session: { permissions: ["document:update"] } }`. The handler reads
 * `principal` and `scopeId` from its context (renamed by `contextKeys`).
 */
export function sessionGuard<
  Principal extends object,
  const PrincipalKey extends string = DefaultPrincipalKey,
  const ScopeKey extends string = DefaultScopeKey,
>(
  resolve: ResolvePrincipal<Principal>,
  options: SessionGuardOptions<Principal, PrincipalKey, ScopeKey> = {},
) {
  return namedSessionGuard(DEFAULT_SESSION_GUARD.name, resolve, options);
}

/**
 * `sessionGuard` reading the route option `name`. Like `rateLimitGuard`, the
 * macro registers by name on the instance it is mounted on, so a second guard
 * on the same instance (a session and an API key, say) needs its own name,
 * and its own `contextKeys` when both guard one route.
 */
export function namedSessionGuard<
  Principal extends object,
  const Name extends string,
  const PrincipalKey extends string = DefaultPrincipalKey,
  const ScopeKey extends string = DefaultScopeKey,
>(
  name: Name,
  resolve: ResolvePrincipal<Principal>,
  options: SessionGuardOptions<Principal, PrincipalKey, ScopeKey> = {},
) {
  const errors = options.errors ?? anbaseSessionGuardErrors;
  const keys = contextKeysOf(name, options.contextKeys);

  async function authorizeAll(
    permissions: readonly string[],
    check: Omit<PermissionCheck<Principal>, "permission">,
  ): Promise<void> {
    for (const permission of permissions) {
      const allowed = await options.authorize?.({ ...check, permission });
      if (allowed !== true) throw errors.forbidden(permission);
    }
  }

  // TypeScript types `{ [key]: value }` with a generic key as a string index
  // signature (microsoft/TypeScript#13948), so the context is asserted once
  // here, where both keys are the ones the type names.
  function contextOf(
    principal: Principal,
    scopeId: string | null,
  ): SessionContext<Principal, PrincipalKey, ScopeKey> {
    return {
      [keys.principal]: principal,
      [keys.scopeId]: scopeId,
    } as SessionContext<Principal, PrincipalKey, ScopeKey>;
  }

  return new Elysia({
    name: "anbase-session",
    seed: seedFor(name, resolve, options, errors, keys),
  }).macro(name, (option: SessionRouteOption) => {
    const requirement = requirementOf(option);
    const permissions = checkedRequirement(name, requirement, options);
    return {
      async resolve({
        request,
      }: {
        request: Request;
      }): Promise<SessionContext<Principal, PrincipalKey, ScopeKey>> {
        const principal = await resolve(request);
        if (principal === null || principal === undefined) {
          throw errors.unauthenticated();
        }
        const scopeId = scopeIdOf(options.scopeOf, principal);
        if (requirement.scope === true && scopeId === null) {
          throw errors.scopeRequired();
        }
        await authorizeAll(permissions, { principal, scopeId, request });
        return contextOf(principal, scopeId);
      },
    };
  });
}
