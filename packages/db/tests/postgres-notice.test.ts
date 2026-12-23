import { afterEach, describe, expect, spyOn, test } from "bun:test";
import { createLogger } from "@anbase/logger";
import {
  createPostgresDb,
  createRequestScopedPostgresDb,
  dropPostgresNotice,
  logPostgresNotice,
  type PostgresNotice,
  type PostgresNoticeHandler,
} from "../src/index";

const unreachableUrl = "postgres://user:pass@localhost:59999/db";

/** Set to a reachable Postgres to also raise a real NOTICE: `DB_TEST_DATABASE_URL=postgres://...`. */
// biome-ignore lint/suspicious/noUndeclaredEnvVars: `bun test` runs outside turbo, so no turbo cache key depends on it.
const databaseUrl = process.env.DB_TEST_DATABASE_URL ?? "";

const NOTICE: PostgresNotice = {
  severity_local: "NOTICE",
  severity: "NOTICE",
  code: "00000",
  message:
    "text-search query contains only stop words or doesn't contain lexemes, ignored",
  detail: "user input here",
  where: "SQL statement \"select 'secret'\"",
  file: "to_tsany.c",
  line: "123",
  routine: "to_tsquery_byid",
};

function capturingLogger(level: "trace" | "info" = "trace") {
  const lines: Record<string, unknown>[] = [];
  const logger = createLogger({
    name: "db",
    level,
    destination: {
      write(line: string) {
        lines.push(JSON.parse(line) as Record<string, unknown>);
      },
    },
  });
  return { logger, lines };
}

function noticeFields(line: Record<string, unknown>): Record<string, unknown> {
  const { level, msg, severity, code, message, ...rest } = line;
  return {
    level,
    msg,
    severity,
    code,
    message,
    extra: Object.keys(rest).sort(),
  };
}

describe("createPostgresDb notices", () => {
  test("drops notices when no handler is given", () => {
    const { queryClient } = createPostgresDb({
      url: unreachableUrl,
      schema: {},
    });
    expect(queryClient.options.onnotice).toBe(dropPostgresNotice);
  });

  test("onNotice becomes postgres.js's onnotice", () => {
    const onNotice: PostgresNoticeHandler = () => {};
    const { queryClient } = createPostgresDb({
      url: unreachableUrl,
      schema: {},
      onNotice,
    });
    expect(queryClient.options.onnotice).toBe(onNotice);
  });

  test("options.onnotice still applies, and onNotice wins over it", () => {
    const fromOptions: PostgresNoticeHandler = () => {};
    const onNotice: PostgresNoticeHandler = () => {};
    const viaOptions = createPostgresDb({
      url: unreachableUrl,
      schema: {},
      options: { onnotice: fromOptions, max: 2 },
    });
    expect(viaOptions.queryClient.options.onnotice).toBe(fromOptions);
    expect(viaOptions.queryClient.options.max).toBe(2);
    const both = createPostgresDb({
      url: unreachableUrl,
      schema: {},
      options: { onnotice: fromOptions },
      onNotice,
    });
    expect(both.queryClient.options.onnotice).toBe(onNotice);
  });
});

describe("createRequestScopedPostgresDb notices", () => {
  test("options.onNotice reaches the fallback and each request's client", () => {
    const onNotice: PostgresNoticeHandler = () => {};
    const database = createRequestScopedPostgresDb({
      onNotice,
      fallback: () => ({ url: unreachableUrl, schema: {} }),
    });
    expect(database.queryClient.options.onnotice).toBe(onNotice);
    const scoped = database.runWithPostgresDb(
      { url: unreachableUrl, schema: {} },
      () => database.queryClient.options.onnotice,
    );
    expect(scoped).toBe(onNotice);
  });

  test("a config's own onNotice wins, and none anywhere drops", () => {
    const shared: PostgresNoticeHandler = () => {};
    const own: PostgresNoticeHandler = () => {};
    const database = createRequestScopedPostgresDb({ onNotice: shared });
    const scoped = database.runWithPostgresDb(
      { url: unreachableUrl, schema: {}, onNotice: own },
      () => database.queryClient.options.onnotice,
    );
    expect(scoped).toBe(own);
    const bare = createRequestScopedPostgresDb({
      fallback: () => ({ url: unreachableUrl, schema: {} }),
    });
    expect(bare.queryClient.options.onnotice).toBe(dropPostgresNotice);
  });
});

describe("createRequestScopedPostgresDb notice precedence", () => {
  test("a config's options.onnotice wins over the scope-wide onNotice", () => {
    const shared: PostgresNoticeHandler = () => {};
    const fromOptions: PostgresNoticeHandler = () => {};
    const database = createRequestScopedPostgresDb({
      onNotice: shared,
      fallback: () => ({
        url: unreachableUrl,
        schema: {},
        options: { onnotice: fromOptions },
      }),
    });
    expect(database.queryClient.options.onnotice).toBe(fromOptions);
    const scoped = database.runWithPostgresDb(
      { url: unreachableUrl, schema: {}, options: { onnotice: fromOptions } },
      () => database.queryClient.options.onnotice,
    );
    expect(scoped).toBe(fromOptions);
  });
});

describe("logPostgresNotice", () => {
  test("logs severity, code and message at debug, and nothing else of the notice", () => {
    const { logger, lines } = capturingLogger();
    logPostgresNotice(logger)(NOTICE);
    expect(lines.map(noticeFields)).toEqual([
      {
        level: 20,
        msg: "postgres notice",
        severity: "NOTICE",
        code: "00000",
        message: NOTICE.message,
        extra: ["hostname", "name", "pid", "time"],
      },
    ]);
  });

  test("debug lines stay out of an info logger", () => {
    const { logger, lines } = capturingLogger("info");
    logPostgresNotice(logger)(NOTICE);
    expect(lines).toEqual([]);
  });

  test("level, message and the field mapping are options", () => {
    const { logger, lines } = capturingLogger();
    logPostgresNotice(logger, {
      level: "warn",
      message: "db notice",
      toLogFields: (notice) => ({ pgCode: notice.code }),
    })(NOTICE);
    expect(lines).toHaveLength(1);
    expect(lines[0]).toMatchObject({
      level: 40,
      msg: "db notice",
      pgCode: "00000",
    });
    expect(lines[0]).not.toHaveProperty("message");
    expect(lines[0]).not.toHaveProperty("severity");
  });
});

describe.skipIf(databaseUrl === "")("notices from a real Postgres", () => {
  const raise = "do $$ begin raise notice 'hello %', 'there'; end $$";
  const consoleLog = spyOn(console, "log");

  afterEach(() => {
    consoleLog.mockClear();
  });

  test("reach onNotice, and never console.log", async () => {
    const received: PostgresNotice[] = [];
    const { queryClient } = createPostgresDb({
      url: databaseUrl,
      schema: {},
      onNotice: (notice) => received.push(notice),
    });
    await queryClient.unsafe(raise);
    await queryClient.end();
    expect(received.map((notice) => notice.message)).toEqual(["hello there"]);
    expect(consoleLog).not.toHaveBeenCalled();
  });

  test("are dropped by default instead of printed", async () => {
    const { queryClient } = createPostgresDb({ url: databaseUrl, schema: {} });
    await queryClient.unsafe(raise);
    await queryClient.end();
    expect(consoleLog).not.toHaveBeenCalled();
  });
});
