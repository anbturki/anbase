import { describe, expect, test } from "bun:test";
import type { KeysetPage } from "@anbase/db";
import { UnprocessableError } from "@anbase/errors";
import type {
  AuditEvent,
  AuditEventInput,
  AuditListQuery,
  AuditMetadata,
} from "../src/audit-event";
import { resolveAuditPolicy } from "../src/audit-policy";
import type { AuditPort } from "../src/audit-port";
import { extendAuditPort } from "../src/extend-audit-port";
import type { AuditPlugin } from "../src/extension-points";
import { prepareAuditEvent } from "../src/prepare-event";
import { DEFAULT_AUDIT_REDACTION_CENSOR } from "../src/redaction";

const EVENT: AuditEventInput = {
  action: "document.updated",
  actor: { kind: "user", id: "u1" },
  scopeId: "s1",
  surface: "http",
  requestId: "r1",
  metadata: { email: "person@example.com", token: "secret" },
};

interface FakeTransaction {
  readonly id: string;
}

// Runs the package's own validation and redaction, as every adapter does.
function preparingPort(): AuditPort<FakeTransaction> & {
  stored: AuditMetadata[];
  queries: AuditListQuery[];
  executors: (FakeTransaction | undefined)[];
} {
  const policy = resolveAuditPolicy();
  const stored: AuditMetadata[] = [];
  const queries: AuditListQuery[] = [];
  const executors: (FakeTransaction | undefined)[] = [];
  const page: KeysetPage<AuditEvent> = {
    items: [],
    nextCursor: null,
    hasMore: false,
  };
  return {
    stored,
    queries,
    executors,
    async append(event, options) {
      stored.push(prepareAuditEvent(event, policy).metadata);
      executors.push(options?.executor);
    },
    async list(query) {
      queries.push(query);
      return page;
    },
  };
}

describe("extendAuditPort", () => {
  test("returns the port itself when nothing extends it", () => {
    const port = preparingPort();
    expect(extendAuditPort(port, {})).toBe(port);
    expect(extendAuditPort(port, { overrides: {}, plugins: [] })).toBe(port);
  });

  test("redact rewrites metadata through next, and built-in redaction still applies after it", async () => {
    const port = preparingPort();
    const audit = extendAuditPort(port, {
      overrides: {
        redact: async (metadata, next) => {
          const masked = { ...metadata, email: "p***@example.com" };
          return next(masked);
        },
      },
    });
    await audit.append(EVENT);
    expect(port.stored).toEqual([
      { email: "p***@example.com", token: DEFAULT_AUDIT_REDACTION_CENSOR },
    ]);
  });

  test("a redact override cannot bring a default-redacted key back", async () => {
    const port = preparingPort();
    const audit = extendAuditPort(port, {
      overrides: { redact: async () => ({ password: "hunter2" }) },
    });
    await audit.append(EVENT);
    expect(port.stored).toEqual([{ password: DEFAULT_AUDIT_REDACTION_CENSOR }]);
  });

  test("hooks see the transaction the caller passed", async () => {
    const port = preparingPort();
    const transaction: FakeTransaction = { id: "tx-1" };
    const seen: (FakeTransaction | undefined)[] = [];
    const audit = extendAuditPort(port, {
      hooks: {
        beforeAppend: (_event, context) => void seen.push(context.executor),
        afterAppend: (_result, event) => void seen.push(event.executor),
      },
    });
    await audit.append(EVENT, { executor: transaction });
    expect(seen).toEqual([transaction, transaction]);
    expect(port.executors).toEqual([transaction]);
  });

  test("a plugin's beforeAppend adds metadata the built-in checks still validate", async () => {
    const enrich: AuditPlugin<FakeTransaction> = {
      id: "request-origin",
      hooks: {
        beforeAppend: (event) => ({
          ...event,
          metadata: { ...event.metadata, origin: "a\nb" },
        }),
      },
    };
    const port = preparingPort();
    const audit = extendAuditPort(port, { plugins: [enrich] });
    await audit.append(EVENT);
    expect(port.stored[0]?.origin).toBe("ab");
  });

  test("beforeList can pin the scope a caller lists", async () => {
    const port = preparingPort();
    const audit = extendAuditPort(port, {
      hooks: { beforeList: (query) => ({ ...query, scopeId: "s-owned" }) },
    });
    await audit.list({ scopeId: "s-other" });
    expect(port.queries).toEqual([{ scopeId: "s-owned" }]);
  });

  test("a beforeAppend refusal reaches the caller, and onError sees append", async () => {
    const port = preparingPort();
    const ops: string[] = [];
    const audit = extendAuditPort(port, {
      hooks: {
        beforeAppend: () => {
          throw new UnprocessableError([], "refused");
        },
        onError: (_error, event) => void ops.push(event.op),
      },
    });
    await expect(audit.append(EVENT)).rejects.toBeInstanceOf(
      UnprocessableError,
    );
    expect(ops).toEqual(["append"]);
    expect(port.stored).toEqual([]);
  });
});

describe("hooks after the write never see secrets", () => {
  const SECRET = { ...EVENT, metadata: { password: "hunter2", token: "t" } };
  const REDACTED = {
    password: DEFAULT_AUDIT_REDACTION_CENSOR,
    token: DEFAULT_AUDIT_REDACTION_CENSOR,
  };

  test("afterAppend sees the redacted metadata", async () => {
    const seen: unknown[] = [];
    const audit = extendAuditPort(preparingPort(), {
      hooks: {
        afterAppend: (_result, event) => void seen.push(event.input.metadata),
      },
    });
    await audit.append(SECRET);
    expect(seen).toEqual([REDACTED]);
  });

  test("onError sees the redacted metadata, after a refusal or a failed write", async () => {
    const seen: unknown[] = [];
    const record = (_error: unknown, event: { input: unknown }) => {
      if (typeof event.input === "object" && event.input !== null) {
        seen.push(Reflect.get(event.input, "metadata"));
      }
    };
    const refusing = extendAuditPort(preparingPort(), {
      hooks: {
        beforeAppend: () => {
          throw new Error("refused");
        },
        onError: record,
      },
    });
    await refusing.append(SECRET).catch(() => undefined);
    const failing: AuditPort = {
      append: async () => {
        throw new Error("database down");
      },
      list: preparingPort().list,
    };
    await extendAuditPort(failing, { hooks: { onError: record } })
      .append(SECRET)
      .catch(() => undefined);
    expect(seen).toEqual([REDACTED, REDACTED]);
  });

  test("the port's own redactKeys apply to what hooks see", async () => {
    const seen: unknown[] = [];
    const audit = extendAuditPort(
      preparingPort(),
      {
        hooks: {
          afterAppend: (_result, event) => void seen.push(event.input.metadata),
        },
      },
      { redactKeys: ["ssn"] },
    );
    await audit.append({ ...EVENT, metadata: { ssn: "123" } });
    expect(seen).toEqual([{ ssn: DEFAULT_AUDIT_REDACTION_CENSOR }]);
  });

  test("afterList sees the page the port returned", async () => {
    const pages: unknown[] = [];
    const audit = extendAuditPort(preparingPort(), {
      hooks: { afterList: (page) => void pages.push(page.items) },
    });
    await audit.list({ scopeId: "s1" });
    expect(pages).toEqual([[]]);
  });
});

describe("hooks see the project's own redact, whatever stopped the append", () => {
  const RAW = {
    ...EVENT,
    metadata: { email: "person@example.com", password: "p" },
  };
  const dropEmail = async (
    metadata: Record<string, unknown>,
    next: (
      metadata: Record<string, unknown>,
    ) => Promise<Record<string, unknown>>,
  ) => {
    const { email: _email, ...rest } = metadata;
    return next(rest);
  };
  const STORED = { password: DEFAULT_AUDIT_REDACTION_CENSOR };

  function metadataOf(event: { input: unknown }): unknown {
    if (typeof event.input !== "object" || event.input === null)
      return undefined;
    return Reflect.get(event.input, "metadata");
  }

  test("a refusing beforeAppend: onError sees redact's output", async () => {
    const seen: unknown[] = [];
    const audit = extendAuditPort(preparingPort(), {
      hooks: {
        beforeAppend: () => {
          throw new Error("refused");
        },
        onError: (_error, event) => void seen.push(metadataOf(event)),
      },
      overrides: { redact: dropEmail },
    });
    await audit.append(RAW).catch(() => undefined);
    expect(seen).toEqual([STORED]);
  });

  test("a throwing redact: onError sees empty metadata, never the raw values", async () => {
    const seen: unknown[] = [];
    const audit = extendAuditPort(preparingPort(), {
      hooks: { onError: (_error, event) => void seen.push(metadataOf(event)) },
      overrides: {
        redact: () => {
          throw new Error("redactor broke");
        },
      },
    });
    await expect(audit.append(RAW)).rejects.toThrow("redactor broke");
    expect(seen).toEqual([{}]);
  });

  test("a successful append: afterAppend sees what was stored, redact running once", async () => {
    const port = preparingPort();
    const seen: unknown[] = [];
    let runs = 0;
    const audit = extendAuditPort(port, {
      hooks: {
        afterAppend: (_result, event) => void seen.push(event.input.metadata),
      },
      overrides: {
        redact: (metadata, next) => {
          runs += 1;
          return dropEmail(metadata, next);
        },
      },
    });
    await audit.append(RAW);
    expect(port.stored).toEqual([STORED]);
    expect(seen).toEqual([STORED]);
    expect(runs).toBe(1);
  });
});

describe("redact runs once per append call, never across calls", () => {
  const keep = async (
    metadata: Record<string, unknown>,
    next: (
      metadata: Record<string, unknown>,
    ) => Promise<Record<string, unknown>>,
  ) => next(metadata);

  test("the same event object appended twice stores each call's metadata", async () => {
    const port = preparingPort();
    const audit = extendAuditPort(port, { overrides: { redact: keep } });
    const event: AuditEventInput = { ...EVENT, metadata: { n: 1 } };
    await audit.append(event);
    event.metadata = { n: 2 };
    await audit.append(event);
    expect(port.stored).toEqual([{ n: 1 }, { n: 2 }]);
  });

  test("a retry with the same event object runs redact again after it threw", async () => {
    const port = preparingPort();
    let calls = 0;
    const audit = extendAuditPort(port, {
      overrides: {
        redact: (metadata, next) => {
          calls += 1;
          if (calls === 1) throw new Error("hash service blip");
          return next(metadata);
        },
      },
    });
    const event: AuditEventInput = { ...EVENT, metadata: { n: 1 } };
    await expect(audit.append(event)).rejects.toThrow("hash service blip");
    await audit.append(event);
    expect(port.stored).toEqual([{ n: 1 }]);
    expect(calls).toBe(2);
  });
});

describe("onError still runs when the event cannot be presented", () => {
  test("a metadata getter that throws inside the built-in redaction", async () => {
    const phases: string[] = [];
    const failing: AuditPort = {
      append: async () => {
        throw new Error("database down");
      },
      list: preparingPort().list,
    };
    const audit = extendAuditPort(failing, {
      hooks: { onError: (_error, event) => void phases.push(event.phase) },
    });
    const metadata = {
      get secret(): string {
        throw new Error("getter");
      },
    };
    await expect(audit.append({ ...EVENT, metadata })).rejects.toThrow(
      "database down",
    );
    expect(phases).toEqual(["operation"]);
  });

  test("an event whose metadata property itself throws", async () => {
    const inputs: unknown[] = [];
    const audit = extendAuditPort(preparingPort(), {
      hooks: {
        beforeAppend: () => {
          throw new Error("refused");
        },
        onError: (_error, event) => void inputs.push(event.input),
      },
      overrides: { redact: (metadata, next) => next(metadata) },
    });
    const event = {
      ...EVENT,
      get metadata(): Record<string, unknown> {
        throw new Error("getter");
      },
    };
    await expect(audit.append(event)).rejects.toThrow("refused");
    expect(inputs).toEqual([undefined]);
  });
});
