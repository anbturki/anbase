import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";

const AES_256_GCM = "aes-256-gcm";
const KEY_BYTES = 32;
const IV_BYTES = 12;
const SERIALIZED_PART_COUNT = 3;

export class SecretCipherError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "SecretCipherError";
  }
}

export interface SecretCipher {
  encrypt(plaintext: string): string;
  decrypt(ciphertext: string): string;
}

function decodeKey(keyBase64: string): Buffer {
  const key = Buffer.from(keyBase64, "base64");
  if (key.length !== KEY_BYTES) {
    throw new SecretCipherError(
      `SecretCipher requires a ${KEY_BYTES}-byte AES-256 key encoded as base64`,
    );
  }
  return key;
}

/** Base64's alphabet (A-Za-z0-9+/=) has no dot, so joining on "." is unambiguous. */
export function createSecretCipher(keyBase64: string): SecretCipher {
  const key = decodeKey(keyBase64);

  return {
    encrypt(plaintext: string): string {
      const iv = randomBytes(IV_BYTES);
      const cipher = createCipheriv(AES_256_GCM, key, iv);
      const ciphertext = Buffer.concat([
        cipher.update(plaintext, "utf8"),
        cipher.final(),
      ]);
      const authTag = cipher.getAuthTag();
      return [
        iv.toString("base64"),
        authTag.toString("base64"),
        ciphertext.toString("base64"),
      ].join(".");
    },

    decrypt(ciphertext: string): string {
      const parts = ciphertext.split(".");
      if (parts.length !== SERIALIZED_PART_COUNT) {
        throw new SecretCipherError(
          "SecretCipher ciphertext must have three dot-separated parts",
        );
      }
      const [ivPart, authTagPart, bodyPart] = parts as [string, string, string];
      try {
        const iv = Buffer.from(ivPart, "base64");
        const authTag = Buffer.from(authTagPart, "base64");
        const body = Buffer.from(bodyPart, "base64");
        const decipher = createDecipheriv(AES_256_GCM, key, iv);
        decipher.setAuthTag(authTag);
        return Buffer.concat([
          decipher.update(body),
          decipher.final(),
        ]).toString("utf8");
      } catch {
        throw new SecretCipherError(
          "SecretCipher failed to decrypt ciphertext",
        );
      }
    },
  };
}
