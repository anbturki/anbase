import { describe, expect, test } from "bun:test";
import { UnprocessableError } from "@anbase/errors";
import type { AuditEventInput } from "../src/audit-event";
import { DEFAULT_AUDIT_POLICY, resolveAuditPolicy } from "../src/audit-policy";
import { prepareAuditEvent } from "../src/prepare-event";
import { DEFAULT_AUDIT_REDACTION_CENSOR } from "../src/redaction";

const baseEvent: AuditEventInput = {
  action: "document.updated",
  actor: { kind: "user", id: "user_1" },
  scopeId: "scope_1",
  surface: "http",
  requestId: "req_1",
};

function issuesOf(run: () => unknown) {
  try {
    run();
  } catch (error) {
    if (error instanceof UnprocessableError) return error.issues;
    throw error;
  }
  throw new Error("expected an UnprocessableError");
}

describe("prepareAuditEvent defaults", () => {
  test("fills targets, version, metadata and the idempotency key", () => {
    const prepared = prepareAuditEvent(baseEvent, resolveAuditPolicy());
    expect(prepared).toEqual({
      action: "document.updated",
      actor: { kind: "user", id: "user_1" },
      targets: [],
      scopeId: "scope_1",
      surface: "http",
      requestId: "req_1",
      version: DEFAULT_AUDIT_POLICY.defaultVersion,
      occurredAt: undefined,
      metadata: {},
      idempotencyKey: null,
    });
  });

  test("defaultVersion sets the version of events that name none", () => {
    const policy = resolveAuditPolicy({ defaultVersion: 3 });
    expect(prepareAuditEvent(baseEvent, policy).version).toBe(3);
    expect(
      prepareAuditEvent({ ...baseEvent, version: 2 }, policy).version,
    ).toBe(2);
  });

  test("drops extra properties from actor and targets", () => {
    const actor = { kind: "user", id: "u", email: "someone@example.com" };
    const prepared = prepareAuditEvent(
      { ...baseEvent, actor, targets: [{ ...actor }] },
      resolveAuditPolicy(),
    );
    expect(prepared.actor).toEqual({ kind: "user", id: "u" });
    expect(prepared.targets).toEqual([{ kind: "user", id: "u" }]);
  });
});

describe("redaction", () => {
  test("redacts the logger's secret keys at any depth, ignoring case", () => {
    const prepared = prepareAuditEvent(
      {
        ...baseEvent,
        metadata: {
          Authorization: "Bearer abc",
          request: { headers: { cookie: "sid=1", "set-cookie": "sid=2" } },
          changes: [{ field: "name", apiKey: "k", tokenCount: 3 }],
          password: "p",
        },
      },
      resolveAuditPolicy(),
    );
    expect(prepared.metadata).toEqual({
      Authorization: DEFAULT_AUDIT_REDACTION_CENSOR,
      request: {
        headers: {
          cookie: DEFAULT_AUDIT_REDACTION_CENSOR,
          "set-cookie": DEFAULT_AUDIT_REDACTION_CENSOR,
        },
      },
      changes: [
        {
          field: "name",
          apiKey: DEFAULT_AUDIT_REDACTION_CENSOR,
          tokenCount: 3,
        },
      ],
      password: DEFAULT_AUDIT_REDACTION_CENSOR,
    });
  });

  test("redactKeys adds keys and keeps the defaults", () => {
    const prepared = prepareAuditEvent(
      {
        ...baseEvent,
        metadata: { ssn: "123", nested: { SSN: "4" }, token: "t" },
      },
      resolveAuditPolicy({ redactKeys: ["ssn"], redactionCensor: "***" }),
    );
    expect(prepared.metadata).toEqual({
      ssn: "***",
      nested: { SSN: "***" },
      token: "***",
    });
  });

  test("strips CR and LF from metadata keys and strings", () => {
    const prepared = prepareAuditEvent(
      {
        ...baseEvent,
        metadata: { "no\r\nte": "line1\r\nFAKE entry", list: ["a\nb"] },
      },
      resolveAuditPolicy(),
    );
    expect(prepared.metadata).toEqual({
      note: "line1FAKE entry",
      list: ["ab"],
    });
  });

  test("keeps JSON.stringify's shape for dates, undefined and nulls", () => {
    const at = new Date("2026-01-02T03:04:05.678Z");
    const prepared = prepareAuditEvent(
      {
        ...baseEvent,
        metadata: { at, missing: undefined, gap: [undefined, null], ok: true },
      },
      resolveAuditPolicy(),
    );
    expect(prepared.metadata).toEqual({
      at: "2026-01-02T03:04:05.678Z",
      gap: [null, null],
      ok: true,
    });
  });
});

describe("rejection", () => {
  test("metadata over metadataMaxBytes is rejected with an UnprocessableError", () => {
    const policy = resolveAuditPolicy({ metadataMaxBytes: 32 });
    const fits = { note: "x".repeat(10) };
    expect(
      prepareAuditEvent({ ...baseEvent, metadata: fits }, policy).metadata,
    ).toEqual(fits);

    const issues = issuesOf(() =>
      prepareAuditEvent(
        { ...baseEvent, metadata: { note: "x".repeat(40) } },
        policy,
      ),
    );
    expect(issues).toEqual([
      { path: "metadata", message: "Must serialize to at most 32 bytes." },
    ]);
  });

  test("the default cap is 16 KiB, measured in UTF-8 bytes", () => {
    const policy = resolveAuditPolicy();
    const overhead = JSON.stringify({ note: "" }).length;
    const exact = {
      note: "x".repeat(DEFAULT_AUDIT_POLICY.metadataMaxBytes - overhead),
    };
    expect(() =>
      prepareAuditEvent({ ...baseEvent, metadata: exact }, policy),
    ).not.toThrow();

    const multibyte = {
      note: "é".repeat(DEFAULT_AUDIT_POLICY.metadataMaxBytes / 2),
    };
    expect(() =>
      prepareAuditEvent({ ...baseEvent, metadata: multibyte }, policy),
    ).toThrow(UnprocessableError);
  });

  test("the cap applies after redaction", () => {
    const policy = resolveAuditPolicy({ metadataMaxBytes: 40 });
    const prepared = prepareAuditEvent(
      { ...baseEvent, metadata: { secret: "s".repeat(500) } },
      policy,
    );
    expect(prepared.metadata).toEqual({
      secret: DEFAULT_AUDIT_REDACTION_CENSOR,
    });
  });

  test("identifiers with line breaks, empty or too long are rejected, never rewritten", () => {
    const issues = issuesOf(() =>
      prepareAuditEvent(
        {
          ...baseEvent,
          action: "",
          actor: { kind: "user", id: "a\nb" },
          targets: [{ kind: "doc", id: "x".repeat(20) }],
          surface: "http\r",
          idempotencyKey: "",
        },
        resolveAuditPolicy({ maxFieldLength: 10 }),
      ),
    );
    expect(issues).toEqual([
      { path: "action", message: "Must not be empty." },
      { path: "actor.id", message: "Must not contain a line break." },
      { path: "targets[0].id", message: "Must be at most 10 characters." },
      { path: "surface", message: "Must not contain a line break." },
      { path: "idempotencyKey", message: "Must not be empty." },
    ]);
  });

  test("an empty scope id is rejected; null means unscoped", () => {
    expect(
      issuesOf(() =>
        prepareAuditEvent({ ...baseEvent, scopeId: "" }, resolveAuditPolicy()),
      ),
    ).toEqual([{ path: "scopeId", message: "Must not be empty." }]);
    expect(
      prepareAuditEvent({ ...baseEvent, scopeId: null }, resolveAuditPolicy())
        .scopeId,
    ).toBeNull();
  });

  test("scopeRequired rejects a null scope id", () => {
    const policy = resolveAuditPolicy();
    const unscoped = { ...baseEvent, scopeId: null };
    expect(
      issuesOf(() =>
        prepareAuditEvent(unscoped, policy, { scopeRequired: true }),
      ),
    ).toEqual([{ path: "scopeId", message: "Must not be null." }]);
    expect(
      prepareAuditEvent(baseEvent, policy, { scopeRequired: true }).scopeId,
    ).toBe("scope_1");
  });

  test("values with no JSON form are rejected by path", () => {
    const cycle: Record<string, unknown> = {};
    cycle.self = cycle;
    const issues = issuesOf(() =>
      prepareAuditEvent(
        {
          ...baseEvent,
          version: 0,
          occurredAt: new Date("nope"),
          metadata: {
            big: 1n,
            fn: () => 1,
            inf: Number.POSITIVE_INFINITY,
            cycle,
            map: new Map(),
          },
        },
        resolveAuditPolicy(),
      ),
    );
    expect(issues).toEqual([
      { path: "version", message: "Must be a positive integer." },
      { path: "occurredAt", message: "Must be a valid date." },
      { path: "metadata.big", message: "Must be a JSON value." },
      { path: "metadata.fn", message: "Must be a JSON value." },
      { path: "metadata.inf", message: "Must be a finite number." },
      { path: "metadata.cycle.self", message: "Must not contain a cycle." },
      { path: "metadata.map", message: "Must be a JSON value." },
    ]);
  });

  test("a shared object that is not a cycle is kept", () => {
    const shared = { a: 1 };
    const prepared = prepareAuditEvent(
      { ...baseEvent, metadata: { left: shared, right: shared } },
      resolveAuditPolicy(),
    );
    expect(prepared.metadata).toEqual({ left: { a: 1 }, right: { a: 1 } });
  });
});

describe("metadata shape limits", () => {
  test("nesting deeper than metadataMaxDepth is rejected", () => {
    const nested = (depth: number): Record<string, unknown> =>
      depth === 1 ? { leaf: true } : { next: nested(depth - 1) };
    const policy = resolveAuditPolicy({ metadataMaxDepth: 3 });
    expect(() =>
      prepareAuditEvent({ ...baseEvent, metadata: nested(3) }, policy),
    ).not.toThrow();
    expect(
      issuesOf(() =>
        prepareAuditEvent({ ...baseEvent, metadata: nested(4) }, policy),
      ),
    ).toEqual([
      {
        path: "metadata.next.next.next",
        message: "Must nest at most 3 levels.",
      },
    ]);
  });

  test("the default depth limit turns a pathological payload into a validation error", () => {
    let deep: Record<string, unknown> = {};
    for (let index = 0; index < 100_000; index += 1) deep = { deep };
    expect(() =>
      prepareAuditEvent({ ...baseEvent, metadata: deep }, resolveAuditPolicy()),
    ).toThrow(UnprocessableError);
  });

  test("a __proto__ key is kept as data and never changes the prototype", () => {
    const metadata = JSON.parse('{"__proto__": {"polluted": true}, "a": 1}');
    const prepared = prepareAuditEvent(
      { ...baseEvent, metadata },
      resolveAuditPolicy(),
    );
    expect(JSON.parse(JSON.stringify(prepared.metadata))).toEqual(metadata);
    expect(Object.getPrototypeOf(prepared.metadata)).toBe(Object.prototype);
    expect(Object.hasOwn(prepared.metadata, "__proto__")).toBe(true);
  });
});

describe("resolveAuditPolicy", () => {
  test("refuses limits that are not positive integers", () => {
    expect(() => resolveAuditPolicy({ metadataMaxBytes: 0 })).toThrow(
      /metadataMaxBytes/,
    );
    expect(() => resolveAuditPolicy({ maxFieldLength: 1.5 })).toThrow(
      /maxFieldLength/,
    );
    expect(() => resolveAuditPolicy({ defaultVersion: -1 })).toThrow(
      /defaultVersion/,
    );
  });
});
