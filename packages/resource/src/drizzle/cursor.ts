import type { KeysetCursor, KeysetCursorCodec } from "@anbase/db";

interface CursorPayload {
  readonly s: string | number;
  readonly i: string;
}

// btoa/atob over UTF-8 bytes, so it runs where Buffer does not (edge runtimes).
function toBase64Url(text: string): string {
  const bytes = new TextEncoder().encode(text);
  const binary = Array.from(bytes, (byte) => String.fromCharCode(byte)).join(
    "",
  );
  return btoa(binary)
    .replaceAll("+", "-")
    .replaceAll("/", "_")
    .replace(/=+$/, "");
}

function fromBase64Url(encoded: string): string {
  const binary = atob(encoded.replaceAll("-", "+").replaceAll("_", "/"));
  const bytes = Uint8Array.from(binary, (char) => char.charCodeAt(0));
  return new TextDecoder().decode(bytes);
}

function isPayload(value: unknown): value is CursorPayload {
  if (typeof value !== "object" || value === null) return false;
  const id = Reflect.get(value, "i");
  const sort = Reflect.get(value, "s");
  const sortIsValue = typeof sort === "string" || typeof sort === "number";
  return typeof id === "string" && id !== "" && sortIsValue;
}

/**
 * The default cursor: base64url JSON of the last row's sort value and id.
 * It holds only values the caller already received, and the scope filter
 * still applies to the next page, so a forged cursor reaches nothing more.
 * Pass `@anbase/db`'s `createKeysetCursorCodec(key)` for an encrypted one.
 */
export const plainCursorCodec: KeysetCursorCodec = {
  encode(cursor) {
    const payload: CursorPayload = { s: cursor.sortValue, i: cursor.id };
    return toBase64Url(JSON.stringify(payload));
  },
  decode<TSortValue extends string | number>(
    raw: string,
    parseSortValue: (value: string) => TSortValue,
  ): KeysetCursor<TSortValue> | null {
    try {
      const decoded: unknown = JSON.parse(fromBase64Url(raw));
      if (!isPayload(decoded)) return null;
      return { sortValue: parseSortValue(String(decoded.s)), id: decoded.i };
    } catch {
      return null;
    }
  },
};
