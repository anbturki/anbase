import { describe, expect, test } from "bun:test";
import { randomBytes } from "node:crypto";
import { createEd25519Signer, Ed25519SignerError } from "../src/index";

function randomSeedBase64(): string {
  return randomBytes(32).toString("base64");
}

describe("createEd25519Signer", () => {
  test("verifies a signature it produced over the same payload", () => {
    const signer = createEd25519Signer(randomSeedBase64());
    const signed = signer.sign("payload-to-sign");
    expect(signer.verify("payload-to-sign", signed)).toBe(true);
  });

  test("stamps signedAtMs with the current time", () => {
    const signer = createEd25519Signer(randomSeedBase64());
    const before = Date.now();
    const signed = signer.sign("payload");
    const after = Date.now();
    expect(signed.signedAtMs).toBeGreaterThanOrEqual(before);
    expect(signed.signedAtMs).toBeLessThanOrEqual(after);
  });

  test("rejects a tampered payload", () => {
    const signer = createEd25519Signer(randomSeedBase64());
    const signed = signer.sign("original-payload");
    expect(signer.verify("different-payload", signed)).toBe(false);
  });

  test("rejects a tampered signature", () => {
    const signer = createEd25519Signer(randomSeedBase64());
    const signed = signer.sign("payload");
    const tampered = Buffer.from(signed.signature, "base64");
    tampered[0] = (tampered[0] ?? 0) ^ 0xff;
    expect(
      signer.verify("payload", {
        signature: tampered.toString("base64"),
        signedAtMs: signed.signedAtMs,
      }),
    ).toBe(false);
  });

  test("returns false rather than throwing for a malformed signature", () => {
    const signer = createEd25519Signer(randomSeedBase64());
    expect(
      signer.verify("payload", {
        signature: "not-valid-base64-signature!!",
        signedAtMs: Date.now(),
      }),
    ).toBe(false);
  });

  test("rejects a signature produced by a different signer", () => {
    const signerA = createEd25519Signer(randomSeedBase64());
    const signerB = createEd25519Signer(randomSeedBase64());
    const signed = signerA.sign("shared-payload");
    expect(signerB.verify("shared-payload", signed)).toBe(false);
  });

  test("throws at construction for a wrong-length seed", () => {
    const shortSeed = randomBytes(16).toString("base64");
    expect(() => createEd25519Signer(shortSeed)).toThrow(Ed25519SignerError);
  });
});
