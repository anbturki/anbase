import {
  composeExtensions,
  type ExtendedOperation,
  isUnextended,
  runExtended,
} from "@anbase/extend";
import {
  RATE_LIMIT_HOOK_POINTS,
  RATE_LIMIT_OPERATION,
  RATE_LIMIT_OVERRIDE_POINTS,
  type RateLimitExtensions,
  type RateLimitHookContext,
  type RateLimitHookSignatures,
  type RateLimitKeyInput,
  type RateLimitOperation,
  type RateLimitOverrideSignatures,
} from "./extension-points";
import type { AdmitResult, RateLimiterPort } from "./rate-limiter-port";

const NO_CONTEXT: RateLimitHookContext = {};

/**
 * `port` with hooks, overrides and plugins around `admit` and `reset`. Works
 * over any RateLimiterPort; with nothing to add, returns `port` itself.
 */
export function extendRateLimiterPort(
  port: RateLimiterPort,
  extensions: RateLimitExtensions,
): RateLimiterPort {
  const composed = composeExtensions<
    RateLimitHookSignatures,
    RateLimitOverrideSignatures
  >(extensions, {
    hooks: RATE_LIMIT_HOOK_POINTS,
    overrides: RATE_LIMIT_OVERRIDE_POINTS,
  });
  const onError = composed.hooks("onError");
  const admit: ExtendedOperation<
    RateLimitOperation,
    RateLimitKeyInput,
    AdmitResult,
    RateLimitHookContext
  > = {
    op: RATE_LIMIT_OPERATION.admit,
    before: composed.hooks("beforeAdmit"),
    after: composed.hooks("afterAdmit"),
    onError,
    overrides: composed.overrides("admit"),
  };
  const reset: ExtendedOperation<
    RateLimitOperation,
    RateLimitKeyInput,
    void,
    RateLimitHookContext
  > = {
    op: RATE_LIMIT_OPERATION.reset,
    before: composed.hooks("beforeReset"),
    after: composed.hooks("afterReset"),
    onError,
    overrides: composed.overrides("reset"),
  };
  if (isUnextended(admit) && isUnextended(reset)) return port;
  return {
    kind: port.kind,
    admit: (key) =>
      runExtended(admit, { key }, NO_CONTEXT, (input) => port.admit(input.key)),
    reset: (key) =>
      runExtended(reset, { key }, NO_CONTEXT, (input) => port.reset(input.key)),
  };
}
