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

function organizationSession(auth: AuthWiring): string {
  return `${SEEDED_HEADER}
import { sessionGuard } from "${ELYSIA_PACKAGE}";
import { ${auth.exported} } from "${auth.specifier}";

/**
 * The better-auth session of a request, with the organization it acts in.
 * Membership is read on every request: removing a member leaves the
 * organization active in their other sessions.
 */
async function resolvePrincipal(request: Request) {
  const current = await ${auth.exported}.api.getSession({ headers: request.headers });
  if (current === null) return null;
  const organizationId = current.session.activeOrganizationId;
  if (!organizationId) return { ...current, scopeId: null };
  const { adapter } = await ${auth.exported}.$context;
  const member = await adapter.findOne({
    model: "member",
    where: [
      { field: "userId", value: current.user.id },
      { field: "organizationId", value: organizationId },
    ],
  });
  return { ...current, scopeId: member === null ? null : organizationId };
}

export const ${SESSION_EXPORT} = sessionGuard(resolvePrincipal, {
  scopeOf: (principal) => principal.scopeId,
});
`;
}

function accountSession(auth: AuthWiring): string {
  return `${SEEDED_HEADER}
import { sessionGuard } from "${ELYSIA_PACKAGE}";
import { ${auth.exported} } from "${auth.specifier}";

/** The better-auth session of a request: every guarded resource route reads it. */
export const ${SESSION_EXPORT} = sessionGuard(
  (request) => ${auth.exported}.api.getSession({ headers: request.headers }),
  {
    // No organization plugin, so no session has a scope: scoped routes answer 403
    // until this returns the scope your sessions carry.
    scopeOf: () => null,
  },
);
`;
}

/** The session guard every resource's routes share, written once with the first resource. */
export function sessionSource(auth: AuthWiring | null): string {
  if (auth === null) return customSession();
  return auth.organizations ? organizationSession(auth) : accountSession(auth);
}
