import {
  EMAIL_IDEMPOTENCY_STATE,
  type EmailIdempotencyRecord,
  type EmailIdempotencyStore,
} from "./idempotency-store";

export interface SettleSettings {
  readonly store: EmailIdempotencyStore;
  readonly ttlMs: number;
  readonly isNotSent: (error: unknown) => boolean;
  readonly onRecordError: (error: unknown, key: string) => void;
}

/** The default `onRecordError`: a send that went out still resolves, whatever the store did. */
export function ignoreRecordError(_error: unknown, _key: string): void {}

/**
 * The provider's error behind a send that rejected: the first of an
 * `AggregateError`'s `errors` (a store failure while settling), else the
 * error itself.
 */
export function emailSendCause(error: unknown): unknown {
  if (error instanceof AggregateError) return error.errors[0];
  return error;
}

// The provider's error comes first, so it is never hidden behind a store
// failure (ECMA-262 AggregateError, tc39.es/ecma262/#sec-aggregate-error-objects).
export async function settleFailure(
  error: unknown,
  key: string,
  fingerprint: string,
  settings: SettleSettings,
): Promise<never> {
  const unknown = { state: EMAIL_IDEMPOTENCY_STATE.unknown, fingerprint };
  const notSent = settings.isNotSent(error);
  try {
    if (notSent) await settings.store.release(key);
    else await settings.store.put(key, unknown, settings.ttlMs);
  } catch (storeError) {
    throw new AggregateError(
      [error, storeError],
      "Email send failed, and its idempotency record could not be updated",
    );
  }
  throw error;
}

// The message went out: neither the store nor the callback may turn that
// into a rejected send, which a caller would retry.
export async function recordSent(
  key: string,
  record: EmailIdempotencyRecord,
  settings: SettleSettings,
): Promise<void> {
  try {
    await settings.store.put(key, record, settings.ttlMs);
  } catch (error) {
    try {
      settings.onRecordError(error, key);
    } catch {}
  }
}
