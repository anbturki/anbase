import {
  DEFAULT_AUDIT_REDACT_KEYS,
  DEFAULT_AUDIT_REDACTION_CENSOR,
} from "./redaction";

export interface AuditPolicyOptions {
  /** Serialized metadata larger than this, after redaction, is rejected. */
  metadataMaxBytes?: number;
  /** Added to `DEFAULT_AUDIT_REDACT_KEYS`; the defaults cannot be removed. */
  redactKeys?: readonly string[];
  redactionCensor?: string;
  /** Deepest accepted nesting of metadata objects and arrays. */
  metadataMaxDepth?: number;
  /** Longest accepted `action`, `surface`, `requestId`, actor/target field or idempotency key. */
  maxFieldLength?: number;
  /** Written when an event names no `version`. */
  defaultVersion?: number;
}

export interface AuditPolicy {
  metadataMaxBytes: number;
  metadataMaxDepth: number;
  redactKeys: ReadonlySet<string>;
  redactionCensor: string;
  maxFieldLength: number;
  defaultVersion: number;
}

/**
 * 16 KiB sits under WorkOS's ceiling of 50 metadata keys of 500 characters
 * each, which is the documented upper envelope for one audit event.
 */
export const DEFAULT_AUDIT_POLICY = {
  metadataMaxBytes: 16_384,
  metadataMaxDepth: 32,
  redactionCensor: DEFAULT_AUDIT_REDACTION_CENSOR,
  maxFieldLength: 512,
  defaultVersion: 1,
} as const;

function assertPositiveInteger(name: string, value: number): void {
  if (!Number.isInteger(value) || value < 1) {
    throw new RangeError(`${name} must be a positive integer, got ${value}.`);
  }
}

export function resolveAuditPolicy(
  options: AuditPolicyOptions = {},
): AuditPolicy {
  const metadataMaxBytes =
    options.metadataMaxBytes ?? DEFAULT_AUDIT_POLICY.metadataMaxBytes;
  const metadataMaxDepth =
    options.metadataMaxDepth ?? DEFAULT_AUDIT_POLICY.metadataMaxDepth;
  const maxFieldLength =
    options.maxFieldLength ?? DEFAULT_AUDIT_POLICY.maxFieldLength;
  const defaultVersion =
    options.defaultVersion ?? DEFAULT_AUDIT_POLICY.defaultVersion;
  assertPositiveInteger("metadataMaxBytes", metadataMaxBytes);
  assertPositiveInteger("metadataMaxDepth", metadataMaxDepth);
  assertPositiveInteger("maxFieldLength", maxFieldLength);
  assertPositiveInteger("defaultVersion", defaultVersion);

  const keys = [...DEFAULT_AUDIT_REDACT_KEYS, ...(options.redactKeys ?? [])];
  return {
    metadataMaxBytes,
    metadataMaxDepth,
    redactKeys: new Set(keys.map((key) => key.toLowerCase())),
    redactionCensor:
      options.redactionCensor ?? DEFAULT_AUDIT_POLICY.redactionCensor,
    maxFieldLength,
    defaultVersion,
  };
}
