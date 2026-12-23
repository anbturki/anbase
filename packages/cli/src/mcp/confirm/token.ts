import {
  createHash,
  createHmac,
  randomBytes,
  timingSafeEqual,
} from "node:crypto";
import { z } from "zod";
import {
  CONFIRMATION_REFUSAL,
  type ConfirmationBinding,
  type ConfirmationGate,
  type ConfirmationRefusal,
} from "./gate";

const KEY_BYTES = 32;
const TOKEN_SEPARATOR = ".";
const MS_PER_SECOND = 1000;
const HASH = "sha256";
const TOKEN_ENCODING = "base64url";
const MAX_TOKEN_CHARS = 256;

/** The argument the token travels in. */
export const CONFIRM_ARG = "confirm";

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** JSON with object keys sorted, so the same arguments always hash the same. */
export function canonicalJson(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(",")}]`;
  if (!isPlainObject(value)) return JSON.stringify(value) ?? "null";
  const entries = Object.keys(value)
    .filter((key) => value[key] !== undefined)
    .sort()
    .map((key) => `${JSON.stringify(key)}:${canonicalJson(value[key])}`);
  return `{${entries.join(",")}}`;
}

function digestOf(binding: ConfirmationBinding): string {
  return createHash(HASH).update(canonicalJson(binding)).digest("hex");
}

interface ParsedToken {
  issuedAt: number;
  mac: Buffer;
}

function parseToken(token: unknown): ParsedToken | undefined {
  if (typeof token !== "string") return undefined;
  const [issuedText, macText, ...rest] = token.split(TOKEN_SEPARATOR);
  const issuedAt = Number(issuedText);
  const wellFormed =
    !rest.length && Number.isSafeInteger(issuedAt) && macText !== undefined;
  if (!wellFormed) return undefined;
  return { issuedAt, mac: Buffer.from(macText, TOKEN_ENCODING) };
}

/**
 * HMAC tokens keyed by a secret this process generates: valid only for the
 * server that issued them, for `ttlSeconds`, and once.
 */
export function tokenConfirmationGate(
  ttlSeconds: number,
  now: () => number = Date.now,
  /** Spent tokens' MACs and when each would have expired; kept only until then. */
  spent: Map<string, number> = new Map(),
): ConfirmationGate {
  const key = randomBytes(KEY_BYTES);
  const nowSeconds = () => now() / MS_PER_SECOND;
  const sign = (issuedAt: number, digest: string) =>
    createHmac(HASH, key)
      .update(`${issuedAt}${TOKEN_SEPARATOR}${digest}`)
      .digest();

  function forgetExpired(): void {
    for (const [mac, expiresAt] of spent) {
      if (expiresAt < nowSeconds()) spent.delete(mac);
    }
  }

  function refusalOf(
    token: unknown,
    binding: ConfirmationBinding,
  ): ConfirmationRefusal | undefined {
    const parsed = parseToken(token);
    if (parsed === undefined) return CONFIRMATION_REFUSAL.malformed;
    if (nowSeconds() - parsed.issuedAt > ttlSeconds) {
      return CONFIRMATION_REFUSAL.expired;
    }
    const expected = sign(parsed.issuedAt, digestOf(binding));
    const sameLength = parsed.mac.length === expected.length;
    if (!sameLength || !timingSafeEqual(parsed.mac, expected)) {
      return CONFIRMATION_REFUSAL.mismatch;
    }
    const macKey = expected.toString(TOKEN_ENCODING);
    if (spent.has(macKey)) return CONFIRMATION_REFUSAL.reused;
    spent.set(macKey, parsed.issuedAt + ttlSeconds);
    return undefined;
  }

  return {
    proofShape: {
      [CONFIRM_ARG]: z
        .string()
        .max(MAX_TOKEN_CHARS)
        .optional()
        .describe(
          "The token a call without it returned in error.next, bound to these exact arguments and the plan shown then. Single use.",
        ),
    },
    challenge(binding) {
      const issuedAt = Math.floor(nowSeconds());
      const mac = sign(issuedAt, digestOf(binding)).toString(TOKEN_ENCODING);
      return { [CONFIRM_ARG]: `${issuedAt}${TOKEN_SEPARATOR}${mac}` };
    },
    presented: (args) => args[CONFIRM_ARG] !== undefined,
    verify(args, binding) {
      forgetExpired();
      return refusalOf(args[CONFIRM_ARG], binding);
    },
  };
}
