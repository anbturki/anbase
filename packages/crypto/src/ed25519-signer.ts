import {
  createPrivateKey,
  createPublicKey,
  type KeyObject,
  sign as signBytes,
  verify as verifyBytes,
} from "node:crypto";

const SEED_BYTES = 32;

/**
 * Empirically derived: generated two ed25519 keypairs, exported each private
 * key as PKCS8 DER, and diffed the byte buffers. Bytes 0-15 were identical
 * across both runs; the trailing 32 bytes varied - that span is the raw seed
 * (RFC 8410 s7), and these 16 bytes are the fixed ASN.1 prefix that precedes
 * it, with no trailing suffix. Verified by wrapping a real generated seed
 * with this prefix, reconstructing the key via `createPrivateKey`, and
 * confirming it signs/verifies identically to the original, unwrapped key.
 */
const PKCS8_ED25519_PREFIX = Buffer.from(
  "302e020100300506032b657004220420",
  "hex",
);

export class Ed25519SignerError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "Ed25519SignerError";
  }
}

export type SignedPayload = { signature: string; signedAtMs: number };

export interface Ed25519Signer {
  sign(payload: string): SignedPayload;
  verify(payload: string, signed: SignedPayload): boolean;
}

function decodeSeed(seedBase64: string): Buffer {
  const seed = Buffer.from(seedBase64, "base64");
  if (seed.length !== SEED_BYTES) {
    throw new Ed25519SignerError(
      `Ed25519Signer requires a ${SEED_BYTES}-byte raw seed encoded as base64`,
    );
  }
  return seed;
}

function wrapSeedAsPkcs8PrivateKey(seed: Buffer): KeyObject {
  const der = Buffer.concat([PKCS8_ED25519_PREFIX, seed]);
  return createPrivateKey({ key: der, format: "der", type: "pkcs8" });
}

export function createEd25519Signer(seedBase64: string): Ed25519Signer {
  const seed = decodeSeed(seedBase64);
  const privateKey = wrapSeedAsPkcs8PrivateKey(seed);
  const publicKey = createPublicKey(privateKey);

  return {
    sign(payload: string): SignedPayload {
      const signature = signBytes(
        null,
        Buffer.from(payload, "utf8"),
        privateKey,
      );
      return {
        signature: signature.toString("base64"),
        signedAtMs: Date.now(),
      };
    },

    verify(payload: string, signed: SignedPayload): boolean {
      try {
        const signature = Buffer.from(signed.signature, "base64");
        return verifyBytes(
          null,
          Buffer.from(payload, "utf8"),
          publicKey,
          signature,
        );
      } catch {
        return false;
      }
    },
  };
}
