import { describe, expect, test } from "bun:test";
import { randomBytes } from "node:crypto";
import { createHmacDigest, HmacDigestError } from "../src/index";

function randomKeyBase64(): string {
  return randomBytes(32).toString("base64");
}

describe("createHmacDigest", () => {
  test("verifies a digest it produced for the same secret", () => {
    const hasher = createHmacDigest(randomKeyBase64());
    const digested = hasher.digest("api-key-value");
    expect(hasher.verify("api-key-value", digested)).toBe(true);
  });

  test("produces the same digest for the same secret across calls", () => {
    const hasher = createHmacDigest(randomKeyBase64());
    const first = hasher.digest("same-secret");
    const second = hasher.digest("same-secret");
    expect(first.digest).toBe(second.digest);
  });

  test("stamps the digest with a hashVersion", () => {
    const hasher = createHmacDigest(randomKeyBase64());
    const digested = hasher.digest("value");
    expect(digested.hashVersion).toBe("hmac-sha256-v1");
  });

  test("rejects a different secret", () => {
    const hasher = createHmacDigest(randomKeyBase64());
    const digested = hasher.digest("original-secret");
    expect(hasher.verify("different-secret", digested)).toBe(false);
  });

  test("rejects a tampered digest", () => {
    const hasher = createHmacDigest(randomKeyBase64());
    const digested = hasher.digest("secret");
    const tampered = Buffer.from(digested.digest, "base64");
    tampered[0] = (tampered[0] ?? 0) ^ 0xff;
    expect(
      hasher.verify("secret", {
        digest: tampered.toString("base64"),
        hashVersion: digested.hashVersion,
      }),
    ).toBe(false);
  });

  test("rejects a digest string with trailing characters appended after valid base64 padding", () => {
    const hasher = createHmacDigest(randomKeyBase64());
    const digested = hasher.digest("secret");
    expect(
      hasher.verify("secret", {
        digest: `${digested.digest}tampered`,
        hashVersion: digested.hashVersion,
      }),
    ).toBe(false);
  });

  test("rejects a digest string with characters spliced into the middle", () => {
    const hasher = createHmacDigest(randomKeyBase64());
    const digested = hasher.digest("secret");
    const spliced = `${digested.digest.slice(0, 10)}!!${digested.digest.slice(10)}`;
    expect(
      hasher.verify("secret", {
        digest: spliced,
        hashVersion: digested.hashVersion,
      }),
    ).toBe(false);
  });

  test("returns false rather than throwing for a malformed digest", () => {
    const hasher = createHmacDigest(randomKeyBase64());
    expect(
      hasher.verify("secret", {
        digest: "not-valid-base64-digest!!",
        hashVersion: "hmac-sha256-v1",
      }),
    ).toBe(false);
  });

  test("rejects a mismatched hashVersion", () => {
    const hasher = createHmacDigest(randomKeyBase64());
    const digested = hasher.digest("secret");
    expect(
      hasher.verify("secret", { ...digested, hashVersion: "future-v2" }),
    ).toBe(false);
  });

  test("rejects a digest produced by a different key", () => {
    const hasherA = createHmacDigest(randomKeyBase64());
    const hasherB = createHmacDigest(randomKeyBase64());
    const digested = hasherA.digest("shared-secret");
    expect(hasherB.verify("shared-secret", digested)).toBe(false);
  });

  test("throws at construction for a wrong-length key", () => {
    const shortKey = randomBytes(16).toString("base64");
    expect(() => createHmacDigest(shortKey)).toThrow(HmacDigestError);
  });

  test("does not echo the supplied key material in the construction error", () => {
    const shortKey = "c2hvcnQ=";
    try {
      createHmacDigest(shortKey);
      throw new Error("expected createHmacDigest to throw");
    } catch (error) {
      expect(error).toBeInstanceOf(HmacDigestError);
      expect((error as Error).message).not.toContain(shortKey);
    }
  });
});
