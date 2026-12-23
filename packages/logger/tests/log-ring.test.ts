import { describe, expect, test } from "bun:test";
import { LOG_RING_DEFAULTS as standalone } from "../src/defaults";
import {
  createLogger,
  createLogRing,
  LOG_RING_DEFAULTS,
  REDACTION_CENSOR,
} from "../src/index";

function capture() {
  const lines: string[] = [];
  return { lines, forward: { write: (line: string) => lines.push(line) } };
}

describe("createLogRing", () => {
  test("forwards every line unchanged and holds the parsed record", () => {
    const { lines, forward } = capture();
    const ring = createLogRing({ forward });
    const logger = createLogger({ name: "api", destination: ring.destination });
    logger.info({ requestId: "r1", password: "hunter2" }, "hello");
    expect(lines).toHaveLength(1);
    const [held] = ring.entries();
    expect(held?.msg).toBe("hello");
    expect(held?.name).toBe("api");
    expect(held?.requestId).toBe("r1");
    expect(held?.password).toBe(REDACTION_CENSOR);
    expect(JSON.parse(lines[0] ?? "")).toEqual(held as object);
  });

  test("keeps only the newest capacity lines, counting every write", () => {
    const ring = createLogRing({ capacity: 2, forward: capture().forward });
    const logger = createLogger({ name: "api", destination: ring.destination });
    for (const msg of ["a", "b", "c"]) logger.info(msg);
    expect(ring.entries().map((record) => record.msg)).toEqual(["b", "c"]);
    expect(ring.written).toBe(3);
  });

  test("filters by minimum level, request id and limit", () => {
    const ring = createLogRing({ forward: capture().forward });
    const logger = createLogger({ name: "api", destination: ring.destination });
    logger.info({ requestId: "r1" }, "one");
    logger.error({ requestId: "r1" }, "two");
    logger.warn({ requestId: "r2" }, "three");
    logger.error({ requestId: "r2" }, "four");
    expect(ring.entries({ minLevel: "warn" }).map((r) => r.msg)).toEqual([
      "two",
      "three",
      "four",
    ]);
    expect(ring.entries({ requestId: "r1" }).map((r) => r.msg)).toEqual([
      "one",
      "two",
    ]);
    expect(
      ring.entries({ minLevel: "error", limit: 1 }).map((r) => r.msg),
    ).toEqual(["four"]);
  });

  test("a line over maxLineLength keeps only its level, time, name, message and request id", () => {
    const ring = createLogRing({
      maxLineLength: 200,
      forward: capture().forward,
    });
    const logger = createLogger({ name: "api", destination: ring.destination });
    logger.info({ requestId: "r1", blob: "x".repeat(500) }, "big");
    const [held] = ring.entries();
    expect(held?.truncated).toBe(true);
    expect(held?.msg).toBe("big");
    expect(held?.requestId).toBe("r1");
    expect(held?.blob).toBeUndefined();
  });

  test("a line that is not a pino record is held as text at info", () => {
    const ring = createLogRing({ forward: capture().forward });
    ring.destination.write("plain text\n");
    expect(ring.entries()).toEqual([{ level: 30, text: "plain text\n" }]);
  });

  test("the defaults also load alone from @anbase/logger/defaults, which imports nothing", async () => {
    const source = await Bun.file(
      new URL("../src/defaults.ts", import.meta.url),
    ).text();
    expect(source).not.toContain("import ");
    expect(standalone).toBe(LOG_RING_DEFAULTS);
  });

  test("defaults and bad sizes", () => {
    expect(LOG_RING_DEFAULTS).toEqual({ capacity: 500, maxLineLength: 16_384 });
    expect(() =>
      createLogRing({ capacity: 0, forward: capture().forward }),
    ).toThrow("capacity must be a positive whole number, not 0.");
    const ring = createLogRing({ forward: capture().forward });
    expect(() => ring.entries({ limit: 1.5 })).toThrow(
      "limit must be a positive whole number",
    );
  });
});
