import type { KeysetDirection } from "@anbase/db";

export type AuditJsonValue =
  | string
  | number
  | boolean
  | null
  | AuditJsonValue[]
  | { [key: string]: AuditJsonValue };

export type AuditMetadata = { [key: string]: AuditJsonValue };

/** `kind` is the consumer's vocabulary (`user`, `api_key`, `system`, ...). */
export interface AuditActor {
  kind: string;
  id: string;
}

export interface AuditTarget {
  kind: string;
  id: string;
}

export interface AuditEventInput {
  action: string;
  actor: AuditActor;
  targets?: readonly AuditTarget[];
  /** Whatever partitions the log (a customer account, a project); `null` for events outside every scope. */
  scopeId: string | null;
  /** Where the write came from (`http`, `mcp`, `worker`, ...), the consumer's vocabulary. */
  surface: string;
  requestId: string;
  version?: number;
  /** Defaults to the database clock at insert. */
  occurredAt?: Date;
  metadata?: Record<string, unknown>;
  /** Retrying an append with the same key in the same scope writes nothing. */
  idempotencyKey?: string;
}

export interface AuditEvent {
  id: string;
  action: string;
  actor: AuditActor;
  targets: AuditTarget[];
  scopeId: string | null;
  surface: string;
  requestId: string;
  version: number;
  occurredAt: Date;
  recordedAt: Date;
  metadata: AuditMetadata;
  idempotencyKey: string | null;
}

export interface AuditListFilter {
  action?: string;
  actorKind?: string;
  actorId?: string;
  target?: AuditTarget;
  surface?: string;
  occurredAtOrAfter?: Date;
  occurredBefore?: Date;
}

export interface AuditListQuery {
  /** Always applied: a string lists that scope, `null` lists unscoped events. */
  scopeId: string | null;
  cursor?: string;
  limit?: number;
  /** Newest first by default. */
  order?: KeysetDirection;
  filter?: AuditListFilter;
}
