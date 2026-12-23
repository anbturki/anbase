import type { KeysetPage } from "@anbase/db";
import type {
  AuditEvent,
  AuditEventInput,
  AuditListQuery,
} from "./audit-event";

export interface AuditAppendOptions<TExecutor> {
  /** A transaction to write in, so the audit row commits or rolls back with the change it records. */
  executor?: TExecutor;
}

export interface AuditListOptions<TExecutor> {
  /** A transaction to read in, so a list sees the rows it wrote before committing. */
  executor?: TExecutor;
}

export interface AuditPort<TExecutor = unknown> {
  append(
    event: AuditEventInput,
    options?: AuditAppendOptions<TExecutor>,
  ): Promise<void>;
  list(
    query: AuditListQuery,
    options?: AuditListOptions<TExecutor>,
  ): Promise<KeysetPage<AuditEvent>>;
}
