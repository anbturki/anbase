export interface EmailAddress {
  address: string;
  name?: string;
}

export interface SendEmailInput {
  to: string;
  subject: string;
  html: string;
  text?: string;
  /** Overrides the sender the adapter was constructed with, for this send only. */
  from?: EmailAddress;
  replyTo?: string;
  /**
   * Carried verbatim as message headers. The reason this exists rather than a
   * named `listUnsubscribe` field: RFC 8058 one-click unsubscribe needs
   * `List-Unsubscribe` and `List-Unsubscribe-Post` together, and a provider
   * that adds another required pair tomorrow should not need a port change.
   */
  headers?: Record<string, string>;
  /**
   * Identifies the message across retries. No adapter sends it: neither
   * Cloudflare surface accepts one, so `withEmailIdempotency` dedupes on it.
   */
  idempotencyKey?: string;
  /**
   * Milliseconds `withEmailIdempotency` remembers this send's key, over the
   * decorator's own `ttlMs`. Ignored without an `idempotencyKey`.
   */
  idempotencyTtlMs?: number;
  /**
   * Milliseconds this send may wait for the provider, over the adapter's
   * own `timeoutMs`. Only the REST adapter uses it; see each adapter.
   */
  timeoutMs?: number;
}

export interface SendEmailResult {
  /**
   * Null whenever the provider did not give one back. Cloudflare returns a
   * `message_id` its own documentation does not admit to, so a caller storing
   * this to correlate later delivery events cannot assume it is always there.
   */
  messageId: string | null;
}

export interface EmailPort {
  send(input: SendEmailInput): Promise<SendEmailResult>;
}
