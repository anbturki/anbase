import type { KeysetPage } from "@anbase/db";
import {
  chainOverrides,
  composeExtensions,
  type ExtendedOperation,
  isUnextended,
  type Override,
  runExtended,
} from "@anbase/extend";
import type {
  AuditEvent,
  AuditEventInput,
  AuditListQuery,
} from "./audit-event";
import {
  type AuditPolicy,
  type AuditPolicyOptions,
  resolveAuditPolicy,
} from "./audit-policy";
import type { AuditPort } from "./audit-port";
import {
  AUDIT_HOOK_POINTS,
  AUDIT_OPERATION,
  AUDIT_OVERRIDE_POINTS,
  type AuditEventMetadata,
  type AuditExtensions,
  type AuditHookContext,
  type AuditHookSignatures,
  type AuditOperation,
  type AuditOverrideSignatures,
} from "./extension-points";
import { sanitizeMetadata } from "./sanitize-metadata";

type Redact = (event: AuditEventInput) => Promise<AuditEventInput>;

async function unchanged(
  metadata: AuditEventMetadata,
): Promise<AuditEventMetadata> {
  return metadata;
}

// One `redact` run per append call, shared by the write and the hook view, so
// an override that hashes runs once; a new call (a retry with the same
// event object included) always runs it again.
function redactOnce(
  overrides: readonly Override<AuditEventMetadata, AuditEventMetadata>[],
): Redact {
  if (!overrides.length) return async (event) => event;
  const redact = chainOverrides(overrides, unchanged);
  let pending: Promise<AuditEventInput> | undefined;
  return async (event) => {
    pending ??= redact(event.metadata ?? {}).then((metadata) => ({
      ...event,
      metadata,
    }));
    return pending;
  };
}

/**
 * What `afterAppend` and `onError` are shown: the event after `redact` and the
 * built-in redaction, whatever stopped the append. When either throws, the
 * metadata is shown empty rather than unredacted.
 */
function presenter(
  redact: Redact,
  policy: AuditPolicy,
): (event: AuditEventInput) => Promise<AuditEventInput> {
  return async (event) => {
    try {
      const redacted = await redact(event);
      if (redacted.metadata === undefined) return redacted;
      return {
        ...redacted,
        metadata: sanitizeMetadata(redacted.metadata, policy, []),
      };
    } catch {
      return { ...event, metadata: {} };
    }
  };
}

/**
 * `port` with hooks, overrides and plugins around `append` and `list`. Works
 * over any AuditPort; the port still validates and redacts what the hooks and
 * `redact` return, and `afterAppend`/`onError` only see the event redacted with
 * `redact` and `policy` (the port's own redaction options). With nothing to
 * add, returns `port` itself.
 */
export function extendAuditPort<TExecutor>(
  port: AuditPort<TExecutor>,
  extensions: AuditExtensions<TExecutor>,
  policy: AuditPolicyOptions = {},
): AuditPort<TExecutor> {
  const composed = composeExtensions<
    AuditHookSignatures<TExecutor>,
    AuditOverrideSignatures
  >(extensions, {
    hooks: AUDIT_HOOK_POINTS,
    overrides: AUDIT_OVERRIDE_POINTS,
  });
  const redactOverrides = composed.overrides("redact");
  const resolved = resolveAuditPolicy(policy);
  const onError = composed.hooks("onError");
  const append: ExtendedOperation<
    AuditOperation,
    AuditEventInput,
    void,
    AuditHookContext<TExecutor>
  > = {
    op: AUDIT_OPERATION.append,
    before: composed.hooks("beforeAppend"),
    after: composed.hooks("afterAppend"),
    onError,
    overrides: [],
  };
  const list: ExtendedOperation<
    AuditOperation,
    AuditListQuery,
    KeysetPage<AuditEvent>,
    AuditHookContext<TExecutor>
  > = {
    op: AUDIT_OPERATION.list,
    before: composed.hooks("beforeList"),
    after: composed.hooks("afterList"),
    onError,
    overrides: [],
  };
  const nothingAdded =
    isUnextended(append) && isUnextended(list) && !redactOverrides.length;
  if (nothingAdded) return port;
  return {
    append: (event, options) => {
      const redact = redactOnce(redactOverrides);
      const call = { ...append, present: presenter(redact, resolved) };
      return runExtended(
        call,
        event,
        { executor: options?.executor },
        async (input) => port.append(await redact(input), options),
      );
    },
    list: (query, options) =>
      runExtended(list, query, { executor: options?.executor }, (input) =>
        port.list(input, options),
      ),
  };
}
