import {
  type PositiveIntegerUnit,
  requirePositiveInteger,
} from "../config-checks";
import type { EmailPort, SendEmailInput, SendEmailResult } from "../email-port";
import { messageFingerprint } from "./fingerprint";
import { EmailIdempotencyError } from "./idempotency-error";
import {
  EMAIL_IDEMPOTENCY_STATE,
  type EmailIdempotencyRecord,
  type EmailIdempotencyStore,
} from "./idempotency-store";
import { provesNothingWasSent } from "./not-sent";
import {
  ignoreRecordError,
  recordSent,
  type SettleSettings,
  settleFailure,
} from "./settle";

export const EMAIL_IDEMPOTENCY_DEFAULTS = {
  ttlMs: 24 * 60 * 60 * 1000,
  pendingTtlMs: 5 * 60 * 1000,
  keyPrefix: "email-idempotency:",
  maxKeyLength: 256,
} as const;

export interface EmailIdempotencyOptions {
  store: EmailIdempotencyStore;
  /** How long a key is remembered (default: 24 hours). */
  ttlMs?: number;
  /** How long a claimed key reads `in-progress`; after it, `outcome-unknown` (default: 5 minutes). */
  pendingTtlMs?: number;
  /** Prepended to every key in the store (default: `email-idempotency:`). */
  keyPrefix?: string;
  /** Longest key accepted, before the prefix (default: 256). */
  maxKeyLength?: number;
  /**
   * True when a failed send certainly delivered nothing, so the key is freed
   * for a retry; otherwise the key stays `unknown` and a retry is refused.
   * Default: `provesNothingWasSent`.
   */
  isNotSent?: (error: unknown) => boolean;
  /**
   * Called when the store could not record a send that succeeded; the send
   * still resolves with its result, even if this throws (default: `ignoreRecordError`).
   */
  onRecordError?: (error: unknown, key: string) => void;
  /** The clock pending leases are measured on (default: `Date.now`). */
  now?: () => number;
}

interface Settings extends SettleSettings {
  readonly pendingTtlMs: number;
  readonly now: () => number;
}

const DECORATOR = "withEmailIdempotency";

function positive(
  name: string,
  value: number,
  unit: PositiveIntegerUnit,
): number {
  return requirePositiveInteger(DECORATOR, name, value, unit);
}

function replay(
  record: EmailIdempotencyRecord,
  settings: Settings,
): SendEmailResult {
  if (record.state === EMAIL_IDEMPOTENCY_STATE.pending) {
    const leaseEnds = (record.claimedAt ?? 0) + settings.pendingTtlMs;
    const stillRunning = settings.now() < leaseEnds;
    throw new EmailIdempotencyError(
      stillRunning ? "in-progress" : "outcome-unknown",
    );
  }
  if (record.state === EMAIL_IDEMPOTENCY_STATE.unknown) {
    throw new EmailIdempotencyError("outcome-unknown");
  }
  return { messageId: record.messageId ?? null };
}

function settingsFor(input: SendEmailInput, settings: Settings): Settings {
  if (input.idempotencyTtlMs === undefined) return settings;
  const ttlMs = positive(
    "idempotencyTtlMs",
    input.idempotencyTtlMs,
    "milliseconds",
  );
  return { ...settings, ttlMs };
}

interface KeyRules {
  readonly prefix: string;
  readonly maxLength: number;
}

function storeKeyFor(key: string, rules: KeyRules): string {
  if (key === "" || key.length > rules.maxLength) {
    throw new EmailIdempotencyError("invalid-key");
  }
  return `${rules.prefix}${key}`;
}

async function sendOnce(
  port: EmailPort,
  input: SendEmailInput,
  storeKey: string,
  settings: Settings,
): Promise<SendEmailResult> {
  const fingerprint = await messageFingerprint(input);
  const pending = {
    state: EMAIL_IDEMPOTENCY_STATE.pending,
    fingerprint,
    claimedAt: settings.now(),
  };
  // A claim shorter than the pending lease would expire mid-send and let a
  // retry send again; a short per-send TTL applies to the settled record only.
  const claimTtlMs = Math.max(settings.ttlMs, settings.pendingTtlMs);
  const existing = await settings.store.claim(storeKey, pending, claimTtlMs);
  if (existing) {
    if (existing.fingerprint !== fingerprint) {
      throw new EmailIdempotencyError("payload-mismatch");
    }
    return replay(existing, settings);
  }
  let result: SendEmailResult;
  try {
    result = await port.send(input);
  } catch (error) {
    return settleFailure(error, storeKey, fingerprint, settings);
  }
  const sent = {
    state: EMAIL_IDEMPOTENCY_STATE.sent,
    fingerprint,
    messageId: result.messageId,
  };
  await recordSent(storeKey, sent, settings);
  return result;
}

function resolveSettings(options: EmailIdempotencyOptions): Settings {
  const defaults = EMAIL_IDEMPOTENCY_DEFAULTS;
  return {
    store: options.store,
    ttlMs: positive("ttlMs", options.ttlMs ?? defaults.ttlMs, "milliseconds"),
    pendingTtlMs: positive(
      "pendingTtlMs",
      options.pendingTtlMs ?? defaults.pendingTtlMs,
      "milliseconds",
    ),
    isNotSent: options.isNotSent ?? provesNothingWasSent,
    onRecordError: options.onRecordError ?? ignoreRecordError,
    now: options.now ?? Date.now,
  };
}

/**
 * Sends a message with an `idempotencyKey` at most once per key: a repeat
 * returns the first send's result instead of sending again. A send without
 * a key passes straight through. Providers take no such key themselves, so
 * the dedupe happens here, against `store`.
 */
export function withEmailIdempotency(
  port: EmailPort,
  options: EmailIdempotencyOptions,
): EmailPort {
  const defaults = EMAIL_IDEMPOTENCY_DEFAULTS;
  const settings = resolveSettings(options);
  const rules: KeyRules = {
    maxLength: positive(
      "maxKeyLength",
      options.maxKeyLength ?? defaults.maxKeyLength,
      "characters",
    ),
    prefix: options.keyPrefix ?? defaults.keyPrefix,
  };
  return {
    async send(input) {
      if (input.idempotencyKey === undefined) return port.send(input);
      const storeKey = storeKeyFor(input.idempotencyKey, rules);
      return sendOnce(port, input, storeKey, settingsFor(input, settings));
    },
  };
}
