import type { KeysetPage } from "@anbase/db";
import {
  type AfterHook,
  type BeforeHook,
  defineExtensionPoints,
  type ErrorHook,
  type ExtensionPlugin,
  type Extensions,
  type HooksOf,
  hookPoints,
  type Override,
  type OverridesOf,
  overridePoints,
} from "@anbase/extend";
import type {
  AuditEvent,
  AuditEventInput,
  AuditListQuery,
} from "./audit-event";

export const AUDIT_OPERATIONS = ["append", "list"] as const;
export type AuditOperation = (typeof AUDIT_OPERATIONS)[number];
export const AUDIT_OPERATION = {
  append: "append",
  list: "list",
} as const satisfies Record<AuditOperation, AuditOperation>;

export interface AuditHookContext<TExecutor = unknown> {
  /** The transaction the caller passed, so a hook can write in it; undefined outside one. */
  readonly executor: TExecutor | undefined;
}

export type AuditEventMetadata = Record<string, unknown>;

export interface AuditHookSignatures<TExecutor = unknown> {
  beforeAppend: BeforeHook<AuditEventInput, AuditHookContext<TExecutor>>;
  afterAppend: AfterHook<AuditEventInput, void, AuditHookContext<TExecutor>>;
  beforeList: BeforeHook<AuditListQuery, AuditHookContext<TExecutor>>;
  afterList: AfterHook<
    AuditListQuery,
    KeysetPage<AuditEvent>,
    AuditHookContext<TExecutor>
  >;
  onError: ErrorHook<AuditOperation, AuditHookContext<TExecutor>>;
}

export interface AuditOverrideSignatures {
  /**
   * Rewrites an event's metadata before the built-in redaction; the default
   * returns it unchanged. DEFAULT_AUDIT_REDACT_KEYS and `redactKeys` still
   * apply to whatever it returns.
   */
  redact: Override<AuditEventMetadata, AuditEventMetadata>;
}

export const AUDIT_HOOK_POINTS = hookPoints<AuditHookSignatures>()([
  "beforeAppend",
  "afterAppend",
  "beforeList",
  "afterList",
  "onError",
]);
export type AuditHookPoint = (typeof AUDIT_HOOK_POINTS)[number];

export const AUDIT_OVERRIDE_POINTS = overridePoints<AuditOverrideSignatures>()([
  "redact",
]);
export type AuditOverridePoint = (typeof AUDIT_OVERRIDE_POINTS)[number];

export type AuditHooks<TExecutor = unknown> = HooksOf<
  AuditHookSignatures<TExecutor>
>;
export type AuditOverrides = OverridesOf<AuditOverrideSignatures>;
export type AuditPlugin<TExecutor = unknown> = ExtensionPlugin<
  AuditHooks<TExecutor>,
  AuditOverrides
>;
export type AuditExtensions<TExecutor = unknown> = Extensions<
  AuditHooks<TExecutor>,
  AuditOverrides
>;

export const AUDIT_EXTENSION_POINTS = defineExtensionPoints({
  package: "@anbase/audit",
  options: {
    defaults: [
      "DEFAULT_AUDIT_POLICY",
      "DEFAULT_AUDIT_TABLE",
      "DEFAULT_AUDIT_REDACT_KEYS",
    ],
  },
  adapters: {
    ports: [
      {
        port: "AuditPort",
        registry: "AUDIT_ADAPTERS",
        factory: "createAuditPort",
      },
    ],
  },
  hooks: {
    operations: AUDIT_OPERATIONS,
    points: AUDIT_HOOK_POINTS,
    entry: "extendAuditPort",
  },
  overrides: { points: AUDIT_OVERRIDE_POINTS, entry: "extendAuditPort" },
  plugins: { entry: "extendAuditPort" },
});
