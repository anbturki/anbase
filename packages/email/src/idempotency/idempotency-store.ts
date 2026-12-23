export const EMAIL_IDEMPOTENCY_STATES = ["pending", "sent", "unknown"] as const;

export type EmailIdempotencyState = (typeof EMAIL_IDEMPOTENCY_STATES)[number];

export const EMAIL_IDEMPOTENCY_STATE = {
  pending: "pending",
  sent: "sent",
  unknown: "unknown",
} as const satisfies Record<EmailIdempotencyState, EmailIdempotencyState>;

/**
 * What a key's first send left: `pending` while it runs, `sent` with the
 * provider's id, `unknown` when it failed in a way that may still deliver.
 * `fingerprint` identifies the message, so a key reused for another one is
 * caught; `claimedAt` (epoch ms) starts a pending key's lease.
 */
export interface EmailIdempotencyRecord {
  state: EmailIdempotencyState;
  fingerprint: string;
  messageId?: string | null;
  claimedAt?: number;
}

/** Where idempotency records live; one implementation per backing store. */
export interface EmailIdempotencyStore {
  /**
   * Stores `record` under `key` unless the key already holds one, and
   * returns the record already there; `undefined` means this call claimed it.
   */
  claim(
    key: string,
    record: EmailIdempotencyRecord,
    ttlMs: number,
  ): Promise<EmailIdempotencyRecord | undefined>;
  put(
    key: string,
    record: EmailIdempotencyRecord,
    ttlMs: number,
  ): Promise<void>;
  release(key: string): Promise<void>;
}

function isState(value: unknown): value is EmailIdempotencyState {
  return EMAIL_IDEMPOTENCY_STATES.some((state) => state === value);
}

function isMessageId(value: unknown): value is string | null | undefined {
  return value === undefined || value === null || typeof value === "string";
}

/** Narrows a value read back from an external store; anything else is treated as absent. */
export function asIdempotencyRecord(
  value: unknown,
): EmailIdempotencyRecord | undefined {
  if (typeof value !== "object" || value === null) return undefined;
  if (!("state" in value) || !("fingerprint" in value)) return undefined;
  const { state, fingerprint } = value;
  const messageId = "messageId" in value ? value.messageId : undefined;
  const claimedAt = "claimedAt" in value ? value.claimedAt : undefined;
  if (!isState(state) || typeof fingerprint !== "string") return undefined;
  if (!isMessageId(messageId)) return undefined;
  if (claimedAt !== undefined && typeof claimedAt !== "number")
    return undefined;
  return { state, fingerprint, messageId, claimedAt };
}
