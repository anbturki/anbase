export type AuthMiddlewareConfig = {
  hasSessionCookie: (request: Request) => boolean;
  isPublicRoute: (pathname: string) => boolean;
  isAuthEntryRoute: (pathname: string) => boolean;
  signInPath: (pathname: string, search: string) => string;
  destinationAfterAuth: (next: string | null) => string;
  nextParam?: string;
};

const DEFAULT_NEXT_PARAM = "next";
// 307 preserves the request method across the redirect - a plain 302/303
// would silently turn a POST into a GET.
const REDIRECT_STATUS = 307;

export function createAuthMiddleware(
  config: AuthMiddlewareConfig,
): (request: Request) => Response | undefined {
  const nextParam = config.nextParam ?? DEFAULT_NEXT_PARAM;

  return function authMiddleware(request: Request): Response | undefined {
    const url = new URL(request.url);
    const { pathname, search } = url;
    const hasSession = config.hasSessionCookie(request);

    if (!hasSession && !config.isPublicRoute(pathname)) {
      const signInUrl = new URL(config.signInPath(pathname, search), url);
      signInUrl.searchParams.set(nextParam, `${pathname}${search}`);
      return Response.redirect(signInUrl, REDIRECT_STATUS);
    }

    if (hasSession && config.isAuthEntryRoute(pathname)) {
      const requestedNext = url.searchParams.get(nextParam);
      const next = isSafeRedirectTarget(requestedNext, url)
        ? requestedNext
        : null;
      return Response.redirect(
        new URL(config.destinationAfterAuth(next), url),
        REDIRECT_STATUS,
      );
    }

    return undefined;
  };
}

/**
 * A relative, same-origin path only. Rejecting by enumerating bypass
 * characters (backslash, `//`) is incomplete on its own - the WHATWG URL
 * parser strips raw tab/LF/CR from the input before parsing, so a value
 * like `/\t/evil.com` clears a naive blacklist and still resolves
 * off-origin once `new URL()` gets it. Re-parsing here and comparing the
 * resolved origin against `base` catches every such case by construction,
 * since it's the same parser the redirect itself will use.
 */
export function isSafeRedirectTarget(
  next: string | null,
  base: URL,
): next is string {
  if (next === null || next === "" || !next.startsWith("/")) {
    return false;
  }
  let resolved: URL;
  try {
    resolved = new URL(next, base);
  } catch {
    return false;
  }
  return resolved.origin === base.origin;
}
