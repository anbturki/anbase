import { describe, expect, test } from "bun:test";
import { UnauthenticatedError } from "@anbase/errors";
import {
  InvalidCredentialsError,
  isActiveSession,
  parseTrustedOrigins,
  SessionExpiredError,
} from "../src/index";

describe("parseTrustedOrigins", () => {
  test("splits, trims and de-duplicates", () => {
    expect(
      parseTrustedOrigins(" https://a.example , https://a.example "),
    ).toEqual(["https://a.example"]);
  });

  test("drops anything that is not a bare origin", () => {
    expect(parseTrustedOrigins("https://a.example/path,not-a-url,")).toEqual(
      [],
    );
  });

  test("an absent value yields no origins", () => {
    expect(parseTrustedOrigins(undefined)).toEqual([]);
  });
});

describe("isActiveSession", () => {
  const now = new Date("2026-01-01T00:00:00Z");

  test("an unexpired session is active", () => {
    const expiresAt = new Date("2026-01-02T00:00:00Z");
    expect(isActiveSession({ userId: "u1", expiresAt }, now)).toBe(true);
  });

  test("an expired session is not", () => {
    const expiresAt = new Date("2025-12-31T00:00:00Z");
    expect(isActiveSession({ userId: "u1", expiresAt }, now)).toBe(false);
  });

  test("no session is not", () => {
    expect(isActiveSession(null, now)).toBe(false);
  });
});

describe("SessionExpiredError", () => {
  test("is an UnauthenticatedError with status 401", () => {
    const error = new SessionExpiredError();
    expect(error).toBeInstanceOf(UnauthenticatedError);
    expect(error.status).toBe(401);
  });

  test("defaults to a non-empty message", () => {
    expect(new SessionExpiredError().message.length).toBeGreaterThan(0);
  });

  test("accepts a caller-supplied message", () => {
    expect(new SessionExpiredError("session s_1 expired").message).toBe(
      "session s_1 expired",
    );
  });
});

describe("InvalidCredentialsError", () => {
  test("is an UnauthenticatedError with status 401", () => {
    const error = new InvalidCredentialsError();
    expect(error).toBeInstanceOf(UnauthenticatedError);
    expect(error.status).toBe(401);
  });

  test("defaults to a non-empty message", () => {
    expect(new InvalidCredentialsError().message.length).toBeGreaterThan(0);
  });

  test("accepts a caller-supplied message", () => {
    expect(new InvalidCredentialsError("bad password").message).toBe(
      "bad password",
    );
  });
});
