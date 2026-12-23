import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { createOtlpLogDestination } from "../src/otlp-log-destination";

type CapturedRequest = { url: string; init: RequestInit };

let originalFetch: typeof fetch;
let captured: CapturedRequest[];

beforeEach(() => {
  originalFetch = globalThis.fetch;
  captured = [];
});

afterEach(() => {
  globalThis.fetch = originalFetch;
});

function stubFetch(): void {
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    captured.push({ url: String(input), init: init ?? {} });
    return new Response(null, { status: 200 });
  }) as unknown as typeof fetch;
}

function pinoLine(overrides: Record<string, unknown> = {}): string {
  return JSON.stringify({
    level: 30,
    time: 1_700_000_000_000,
    msg: "request served",
    requestId: "r1",
    ...overrides,
  });
}

function lastBody(): {
  resourceLogs: {
    resource: { attributes: unknown[] };
    scopeLogs: {
      scope: { name: string };
      logRecords: {
        timeUnixNano: string;
        severityNumber: number;
        severityText: string;
        body: { stringValue: string };
        attributes: { key: string; value: unknown }[];
      }[];
    }[];
  }[];
} {
  const last = captured.at(-1);
  if (!last) throw new Error("no request was captured");
  return JSON.parse(last.init.body as string);
}

describe("createOtlpLogDestination", () => {
  test("posts the exact OTLP/HTTP JSON wire shape - attributes as KeyValue[], timeUnixNano as a string", async () => {
    stubFetch();
    const destination = createOtlpLogDestination({
      endpoint: "https://example.com/i/v1/logs",
      resourceAttributes: { "service.name": "test-service" },
      maxBatchSize: 1,
    });

    destination.write(pinoLine());
    await Bun.sleep(5);

    const body = lastBody();
    expect(captured[0]?.url).toBe("https://example.com/i/v1/logs");
    const record = body.resourceLogs[0]?.scopeLogs[0]?.logRecords[0];
    expect(record).toBeDefined();
    expect(typeof record?.timeUnixNano).toBe("string");
    expect(record?.timeUnixNano).toBe("1700000000000000000");
    expect(record?.severityNumber).toBe(9); // INFO
    expect(record?.severityText).toBe("info");
    expect(record?.body).toEqual({ stringValue: "request served" });
    expect(Array.isArray(record?.attributes)).toBe(true);
    expect(record?.attributes).toContainEqual({
      key: "requestId",
      value: { stringValue: "r1" },
    });
    expect(body.resourceLogs[0]?.resource.attributes).toContainEqual({
      key: "service.name",
      value: { stringValue: "test-service" },
    });
  });

  test("maps every pino level to its OTLP severityNumber", async () => {
    stubFetch();
    const destination = createOtlpLogDestination({
      endpoint: "https://example.com/i/v1/logs",
      maxBatchSize: 1,
    });

    const expected: Record<number, number> = {
      10: 1,
      20: 5,
      30: 9,
      40: 13,
      50: 17,
      60: 21,
    };
    for (const [pinoLevel, severityNumber] of Object.entries(expected)) {
      destination.write(pinoLine({ level: Number(pinoLevel) }));
      await Bun.sleep(5);
      const record = lastBody().resourceLogs[0]?.scopeLogs[0]?.logRecords[0];
      expect(record?.severityNumber).toBe(severityNumber);
    }
  });

  test("flushes once maxBatchSize is reached, not before", async () => {
    stubFetch();
    const destination = createOtlpLogDestination({
      endpoint: "https://example.com/i/v1/logs",
      maxBatchSize: 3,
      flushIntervalMs: 60_000,
    });

    destination.write(pinoLine());
    destination.write(pinoLine());
    await Bun.sleep(5);
    expect(captured).toHaveLength(0);

    destination.write(pinoLine());
    await Bun.sleep(5);
    expect(captured).toHaveLength(1);
    expect(lastBody().resourceLogs[0]?.scopeLogs[0]?.logRecords).toHaveLength(
      3,
    );
  });

  test("flush() sends a partial batch immediately", async () => {
    stubFetch();
    const destination = createOtlpLogDestination({
      endpoint: "https://example.com/i/v1/logs",
      maxBatchSize: 100,
      flushIntervalMs: 60_000,
    });

    destination.write(pinoLine());
    expect(captured).toHaveLength(0);

    await destination.flush();

    expect(captured).toHaveLength(1);
    expect(lastBody().resourceLogs[0]?.scopeLogs[0]?.logRecords).toHaveLength(
      1,
    );
  });

  test("a malformed line does not throw and is not sent", async () => {
    stubFetch();
    const destination = createOtlpLogDestination({
      endpoint: "https://example.com/i/v1/logs",
      maxBatchSize: 100,
    });

    expect(() => destination.write("not json")).not.toThrow();
    await destination.flush();

    expect(captured).toHaveLength(0);
  });

  test("a failed fetch is swallowed, not thrown from write()", async () => {
    globalThis.fetch = (async () => {
      throw new Error("network down");
    }) as unknown as typeof fetch;
    const destination = createOtlpLogDestination({
      endpoint: "https://example.com/i/v1/logs",
      maxBatchSize: 1,
    });

    expect(() => destination.write(pinoLine())).not.toThrow();
    await expect(destination.flush()).resolves.toBeUndefined();
  });
});
