import { AsyncLocalStorage } from "node:async_hooks";
import type { EmailPort } from "./email-port";

export interface RequestScopedEmailPortOptions {
  /** Built lazily, once, the first time a send runs outside any request scope. */
  fallback: () => EmailPort;
}

export interface RequestScopedEmailPort {
  /** Sends through the port scoped to the current request, else the fallback. */
  port: EmailPort;
  runWithPort<T>(scoped: EmailPort, fn: () => T): T;
}

/**
 * A port per request: a Worker's `send_email` binding exists only inside
 * fetch(request, env), so `runWithPort` scopes one to the request and
 * `port` dispatches to it. A subpath of its own, since node:async_hooks
 * needs nodejs_compat on Workers and the package root must not.
 */
export function createRequestScopedEmailPort(
  options: RequestScopedEmailPortOptions,
): RequestScopedEmailPort {
  const requestScope = new AsyncLocalStorage<EmailPort>();
  let fallbackPort: EmailPort | undefined;

  function current(): EmailPort {
    const scoped = requestScope.getStore();
    if (scoped) return scoped;
    fallbackPort ??= options.fallback();
    return fallbackPort;
  }

  return {
    port: { send: (input) => current().send(input) },
    runWithPort: (scoped, fn) => requestScope.run(scoped, fn),
  };
}
