import { UnprocessableError, type ValidationIssue } from "@anbase/errors";
import type {
  AuditActor,
  AuditEventInput,
  AuditMetadata,
  AuditTarget,
} from "./audit-event";
import type { AuditPolicy } from "./audit-policy";
import { sanitizeMetadata } from "./sanitize-metadata";

export interface PreparedAuditEvent {
  action: string;
  actor: AuditActor;
  targets: AuditTarget[];
  scopeId: string | null;
  surface: string;
  requestId: string;
  version: number;
  occurredAt: Date | undefined;
  metadata: AuditMetadata;
  idempotencyKey: string | null;
}

export interface PrepareAuditEventOptions {
  /** Rejects a null `scopeId`; the drizzle adapter sets it from the table's scope column. */
  scopeRequired?: boolean;
}

const LINE_BREAK = /[\r\n]/;

function checkField(
  path: string,
  value: string,
  policy: AuditPolicy,
  issues: ValidationIssue[],
): void {
  if (value === "") {
    issues.push({ path, message: "Must not be empty." });
    return;
  }
  if (value.length > policy.maxFieldLength) {
    issues.push({
      path,
      message: `Must be at most ${policy.maxFieldLength} characters.`,
    });
  }
  if (LINE_BREAK.test(value)) {
    issues.push({ path, message: "Must not contain a line break." });
  }
}

function checkIdentity(
  path: string,
  identity: AuditActor | AuditTarget,
  policy: AuditPolicy,
  issues: ValidationIssue[],
): void {
  checkField(`${path}.kind`, identity.kind, policy, issues);
  checkField(`${path}.id`, identity.id, policy, issues);
}

function metadataBytes(metadata: AuditMetadata): number {
  return new TextEncoder().encode(JSON.stringify(metadata)).byteLength;
}

/**
 * Identifiers are rejected rather than rewritten when they hold a line
 * break: silently stripping one could make two actors or targets collide.
 */
export function prepareAuditEvent(
  event: AuditEventInput,
  policy: AuditPolicy,
  options: PrepareAuditEventOptions = {},
): PreparedAuditEvent {
  const issues: ValidationIssue[] = [];
  const targets = [...(event.targets ?? [])];

  checkField("action", event.action, policy, issues);
  checkIdentity("actor", event.actor, policy, issues);
  targets.forEach((target, index) => {
    checkIdentity(`targets[${index}]`, target, policy, issues);
  });
  if (event.scopeId !== null) {
    checkField("scopeId", event.scopeId, policy, issues);
  } else if (options.scopeRequired) {
    issues.push({ path: "scopeId", message: "Must not be null." });
  }
  checkField("surface", event.surface, policy, issues);
  checkField("requestId", event.requestId, policy, issues);
  if (event.idempotencyKey !== undefined) {
    checkField("idempotencyKey", event.idempotencyKey, policy, issues);
  }

  const version = event.version ?? policy.defaultVersion;
  if (!Number.isInteger(version) || version < 1) {
    issues.push({ path: "version", message: "Must be a positive integer." });
  }
  const occurredAt = event.occurredAt;
  if (occurredAt !== undefined && Number.isNaN(occurredAt.getTime())) {
    issues.push({ path: "occurredAt", message: "Must be a valid date." });
  }

  const metadata = sanitizeMetadata(event.metadata ?? {}, policy, issues);
  if (metadataBytes(metadata) > policy.metadataMaxBytes) {
    issues.push({
      path: "metadata",
      message: `Must serialize to at most ${policy.metadataMaxBytes} bytes.`,
    });
  }

  if (issues.length) {
    throw new UnprocessableError(issues, "The audit event is invalid.");
  }

  return {
    action: event.action,
    actor: { kind: event.actor.kind, id: event.actor.id },
    targets: targets.map((target) => ({ kind: target.kind, id: target.id })),
    scopeId: event.scopeId,
    surface: event.surface,
    requestId: event.requestId,
    version,
    occurredAt,
    metadata,
    idempotencyKey: event.idempotencyKey ?? null,
  };
}
