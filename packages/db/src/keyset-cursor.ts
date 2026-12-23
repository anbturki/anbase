import { createSecretCipher } from "@anbase/crypto";

export interface KeysetCursor<TSortValue extends string | number> {
  sortValue: TSortValue;
  id: string;
}

interface CursorPayload {
  s: string | number;
  i: string;
}

export interface KeysetCursorCodec {
  encode<TSortValue extends string | number>(
    cursor: KeysetCursor<TSortValue>,
  ): string;
  decode<TSortValue extends string | number>(
    raw: string,
    parseSortValue: (value: string) => TSortValue,
  ): KeysetCursor<TSortValue> | null;
}

function toPayload(value: unknown): CursorPayload | null {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    return null;
  }
  const { s, i } = value as Partial<CursorPayload>;
  if (typeof i !== "string" || i === "") return null;
  if (typeof s !== "string" && typeof s !== "number") return null;
  if (typeof s === "string" && s === "") return null;
  return { s, i };
}

/**
 * Opaque, authenticated cursors: AES-256-GCM (via `@anbase/crypto`'s
 * `createSecretCipher`) over the same `{s, i}` JSON payload the previous
 * plain-base64url codec exposed directly. A page token that decodes in a
 * browser console fails both halves of AIP-158 - "must not be
 * user-parseable" and "must not provide any form of authorization on its
 * own" (google.aip.dev/158) - encrypting rather than signing satisfies both
 * in one pass, where a signature alone would leave the payload readable.
 *
 * Rotating `keyBase64` invalidates every outstanding cursor - they decode to
 * `null`, which every caller already treats as "start from the first page,"
 * the same path a tampered cursor takes.
 */
export function createKeysetCursorCodec(keyBase64: string): KeysetCursorCodec {
  const cipher = createSecretCipher(keyBase64);

  return {
    encode(cursor) {
      const payload: CursorPayload = { s: cursor.sortValue, i: cursor.id };
      return cipher.encrypt(JSON.stringify(payload));
    },

    decode(raw, parseSortValue) {
      try {
        const payload = toPayload(JSON.parse(cipher.decrypt(raw)));
        if (!payload) return null;
        const sortValue = parseSortValue(String(payload.s));
        if (typeof sortValue === "number" && Number.isNaN(sortValue)) {
          return null;
        }
        return { sortValue, id: payload.i };
      } catch {
        return null;
      }
    },
  };
}
