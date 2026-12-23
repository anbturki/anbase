import {
  type DrizzlePostgresAuditExecutor,
  type DrizzlePostgresAuditOptions,
  drizzlePostgresAuditAdapter,
} from "./adapters/drizzle-postgres";
import { type AuditPolicyOptions, resolveAuditPolicy } from "./audit-policy";
import type { AuditPort } from "./audit-port";
import { extendAuditPort } from "./extend-audit-port";
import type { AuditExtensions } from "./extension-points";

export const AUDIT_ADAPTERS = ["drizzle-postgres"] as const;

export type AuditAdapter = (typeof AUDIT_ADAPTERS)[number];

export type AuditConfig = AuditPolicyOptions & {
  adapter: "drizzle-postgres";
  options: DrizzlePostgresAuditOptions;
};

function adapterFor(
  config: AuditConfig,
): AuditPort<DrizzlePostgresAuditExecutor> {
  const policy = resolveAuditPolicy(config);
  switch (config.adapter) {
    case "drizzle-postgres":
      return drizzlePostgresAuditAdapter(config.options, policy);
  }
}

/** The configured adapter, with `extensions` around `append` and `list` when given. */
export function createAuditPort(
  config: AuditConfig,
  extensions?: AuditExtensions<DrizzlePostgresAuditExecutor>,
): AuditPort<DrizzlePostgresAuditExecutor> {
  const port = adapterFor(config);
  if (extensions === undefined) return port;
  return extendAuditPort(port, extensions, config);
}
