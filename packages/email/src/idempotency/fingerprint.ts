import type { SendEmailInput } from "../email-port";

function sortedHeaders(
  headers: Record<string, string> | undefined,
): [string, string][] {
  // Code-unit order, not localeCompare: every runtime sharing a store must
  // compute the same fingerprint.
  return Object.entries(headers ?? {}).sort(([a], [b]) => (a < b ? -1 : 1));
}

/** A SHA-256 of everything that makes the message what it is; the key itself is left out. */
export async function messageFingerprint(
  input: SendEmailInput,
): Promise<string> {
  const canonical = JSON.stringify([
    input.to,
    input.subject,
    input.html,
    input.text ?? null,
    input.from?.address ?? null,
    input.from?.name ?? null,
    input.replyTo ?? null,
    sortedHeaders(input.headers),
  ]);
  const digest = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(canonical),
  );
  return Array.from(new Uint8Array(digest), (byte) =>
    byte.toString(16).padStart(2, "0"),
  ).join("");
}
