import { describe, expect, test } from "bun:test";
import { randomBytes } from "node:crypto";
import { createSecretCipher, SecretCipherError } from "../src/index";

function randomKeyBase64(): string {
  return randomBytes(32).toString("base64");
}

describe("createSecretCipher", () => {
  test("round-trips a plaintext through encrypt and decrypt", () => {
    const cipher = createSecretCipher(randomKeyBase64());
    const ciphertext = cipher.encrypt("api-key-value");
    expect(cipher.decrypt(ciphertext)).toBe("api-key-value");
  });

  test("produces a different ciphertext each call via a random IV", () => {
    const cipher = createSecretCipher(randomKeyBase64());
    const first = cipher.encrypt("same-plaintext");
    const second = cipher.encrypt("same-plaintext");
    expect(first).not.toBe(second);
  });

  test("serializes as three dot-separated base64 parts", () => {
    const cipher = createSecretCipher(randomKeyBase64());
    const parts = cipher.encrypt("value").split(".");
    expect(parts).toHaveLength(3);
  });

  test("throws at construction for a wrong-length key", () => {
    const shortKey = randomBytes(16).toString("base64");
    expect(() => createSecretCipher(shortKey)).toThrow(SecretCipherError);
  });

  test("throws when the ciphertext does not have three parts", () => {
    const cipher = createSecretCipher(randomKeyBase64());
    expect(() => cipher.decrypt("only.two")).toThrow(SecretCipherError);
    expect(() => cipher.decrypt("no-dots-at-all")).toThrow(SecretCipherError);
  });

  test("throws when the IV part is tampered with", () => {
    const cipher = createSecretCipher(randomKeyBase64());
    const [iv, authTag, body] = cipher.encrypt("value").split(".") as [
      string,
      string,
      string,
    ];
    const tamperedIv = Buffer.from(iv, "base64");
    tamperedIv[0] = (tamperedIv[0] ?? 0) ^ 0xff;
    const tampered = [tamperedIv.toString("base64"), authTag, body].join(".");
    expect(() => cipher.decrypt(tampered)).toThrow(SecretCipherError);
  });

  test("throws when the auth tag part is tampered with", () => {
    const cipher = createSecretCipher(randomKeyBase64());
    const [iv, authTag, body] = cipher.encrypt("value").split(".") as [
      string,
      string,
      string,
    ];
    const tamperedTag = Buffer.from(authTag, "base64");
    tamperedTag[0] = (tamperedTag[0] ?? 0) ^ 0xff;
    const tampered = [iv, tamperedTag.toString("base64"), body].join(".");
    expect(() => cipher.decrypt(tampered)).toThrow(SecretCipherError);
  });

  test("throws when the ciphertext body part is tampered with", () => {
    const cipher = createSecretCipher(randomKeyBase64());
    const [iv, authTag, body] = cipher.encrypt("value").split(".") as [
      string,
      string,
      string,
    ];
    const tamperedBody = Buffer.from(body, "base64");
    tamperedBody[0] = (tamperedBody[0] ?? 0) ^ 0xff;
    const tampered = [iv, authTag, tamperedBody.toString("base64")].join(".");
    expect(() => cipher.decrypt(tampered)).toThrow(SecretCipherError);
  });

  test("throws when decrypting with the wrong key", () => {
    const cipher = createSecretCipher(randomKeyBase64());
    const other = createSecretCipher(randomKeyBase64());
    const ciphertext = cipher.encrypt("value");
    expect(() => other.decrypt(ciphertext)).toThrow(SecretCipherError);
  });

  test("does not echo the supplied key material in the construction error", () => {
    const shortKey = "c2hvcnQ=";
    try {
      createSecretCipher(shortKey);
      throw new Error("expected createSecretCipher to throw");
    } catch (error) {
      expect(error).toBeInstanceOf(SecretCipherError);
      expect((error as Error).message).not.toContain(shortKey);
    }
  });
});
