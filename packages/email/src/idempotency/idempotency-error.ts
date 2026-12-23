export const EMAIL_IDEMPOTENCY_FAILURES = [
  "invalid-key",
  "in-progress",
  "outcome-unknown",
  "payload-mismatch",
] as const;

export type EmailIdempotencyFailure =
  (typeof EMAIL_IDEMPOTENCY_FAILURES)[number];

const MESSAGES: Record<EmailIdempotencyFailure, string> = {
  "invalid-key": "is empty or longer than the store accepts",
  "in-progress": "is being sent by another call; retry once it finishes",
  "outcome-unknown":
    "was sent before without a definite answer; the message may have been delivered",
  "payload-mismatch": "was already used for a different message",
};

/**
 * The send was refused so a message cannot go out twice. `reason` says
 * why; nothing was sent by this call.
 */
export class EmailIdempotencyError extends Error {
  readonly reason: EmailIdempotencyFailure;

  constructor(reason: EmailIdempotencyFailure) {
    super(`Email idempotency key ${MESSAGES[reason]}`);
    this.name = "EmailIdempotencyError";
    this.reason = reason;
  }
}
