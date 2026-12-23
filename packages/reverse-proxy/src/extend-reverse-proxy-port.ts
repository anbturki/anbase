import {
  composeExtensions,
  type ExtendedOperation,
  isUnextended,
  runExtended,
} from "@anbase/extend";
import {
  REVERSE_PROXY_HOOK_POINTS,
  REVERSE_PROXY_OPERATION,
  REVERSE_PROXY_OVERRIDE_POINTS,
  type ReverseProxyExtensions,
  type ReverseProxyHookContext,
  type ReverseProxyHookSignatures,
  type ReverseProxyOperation,
  type ReverseProxyOverrideSignatures,
} from "./extension-points";
import type { ReverseProxyPort } from "./reverse-proxy-port";

const NO_CONTEXT: ReverseProxyHookContext = {};

/**
 * `port` with hooks, overrides and plugins around `forward`. The adapter
 * still strips hop-by-hop headers and `Host` from whatever request a
 * `beforeForward` hook returns. With nothing to add, returns `port` itself.
 */
export function extendReverseProxyPort(
  port: ReverseProxyPort,
  extensions: ReverseProxyExtensions,
): ReverseProxyPort {
  const composed = composeExtensions<
    ReverseProxyHookSignatures,
    ReverseProxyOverrideSignatures
  >(extensions, {
    hooks: REVERSE_PROXY_HOOK_POINTS,
    overrides: REVERSE_PROXY_OVERRIDE_POINTS,
  });
  const forward: ExtendedOperation<
    ReverseProxyOperation,
    Request,
    Response,
    ReverseProxyHookContext
  > = {
    op: REVERSE_PROXY_OPERATION.forward,
    before: composed.hooks("beforeForward"),
    after: composed.hooks("afterForward"),
    onError: composed.hooks("onError"),
    overrides: composed.overrides("forward"),
  };
  if (isUnextended(forward)) return port;
  return {
    kind: port.kind,
    forward: (request) =>
      runExtended(forward, request, NO_CONTEXT, (input) => port.forward(input)),
  };
}
