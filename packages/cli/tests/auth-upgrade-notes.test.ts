import { describe, expect, test } from "bun:test";
import { pendingChanges } from "@anbase/scaffold";
import authModule from "../src/modules/auth";

function recordedAt(version: string) {
  return {
    modules: {
      auth: { version, appliedAt: "2026-10-05T00:00:00.000Z", answers: {} },
    },
  };
}

describe("auth's notes for a create-once project", () => {
  test("a project on auth 0.14.0 is told what to change by hand for 0.15.0", () => {
    const pending = pendingChanges([authModule], recordedAt("0.14.0"));
    expect(pending.map(({ change }) => change.version)).toEqual([
      "0.15.0",
      "0.17.0",
      "0.18.0",
      "0.20.0",
      "0.23.0",
      "0.26.0",
      "0.26.1",
    ]);
    expect(pending[0]?.change.steps?.join("\n")).toContain(
      "bun remove @elysiajs/cors in apps/backend",
    );
  });

  test("a project on 0.15.0 is told about 0.17.0's organization changes", () => {
    const pending = pendingChanges([authModule], recordedAt("0.15.0"));
    expect(pending.map(({ change }) => change.version)).toEqual([
      "0.17.0",
      "0.18.0",
      "0.20.0",
      "0.23.0",
      "0.26.0",
      "0.26.1",
    ]);
    expect(pending[0]?.change.steps?.join("\n")).toContain(
      "ORGANIZATION_NAME_TOO_LONG",
    );
  });

  test("a project on 0.17.0 is told about the optional rate limit scale", () => {
    const pending = pendingChanges([authModule], recordedAt("0.17.0"));
    expect(pending.map(({ change }) => change.version)).toEqual([
      "0.18.0",
      "0.20.0",
      "0.23.0",
      "0.26.0",
      "0.26.1",
    ]);
    expect(pending[0]?.change.steps?.join("\n")).toContain("scaledRateLimit");
  });

  test("a project on 0.18.0 is told about the server-only organization rows", () => {
    const pending = pendingChanges([authModule], recordedAt("0.18.0"));
    expect(pending.map(({ change }) => change.version)).toEqual([
      "0.20.0",
      "0.23.0",
      "0.26.0",
      "0.26.1",
    ]);
    expect(pending[0]?.change.steps?.join("\n")).toContain(
      "auditPersonalOrganization",
    );
  });

  test("a project on 0.21.0 is told about MCP table names and the combined check", () => {
    const pending = pendingChanges([authModule], recordedAt("0.21.0"));
    expect(pending.map(({ change }) => change.version)).toEqual([
      "0.23.0",
      "0.26.0",
      "0.26.1",
    ]);
    expect(pending[0]?.change.steps?.join("\n")).toContain(
      "apps/backend/src/lib/mcp-auth.ts",
    );
  });

  test("a project on 0.24.0 is told about the sign-in email safeguards", () => {
    const pending = pendingChanges([authModule], recordedAt("0.24.0"));
    expect(pending.map(({ change }) => change.version)).toEqual([
      "0.26.0",
      "0.26.1",
    ]);
    expect(pending[0]?.change.steps?.join("\n")).toContain(
      "apps/backend/src/lib/auth-email-limit.ts",
    );
  });

  test("a project on 0.26.0 is told to move better-auth to the fixed release", () => {
    const pending = pendingChanges([authModule], recordedAt("0.26.0"));
    expect(pending.map(({ change }) => change.version)).toEqual(["0.26.1"]);
    expect(pending[0]?.change.summary).toContain("GHSA-965c-763c-88jm");
    expect(pending[0]?.change.steps?.[0]).toBe(
      "apps/backend and apps/client: bun add 'better-auth@^1.7.7' '@better-auth/api-key@^1.7.7' '@better-auth/mcp@1.7.7' '@better-auth/oauth-provider@1.7.7' '@better-auth/passkey@1.7.7', naming only the @better-auth/* packages that workspace declares, then commit bun.lock",
    );
  });

  test("a project already on 0.26.1 has nothing to do", () => {
    expect(pendingChanges([authModule], recordedAt("0.26.1"))).toEqual([]);
  });
});
