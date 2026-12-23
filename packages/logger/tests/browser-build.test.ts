import { afterAll, beforeAll, describe, expect, spyOn, test } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type * as LoggerModule from "../src/index";
import * as NodeLogger from "../src/index";

// The conditions wrangler bundles a Worker with (wrangler-dist/cli.js
// getBuildConditions); a browser target also reads pino's `browser` field.
// Built in a child process: once pino is loaded in the test process,
// Bun.build resolves it to its Node entry even with a browser target.
const WORKER_CONDITIONS = ["workerd", "worker", "browser"];

let outdir = "";
let bundleText = "";
let createLogger: typeof LoggerModule.createLogger;
let REDACTION_CENSOR: typeof LoggerModule.REDACTION_CENSOR;

beforeAll(async () => {
  outdir = await mkdtemp(join(tmpdir(), "anbase-logger-browser-"));
  const build = Bun.spawnSync([
    process.execPath,
    "build",
    join(import.meta.dir, "../src/index.ts"),
    "--outdir",
    outdir,
    "--target",
    "browser",
    ...WORKER_CONDITIONS.flatMap((condition) => ["--conditions", condition]),
  ]);
  if (build.exitCode !== 0) throw new Error(build.stderr.toString());
  const bundle = join(outdir, "index.js");
  bundleText = await Bun.file(bundle).text();
  ({ createLogger, REDACTION_CENSOR } = (await import(
    bundle
  )) as typeof LoggerModule);
});

afterAll(async () => {
  await rm(outdir, { recursive: true, force: true });
});

function captured() {
  const lines: string[] = [];
  return {
    lines,
    destination: { write: (chunk: string) => lines.push(chunk) },
  };
}

describe("createLogger under a Worker/browser bundle", () => {
  test("bundles pino's browser build", () => {
    expect(bundleText).toContain("pino/browser.js");
  });

  test("writes redacted JSON lines to the destination", () => {
    const { lines, destination } = captured();
    const logger = createLogger({ name: "w", destination });

    logger.info(
      {
        authorization: "Bearer abc",
        cookie: "sid=1",
        credential: { id: "cred_1", secret: "s3cr3t" },
        route: "/x",
      },
      "served",
    );
    const entry = JSON.parse(lines[0] ?? "{}") as Record<string, unknown>;

    expect(lines[0]?.endsWith("\n")).toBe(true);
    expect(entry.authorization).toBe(REDACTION_CENSOR);
    expect(entry.cookie).toBe(REDACTION_CENSOR);
    expect(entry.credential).toEqual({
      id: "cred_1",
      secret: REDACTION_CENSOR,
    });
    expect(entry.route).toBe("/x");
    expect(entry.msg).toBe("served");
    expect(entry.name).toBe("w");
    expect(entry.level).toBe(30);
  });

  test("redacts child bindings, consumer paths and mixin fields", () => {
    const { lines, destination } = captured();
    const logger = createLogger({
      name: "w",
      destination,
      redact: ["DEPLOY_KEY"],
      mixin: () => ({ requestId: "r1", token: "mixed" }),
    });

    logger.child({ password: "p" }).warn({ DEPLOY_KEY: "k" }, "child");
    const entry = JSON.parse(lines[0] ?? "{}") as Record<string, unknown>;

    expect(entry.password).toBe(REDACTION_CENSOR);
    expect(entry.DEPLOY_KEY).toBe(REDACTION_CENSOR);
    expect(entry.token).toBe(REDACTION_CENSOR);
    expect(entry.requestId).toBe("r1");
  });

  test("never mutates the caller's object", () => {
    const { destination } = captured();
    const payload = { credential: { secret: "s3cr3t" } };

    createLogger({ name: "w", destination }).info(payload, "x");

    expect(payload.credential.secret).toBe("s3cr3t");
  });

  test("without a destination the console receives the redacted object", () => {
    const info = spyOn(console, "info").mockImplementation(() => {});
    try {
      createLogger({ name: "w" }).info({ authorization: "Bearer abc" }, "x");
      const printed = JSON.stringify(info.mock.calls);

      expect(printed).not.toContain("Bearer abc");
      expect(printed).toContain(REDACTION_CENSOR);
    } finally {
      info.mockRestore();
    }
  });
});

type Line = Record<string, unknown>;
type ErrorShape = { type: string; message: string; stack: string } & Line;

function parse(lines: string[]): Line {
  return JSON.parse(lines[0] ?? "{}") as Line;
}

function logged(
  create: typeof LoggerModule.createLogger,
  log: (logger: LoggerModule.Logger) => void,
): Line {
  const { lines, destination } = captured();
  log(create({ name: "w", destination }));
  const {
    time: _time,
    pid: _pid,
    hostname: _hostname,
    ...entry
  } = parse(lines);
  return entry;
}

function expectNodeParity(log: (logger: LoggerModule.Logger) => void): Line {
  const worker = logged(createLogger, log);
  expect(worker).toEqual(logged(NodeLogger.createLogger, log));
  return worker;
}

describe("Errors under a Worker/browser bundle", () => {
  test("an Error under err serialises like pino's Node build", () => {
    const err = Object.assign(new Error("boom"), { code: "E_BOOM" });

    const entry = expectNodeParity((logger) => logger.error({ err }, "failed"));
    const serialised = entry.err as ErrorShape;

    expect(serialised.type).toBe("Error");
    expect(serialised.message).toBe("boom");
    expect(serialised.stack).toContain("boom");
    expect(serialised.code).toBe("E_BOOM");
    expect(entry.msg).toBe("failed");
  });

  test("err with no message takes the error's message", () => {
    const err = new Error("boom");

    const entry = expectNodeParity((logger) => logger.error({ err }));

    expect(entry.msg).toBe("boom");
  });

  test("an Error as the first argument lands under err with its message", () => {
    const err = Object.assign(new TypeError("bad input"), { code: "E_IN" });

    const entry = expectNodeParity((logger) => logger.error(err));

    expect((entry.err as ErrorShape).type).toBe("TypeError");
    expect((entry.err as ErrorShape).code).toBe("E_IN");
    expect(entry.code).toBeUndefined();
    expect(entry.msg).toBe("bad input");
  });

  test("an Error as the first argument keeps an explicit message", () => {
    const err = new Error("boom");

    const entry = expectNodeParity((logger) =>
      logger.child({ requestId: "r1" }).error(err, "at %s", "x"),
    );

    expect(entry.msg).toBe("at x");
    expect(entry.requestId).toBe("r1");
  });

  test("a nested cause folds into message and stack", () => {
    const inner = new Error("inner");
    const err = new Error("outer", { cause: inner });

    const entry = expectNodeParity((logger) => logger.error({ err }));
    const serialised = entry.err as ErrorShape;

    expect(serialised.message).toBe("outer: inner");
    expect(serialised.stack).toContain("caused by: Error: inner");
  });

  test("redaction still applies to the serialised error", () => {
    const err = Object.assign(new Error("boom"), { token: "t0k3n" });

    const entry = expectNodeParity((logger) =>
      logger.error({ err, authorization: "Bearer abc" }),
    );

    expect((entry.err as ErrorShape).token).toBe(REDACTION_CENSOR);
    expect((entry.err as ErrorShape).message).toBe("boom");
    expect(entry.authorization).toBe(REDACTION_CENSOR);
  });

  test("an AggregateError lists its errors", () => {
    const err = new AggregateError([new Error("a"), "b"], "many");

    const entry = expectNodeParity((logger) => logger.error({ err }));

    expect((entry.err as ErrorShape).aggregateErrors).toHaveLength(2);
  });

  test("levels below the logger's level are not written", () => {
    const { lines, destination } = captured();
    const logger = createLogger({ name: "w", level: "warn", destination });

    logger.info("dropped");
    logger.child({ requestId: "r1" }).debug("dropped");
    logger.warn("kept");

    expect(lines.map((line) => JSON.parse(line).msg)).toEqual(["kept"]);
  });

  test("never mutates the logged Error", () => {
    const err = Object.assign(new Error("boom"), { token: "t0k3n" });
    const { destination } = captured();

    createLogger({ name: "w", destination }).error({ err });

    expect(err.token).toBe("t0k3n");
    expect(Object.getOwnPropertySymbols(err)).toEqual([]);
  });

  test("the console path receives the serialised error", () => {
    const error = spyOn(console, "error").mockImplementation(() => {});
    try {
      createLogger({ name: "w" }).error(new Error("boom"));
      const [line] = error.mock.calls[0] ?? [];
      const entry = line as Line;

      expect((entry.err as ErrorShape).message).toBe("boom");
      expect((entry.err as ErrorShape).stack).toContain("boom");
      expect(entry.msg).toBe("boom");
    } finally {
      error.mockRestore();
    }
  });
});
