import { describe, expect, test } from "bun:test";
import { signPayload, verifyPayload } from "../src/index";

interface StatePayload {
  userId: string;
  redirectUri: string;
}

describe("signPayload / verifyPayload", () => {
  const secret = "s3cret";
  const payload: StatePayload = {
    userId: "u1",
    redirectUri: "https://app.example/callback",
  };

  test("round-trips a payload within its TTL", () => {
    const signed = signPayload(secret, payload, 60_000);
    expect(verifyPayload<StatePayload>(secret, signed)).toEqual(payload);
  });

  test("returns null for an expired payload", () => {
    const signed = signPayload(secret, payload, -1);
    expect(verifyPayload<StatePayload>(secret, signed)).toBeNull();
  });

  test("returns null when the signature does not match the secret", () => {
    const signed = signPayload(secret, payload, 60_000);
    expect(verifyPayload<StatePayload>("wrong-secret", signed)).toBeNull();
  });

  test("returns null for a tampered payload", () => {
    const signed = signPayload(secret, payload, 60_000);
    const [body, signature] = signed.split(".");
    const tamperedBody = Buffer.from(
      JSON.stringify({ ...payload, userId: "attacker" }),
    ).toString("base64url");
    expect(
      verifyPayload<StatePayload>(secret, `${tamperedBody}.${signature}`),
    ).toBeNull();
    expect(body).toBeDefined();
  });

  test("returns null for a malformed string", () => {
    expect(
      verifyPayload<StatePayload>(secret, "not-a-signed-value"),
    ).toBeNull();
    expect(verifyPayload<StatePayload>(secret, "")).toBeNull();
  });

  test("does not distinguish an expired payload from a tampered one", () => {
    const expired = signPayload(secret, payload, -1);
    const tampered = `${expired.split(".")[0]}.wrong-signature`;
    expect(verifyPayload<StatePayload>(secret, expired)).toBeNull();
    expect(verifyPayload<StatePayload>(secret, tampered)).toBeNull();
  });
});
