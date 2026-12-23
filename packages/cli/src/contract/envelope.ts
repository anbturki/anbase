import type { CliError, CliMissingFlag, CliNextStep } from "./cli-error";
import type { CliErrorCode } from "./codes";
import type { EnvelopeCommand } from "./commands";

/** Bumped only on a breaking change to the envelope; consumers ignore keys they do not know. */
export const ENVELOPE_VERSION = 1;

export type EnvelopeData = Readonly<Record<string, unknown>>;

export interface CliErrorObject {
  code: CliErrorCode;
  message: string;
  param?: string;
  hint?: string;
  next?: readonly CliNextStep[];
  missing?: readonly CliMissingFlag[];
  suggestion?: string;
}

export interface SuccessEnvelope {
  v: typeof ENVELOPE_VERSION;
  ok: true;
  command?: EnvelopeCommand;
  data: EnvelopeData;
}

export interface FailureEnvelope {
  v: typeof ENVELOPE_VERSION;
  ok: false;
  command?: EnvelopeCommand;
  error: CliErrorObject;
  /** A command that ran and found problems (a check, a blocked plan) still returns what it found. */
  data?: EnvelopeData;
}

export type Envelope = SuccessEnvelope | FailureEnvelope;

export function errorObject(error: CliError): CliErrorObject {
  return {
    code: error.code,
    message: error.message,
    param: error.param,
    hint: error.hint,
    next: error.next,
    missing: error.missing,
    suggestion: error.suggestion,
  };
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/**
 * Keys whose empty value is still information: an answer's `default: false`
 * or `default: []` is not the same as an answer with no default. `null` is
 * no default, so it is dropped like `undefined`.
 */
export const KEPT_WHEN_EMPTY_KEYS: readonly string[] = ["default"];

function keptAsIs(key: string, entry: unknown): boolean {
  const defined = entry !== undefined && entry !== null;
  return defined && KEPT_WHEN_EMPTY_KEYS.includes(key);
}

/**
 * Drops `undefined`, `null`, `false`, empty arrays and empty objects, at any
 * depth: in a payload, an absent key means empty or false. A key in
 * `KEPT_WHEN_EMPTY_KEYS` keeps any value but `undefined` and `null`.
 */
export function omitEmpty(value: unknown): unknown {
  if (value === undefined || value === null || value === false) {
    return undefined;
  }
  if (Array.isArray(value)) {
    const items = value.map(omitEmpty).filter((item) => item !== undefined);
    if (!items.length) return undefined;
    return items;
  }
  if (!isPlainObject(value)) return value;
  const kept: Record<string, unknown> = {};
  for (const [key, entry] of Object.entries(value)) {
    if (keptAsIs(key, entry)) {
      kept[key] = entry;
      continue;
    }
    const pruned = omitEmpty(entry);
    if (pruned !== undefined) kept[key] = pruned;
  }
  if (!Object.keys(kept).length) return undefined;
  return kept;
}

function payloadOf(envelope: Envelope): Record<string, unknown> {
  if (envelope.ok) return { data: omitEmpty(envelope.data) ?? {} };
  return { error: omitEmpty(envelope.error), data: omitEmpty(envelope.data) };
}

/** One JSON document: compact, or indented by two spaces when it is read at a terminal. */
export function serializeEnvelope(
  envelope: Envelope,
  options: { pretty: boolean },
): string {
  const document = {
    v: envelope.v,
    ok: envelope.ok,
    command: envelope.command,
    ...payloadOf(envelope),
  };
  if (options.pretty) return JSON.stringify(document, null, 2);
  return JSON.stringify(document);
}
