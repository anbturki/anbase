import {
  composeExtensions,
  type ExtendedOperation,
  isUnextended,
  runExtended,
} from "@anbase/extend";
import type { EmailPort, SendEmailInput, SendEmailResult } from "./email-port";
import {
  EMAIL_EXTENSION_EXTRA_KEYS,
  EMAIL_HOOK_POINTS,
  EMAIL_OPERATION,
  EMAIL_OVERRIDE_POINTS,
  type EmailExtensions,
  type EmailHookContext,
  type EmailHookSignatures,
  type EmailOperation,
  type EmailOverrideSignatures,
} from "./extension-points";

const UNKNOWN_PROVIDER: EmailHookContext = { provider: null };

/**
 * `port` with hooks, overrides and plugins around `send`. Works over any
 * EmailPort, a project's own adapter included; the adapter still checks the
 * message a before hook returns. With nothing to add, returns `port` itself.
 */
export function extendEmailPort(
  port: EmailPort,
  extensions: EmailExtensions,
  context: EmailHookContext = UNKNOWN_PROVIDER,
): EmailPort {
  const composed = composeExtensions<
    EmailHookSignatures,
    EmailOverrideSignatures
  >(extensions, {
    hooks: EMAIL_HOOK_POINTS,
    overrides: EMAIL_OVERRIDE_POINTS,
    extraKeys: EMAIL_EXTENSION_EXTRA_KEYS,
  });
  const send: ExtendedOperation<
    EmailOperation,
    SendEmailInput,
    SendEmailResult,
    EmailHookContext
  > = {
    op: EMAIL_OPERATION.send,
    before: composed.hooks("beforeSend"),
    after: composed.hooks("afterSend"),
    onError: composed.hooks("onError"),
    overrides: composed.overrides("send"),
  };
  if (isUnextended(send)) return port;
  return {
    send: (input) =>
      runExtended(send, input, context, (message) => port.send(message)),
  };
}
