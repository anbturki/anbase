import { describe, expect, test } from "bun:test";
import { createAuthMiddleware, isSafeRedirectTarget } from "../src/index";

const BASE_URL = "https://example.com";

function request(path: string): Request {
  return new Request(new URL(path, BASE_URL));
}

function buildMiddleware(hasSessionCookie: () => boolean) {
  return createAuthMiddleware({
    hasSessionCookie,
    isPublicRoute: (pathname) => pathname === "/" || pathname === "/pricing",
    isAuthEntryRoute: (pathname) => pathname === "/sign-in",
    signInPath: () => "/sign-in",
    destinationAfterAuth: (next) => next ?? "/dashboard",
  });
}

function redirectLocation(response: Response | undefined): URL {
  if (!response) throw new Error("expected a redirect response");
  const header = response.headers.get("location");
  if (!header) throw new Error("expected a Location header");
  return new URL(header);
}

describe("createAuthMiddleware", () => {
  test("redirects an unauthenticated visitor off a protected route", async () => {
    const middleware = buildMiddleware(() => false);
    const response = middleware(request("/dashboard/billing"));

    expect(response).toBeDefined();
    expect(response?.status).toBe(307);
    const location = redirectLocation(response);
    expect(location.pathname).toBe("/sign-in");
    expect(location.searchParams.get("next")).toBe("/dashboard/billing");
  });

  test("lets an unauthenticated visitor through on a public route", () => {
    const middleware = buildMiddleware(() => false);
    const response = middleware(request("/pricing"));

    expect(response).toBeUndefined();
  });

  test("redirects an authenticated visitor off the auth-entry route to a valid next", () => {
    const middleware = buildMiddleware(() => true);
    const response = middleware(request("/sign-in?next=/settings"));

    const location = redirectLocation(response);
    expect(location.pathname).toBe("/settings");
  });

  test("falls back to the default destination when no next is given", () => {
    const middleware = buildMiddleware(() => true);
    const response = middleware(request("/sign-in"));

    const location = redirectLocation(response);
    expect(location.pathname).toBe("/dashboard");
  });

  test("rejects a protocol-relative next as an open-redirect attempt", () => {
    const middleware = buildMiddleware(() => true);
    const response = middleware(
      request("/sign-in?next=%2F%2Fevil.com%2Fphish"),
    );

    const location = redirectLocation(response);
    expect(location.hostname).toBe("example.com");
    expect(location.pathname).toBe("/dashboard");
  });

  test("rejects a backslash next as an open-redirect attempt", () => {
    const middleware = buildMiddleware(() => true);
    const response = middleware(request("/sign-in?next=%2F%5Cevil.com"));

    const location = redirectLocation(response);
    expect(location.hostname).toBe("example.com");
    expect(location.pathname).toBe("/dashboard");
  });

  test("rejects a tab-smuggled next as an open-redirect attempt", () => {
    const middleware = buildMiddleware(() => true);
    const response = middleware(
      request("/sign-in?next=%2F%09%2Fevil.com%2Fphish"),
    );

    const location = redirectLocation(response);
    expect(location.hostname).toBe("example.com");
    expect(location.pathname).toBe("/dashboard");
  });

  test("falls back to the default destination when next is an empty string", () => {
    const middleware = buildMiddleware(() => true);
    const response = middleware(request("/sign-in?next="));

    const location = redirectLocation(response);
    expect(location.pathname).toBe("/dashboard");
  });

  test("lets an authenticated visitor through on a non-auth-entry route", () => {
    const middleware = buildMiddleware(() => true);
    const response = middleware(request("/dashboard/billing"));

    expect(response).toBeUndefined();
  });

  test("honors a custom nextParam", () => {
    const middleware = createAuthMiddleware({
      hasSessionCookie: () => true,
      isPublicRoute: () => false,
      isAuthEntryRoute: (pathname) => pathname === "/sign-in",
      signInPath: () => "/sign-in",
      destinationAfterAuth: (next) => next ?? "/dashboard",
      nextParam: "returnTo",
    });
    const response = middleware(request("/sign-in?returnTo=/team"));

    const location = redirectLocation(response);
    expect(location.pathname).toBe("/team");
  });
});

describe("isSafeRedirectTarget", () => {
  const base = new URL(BASE_URL);

  test("accepts a relative same-origin path", () => {
    expect(isSafeRedirectTarget("/dashboard", base)).toBe(true);
  });

  test("rejects null, empty, and a path not starting with /", () => {
    expect(isSafeRedirectTarget(null, base)).toBe(false);
    expect(isSafeRedirectTarget("", base)).toBe(false);
    expect(isSafeRedirectTarget("dashboard", base)).toBe(false);
  });

  test("rejects a protocol-relative URL that resolves off-origin", () => {
    expect(isSafeRedirectTarget("//evil.com", base)).toBe(false);
  });

  test("rejects a value that clears a naive blacklist via a stripped control character", () => {
    expect(isSafeRedirectTarget("/\t/evil.com", base)).toBe(false);
  });
});
