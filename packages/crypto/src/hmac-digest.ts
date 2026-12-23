import { createHmac, timingSafeEqual } from "node:crypto";

const HMAC_ALGORITHM = "sha256";
const KEY_BYTES = 32;

/**
 * Carried on every digest so a future algorithm change can still verify
 * digests produced by this version - never bump in place.
 */
const HASH_VERSION = "hmac-sha256-v1";

export class HmacDigestError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "HmacDigestError";
  }
}

export type HmacDigestResult = { digest: string; hashVersion: string };

export interface HmacDigest {
  digest(secret: string): HmacDigestResult;
  verify(secret: string, digested: HmacDigestResult): boolean;
}

function decodeKey(keyBase64: string): Buffer {
  const key = Buffer.from(keyBase64, "base64");
  if (key.length !== KEY_BYTES) {
    throw new HmacDigestError(
      `HmacDigest requires a ${KEY_BYTES}-byte HMAC key encoded as base64`,
    );
  }
  return key;
}

function computeDigest(key: Buffer, secret: string): Buffer {
  return createHmac(HMAC_ALGORITHM, key).update(secret, "utf8").digest();
}

/** One-way keyed digest for at-rest secret storage: hash, never decrypt. */
export function createHmacDigest(keyBase64: string): HmacDigest {
  const key = decodeKey(keyBase64);

  return {
    digest(secret: string): HmacDigestResult {
      return {
        digest: computeDigest(key, secret).toString("base64"),
        hashVersion: HASH_VERSION,
      };
    },

    verify(secret: string, digested: HmacDigestResult): boolean {
      if (digested.hashVersion !== HASH_VERSION) {
        return false;
      }
      try {
        const expected = computeDigest(key, secret);
        const actual = Buffer.from(digested.digest, "base64");
        if (
          actual.length !== expected.length ||
          actual.toString("base64") !== digested.digest
        ) {
          return false;
        }
        return timingSafeEqual(expected, actual);
      } catch {
        return false;
      }
    },
  };
}
