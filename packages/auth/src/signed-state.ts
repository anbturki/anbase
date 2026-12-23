import { createHmac, timingSafeEqual } from "node:crypto";

interface SignedEnvelope<T> {
  payload: T;
  expiresAt: number;
}

function sign(body: string, secret: string): string {
  return createHmac("sha256", secret).update(body).digest("base64url");
}

export function signPayload<T>(
  secret: string,
  payload: T,
  ttlMs: number,
): string {
  const envelope: SignedEnvelope<T> = {
    payload,
    expiresAt: Date.now() + ttlMs,
  };
  const body = Buffer.from(JSON.stringify(envelope), "utf8").toString(
    "base64url",
  );
  return `${body}.${sign(body, secret)}`;
}

export function verifyPayload<T>(secret: string, signed: string): T | null {
  const parts = signed.split(".");
  if (parts.length !== 2) {
    return null;
  }
  const [body, signature] = parts as [string, string];

  const expected = Buffer.from(sign(body, secret));
  const actual = Buffer.from(signature);
  if (expected.length !== actual.length || !timingSafeEqual(expected, actual)) {
    return null;
  }

  let envelope: SignedEnvelope<T>;
  try {
    envelope = JSON.parse(
      Buffer.from(body, "base64url").toString("utf8"),
    ) as SignedEnvelope<T>;
  } catch {
    return null;
  }

  if (envelope.expiresAt < Date.now()) {
    return null;
  }

  return envelope.payload;
}
