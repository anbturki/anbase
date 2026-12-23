import { SEEDED_HEADER } from "../../../modules/extension";
import { ELYSIA_PACKAGE } from "../../../modules/paths";
import type { AuthWiring } from "./context";

/** What the session file exports; every resource's routes import it. */
export const SESSION_EXPORT = "resourceSession";

function customSession(): string {
  return `${SEEDED_HEADER}
import { sessionGuard } from "${ELYSIA_PACKAGE}";

export interface ResourcePrincipal {
  readonly id: string;
  /** The account, team or project the request acts in; null when it has none. */
  readonly scopeId: string | null;
}

/**
 * Who a request acts for. It answers null, so every guarded resource route
 * refuses with 401 until it reads your sessions or tokens.
 */
export function resolveResourcePrincipal(_request: Request): ResourcePrincipal | null {
  return null;
}

export const ${SESSION_EXPORT} = sessionGuard(resolveResourcePrincipal, {
  scopeOf: (principal) => principal.scopeId,
});
`;
}

function scopeOfSession(auth: AuthWiring): string {
  if (auth.organizations) {
    return "scopeOf: (session) => session.session.activeOrganizationId,";
  }
  return `// No organization plugin, so no session has a scope: scoped routes answer 403
  // until this returns the scope your sessions carry.
  scopeOf: () => null,`;
}

function authSession(auth: AuthWiring): string {
  return `${SEEDED_HEADER}
import { sessionGuard } from "${ELYSIA_PACKAGE}";
import { ${auth.exported} } from "${auth.specifier}";

/** The better-auth session of a request: every guarded resource route reads it. */
export const ${SESSION_EXPORT} = sessionGuard(
  (request) => ${auth.exported}.api.getSession({ headers: request.headers }),
  {
    ${scopeOfSession(auth)}
  },
);
`;
}

/** The session guard every resource's routes share, written once with the first resource. */
export function sessionSource(auth: AuthWiring | null): string {
  if (auth === null) return customSession();
  return authSession(auth);
}
