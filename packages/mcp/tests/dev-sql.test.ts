import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import postgres from "postgres";
import {
  assertReadStatement,
  DEV_SQL_ERROR_CODE,
  type DevDatabase,
  type DevRow,
  devTools,
  POSTGRES_JS_ONE_STATEMENT,
  runReadOnlyQuery,
} from "../src/dev";
import { createMcpEndpoint } from "../src/http";
import { capturingLogger, httpClient } from "./endpoint-support";

// A Postgres the suite may create and drop a schema in; the suite is skipped without one.
// biome-ignore lint/suspicious/noUndeclaredEnvVars: `bun test` runs outside turbo, so no turbo cache key depends on it.
const DATABASE_URL = process.env.MCP_DEV_TEST_DATABASE_URL;
const SCHEMA = `dev_mcp_test_${process.pid}`;

describe("assertReadStatement", () => {
  test.each([
    "SELECT 1",
    "  select * from t",
    "-- why\nSELECT 1",
    "/* a /* nested */ comment */ WITH x AS (SELECT 1) SELECT * FROM x",
    "(SELECT 1) UNION (SELECT 2)",
    "TABLE t",
    "VALUES (1)",
    "EXPLAIN SELECT 1",
    "SHOW search_path",
  ])("lets %p through", (text) => {
    expect(() => assertReadStatement(text)).not.toThrow();
  });

  test.each([
    ["INSERT INTO t VALUES (1)", "not insert"],
    ["delete from t", "not delete"],
    ["DO $$ BEGIN END $$", "not do"],
    ["COPY t TO STDOUT", "not copy"],
    ["SET search_path = x", "not set"],
    ["COMMIT", "not commit"],
    ["", "not nothing"],
    ["-- only a comment", "not nothing"],
    ['SELECT U&"\\0070g_terminate_backend"(1)', "Unicode-escape"],
    ["SELECT pg_terminate_backend(1)", "pg_terminate_backend is not run"],
    ['SELECT "PG_CATALOG"."PG_READ_FILE"(\'x\')', "pg_read_file is not run"],
    [
      "SELECT query_to_xml('select 1', true, true, '')",
      "query_to_xml* is not run",
    ],
    [
      "SELECT word FROM ts_stat($$SELECT to_tsvector(substr(pg_$$||$$read_file('/etc/hostname'),1,40))$$)",
      "ts_stat is not run",
    ],
    [
      "SELECT ts_rewrite('a'::tsquery, 'SELECT ' || 'pg_' || 'read_file(1)')",
      "ts_rewrite is not run",
    ],
    [
      "SELECT set_config('role','none',true) r, current_user u",
      "set_config is not run",
    ],
    [
      "SELECT pg_catalog.\"SET_CONFIG\"('role', 'none', true)",
      "set_config is not run",
    ],
    [
      "SELECT * FROM pg_create_physical_replication_slot('s', true)",
      "pg_create_physical_replication_slot is not run",
    ],
    [
      "SELECT pg_logical_slot_get_changes('s', NULL, NULL)",
      "pg_logical_* is not run",
    ],
    [
      "SELECT pg_logical_emit_message(false, 'p', 'x')",
      "pg_logical_* is not run",
    ],
    [
      "SELECT pg_replication_origin_create('o')",
      "pg_replication_origin* is not run",
    ],
    ["SELECT dblink_send_query('c', 'select 1')", "dblink* is not run"],
    ["SELECT dblink_connect_u('c', 'dbname=x')", "dblink* is not run"],
    ["SELECT pg_ls_replslotdir('s')", "pg_ls_* is not run"],
    ["SELECT pg_ls_logicalsnapdir()", "pg_ls_* is not run"],
    [
      "SELECT table_to_xml('pg_catalog.pg_aut'||'hid', true, false, '')",
      "table_to_xml* is not run",
    ],
    ["SELECT pg_advisory_lock_shared(1)", "pg_advisory_lock* is not run"],
    ["TABLE pg_authid", "pg_authid is not read"],
    ["SELECT rolpassword FROM pg_catalog.pg_shadow", "pg_shadow is not read"],
    ["SELECT * FROM pg_user_mappings", "pg_user_mappings is not read"],
    ["SELECT pg_stat_reset()", "pg_stat_reset* is not run"],
    ["SELECT pg_stat_reset_shared('bgwriter')", "pg_stat_reset* is not run"],
  ])("refuses %p", (text, message) => {
    expect(() => assertReadStatement(text)).toThrow(message);
  });

  test("a refusal carries QUERY_REFUSED", () => {
    try {
      assertReadStatement("UPDATE t SET a = 1");
      throw new Error("not refused");
    } catch (error) {
      expect(error).toMatchObject({
        code: DEV_SQL_ERROR_CODE.QUERY_REFUSED,
        status: 400,
      });
    }
  });

  test("the refused-function list is replaceable", () => {
    expect(() =>
      assertReadStatement("SELECT pg_terminate_backend(1)", {
        refusedFunctions: [],
      }),
    ).not.toThrow();
    expect(() =>
      assertReadStatement("SELECT my_fn()", { refusedFunctions: ["My_Fn"] }),
    ).toThrow("My_Fn is not run");
  });

  test("the read keywords are replaceable", () => {
    expect(() =>
      assertReadStatement("SHOW x", { readKeywords: ["SELECT"] }),
    ).toThrow("start with select, not show");
  });
});

describe("runReadOnlyQuery with a fake adapter", () => {
  interface Privileges {
    superuser: boolean;
    replication: boolean;
    can_read: boolean;
    risky: boolean;
  }

  const SUPERUSER: Privileges = {
    superuser: true,
    replication: true,
    can_read: true,
    risky: false,
  };

  // What the session reports once it has switched to the read role.
  const READ_ROLE: Privileges = {
    superuser: false,
    replication: false,
    can_read: true,
    risky: false,
  };

  function answerWith(
    privileges: Privileges,
    switched: Privileges = READ_ROLE,
  ) {
    let current = privileges;
    return (text: string): DevRow[] => {
      if (text === "SHOW transaction_read_only") {
        return [{ transaction_read_only: "on" }];
      }
      if (text.startsWith("SET LOCAL ROLE")) current = switched;
      if (text.includes("pg_has_role")) return [{ ...current }];
      return [{ one: 1 }];
    };
  }

  function fakeDatabase(
    multipleCommands: "refused" | "accepted",
    privileges: Privileges = SUPERUSER,
    switched: Privileges = READ_ROLE,
  ) {
    const answer = answerWith(privileges, switched);
    const ran: string[] = [];
    const database: DevDatabase = {
      async transaction(work) {
        return work(async (text) => {
          ran.push(text);
          if (text.includes(";") && multipleCommands === "refused") {
            throw Object.assign(
              new Error(
                "cannot insert multiple commands into a prepared statement",
              ),
              { code: "42601" },
            );
          }
          return answer(text);
        });
      },
    };
    return { database, ran };
  }

  test("an adapter that runs several statements as one is refused before anything is run", async () => {
    const { database, ran } = fakeDatabase("accepted");
    await expect(runReadOnlyQuery(database, "SELECT 1")).rejects.toMatchObject({
      code: DEV_SQL_ERROR_CODE.UNSAFE_EXECUTOR,
    });
    expect(ran).toEqual(["SELECT 1; SELECT 1"]);
  });

  test("the transaction is made read only and checked before the statement, with a timeout", async () => {
    const { database, ran } = fakeDatabase("refused");
    const rows = await runReadOnlyQuery(database, "SELECT 1", {
      timeoutMs: 1234,
    });
    expect(rows).toEqual([{ one: 1 }]);
    expect(ran.filter((text) => !text.includes("pg_has_role"))).toEqual([
      "SELECT 1; SELECT 1",
      "SET TRANSACTION READ ONLY",
      "SHOW transaction_read_only",
      "SELECT pg_advisory_unlock_all()",
      'SET LOCAL ROLE "pg_read_all_data"',
      "SET LOCAL statement_timeout = 1234",
      "SELECT 1",
      "SELECT pg_advisory_unlock_all()",
    ]);
    await runReadOnlyQuery(database, "SELECT 1");
    expect(ran.filter((text) => text.includes(";"))).toHaveLength(1);
  });

  test("a superuser session that cannot switch to the read role runs nothing", async () => {
    const { database, ran } = fakeDatabase("refused", {
      superuser: true,
      replication: false,
      can_read: false,
      risky: false,
    });
    await expect(runReadOnlyQuery(database, "SELECT 1")).rejects.toMatchObject({
      code: DEV_SQL_ERROR_CODE.UNSAFE_EXECUTOR,
    });
    expect(ran).not.toContain("SELECT 1");
  });

  test("a member of a file or signal role that cannot switch runs nothing", async () => {
    const { database, ran } = fakeDatabase("refused", {
      superuser: false,
      replication: false,
      can_read: false,
      risky: true,
    });
    await expect(runReadOnlyQuery(database, "SELECT 1")).rejects.toThrow(
      "pg_signal_backend",
    );
    expect(ran).not.toContain("SELECT 1");
  });

  test("a plain role that cannot switch runs as itself", async () => {
    const { database, ran } = fakeDatabase("refused", {
      superuser: false,
      replication: false,
      can_read: false,
      risky: false,
    });
    expect(await runReadOnlyQuery(database, "SELECT 1")).toEqual([{ one: 1 }]);
    expect(ran.some((text) => text.startsWith("SET LOCAL ROLE"))).toBe(false);
  });

  test("a role with REPLICATION that cannot switch runs nothing", async () => {
    const { database, ran } = fakeDatabase("refused", {
      superuser: false,
      replication: true,
      can_read: false,
      risky: false,
    });
    await expect(runReadOnlyQuery(database, "SELECT 1")).rejects.toThrow(
      "REPLICATION",
    );
    expect(ran).not.toContain("SELECT 1");
  });

  test("a read role that is itself not plain runs nothing", async () => {
    const { database, ran } = fakeDatabase("refused", SUPERUSER, {
      ...READ_ROLE,
      replication: true,
    });
    await expect(runReadOnlyQuery(database, "SELECT 1")).rejects.toMatchObject({
      code: DEV_SQL_ERROR_CODE.UNSAFE_EXECUTOR,
    });
    expect(ran).not.toContain("SELECT 1");
  });

  test("readRole and readKeywords reach the transaction", async () => {
    const { database, ran } = fakeDatabase("refused");
    await runReadOnlyQuery(database, "SHOW search_path", {
      readRole: "app_reader",
      readKeywords: ["SHOW"],
    });
    expect(ran).toContain('SET LOCAL ROLE "app_reader"');
    await expect(
      runReadOnlyQuery(database, "SELECT 1", { readKeywords: ["show"] }),
    ).rejects.toMatchObject({ code: DEV_SQL_ERROR_CODE.QUERY_REFUSED });
    await expect(
      runReadOnlyQuery(database, "SELECT 1", { readRole: "x; DROP" }),
    ).rejects.toThrow("readRole must be a lowercase role name");
  });

  test.each([
    ["SELECT 1; -- note", "SELECT 1"],
    ["SELECT 1 /* why */ ;", "SELECT 1"],
    ["SELECT '--' AS dashes;", "SELECT '--' AS dashes"],
    ["SELECT 1 -- a\n-- b\n", "SELECT 1"],
  ])(
    "trailing comments and terminators of %p are dropped before wrapping",
    async (text, body) => {
      const { database, ran } = fakeDatabase("refused");
      await runReadOnlyQuery(database, text, { maxRows: 5 });
      expect(ran).toContain(`SELECT * FROM (\n${body}\n) AS dev_query LIMIT 6`);
    },
  );

  test("maxRows wraps a row source as a subquery and leaves EXPLAIN alone", async () => {
    const { database, ran } = fakeDatabase("refused");
    await runReadOnlyQuery(database, "SELECT * FROM t;  ", { maxRows: 5 });
    expect(ran).toContain(
      "SELECT * FROM (\nSELECT * FROM t\n) AS dev_query LIMIT 6",
    );
    await runReadOnlyQuery(database, "EXPLAIN SELECT 1", { maxRows: 5 });
    expect(ran).toContain("EXPLAIN SELECT 1");
  });

  test("a transaction that does not report read only runs nothing", async () => {
    const ran: string[] = [];
    const database: DevDatabase = {
      transaction: (work) =>
        work(async (text) => {
          ran.push(text);
          if (text.includes(";"))
            throw Object.assign(new Error("multiple"), { code: "42601" });
          return text.startsWith("SHOW")
            ? [{ transaction_read_only: "off" }]
            : [];
        }),
    };
    await expect(runReadOnlyQuery(database, "SELECT 1")).rejects.toMatchObject({
      code: DEV_SQL_ERROR_CODE.UNSAFE_EXECUTOR,
    });
    expect(ran).not.toContain("SELECT 1");
  });
});

describe.skipIf(DATABASE_URL === undefined)(
  "runReadOnlyQuery against Postgres",
  () => {
    const sql = postgres(DATABASE_URL ?? "", { onnotice: () => {} });
    // The generated adapter's shape: a connection of its own, so session state never reaches the app's pool.
    const devSql = postgres(DATABASE_URL ?? "", { max: 1, onnotice: () => {} });
    const READER = `dev_mcp_reader_${process.pid}`;
    const SIGNALLER = `dev_mcp_signaller_${process.pid}`;
    const REPLICATOR = `dev_mcp_replicator_${process.pid}`;
    const CUSTOM_READER = `dev_mcp_custom_reader_${process.pid}`;
    const SLOT_PAYLOAD =
      "WITH r AS MATERIALIZED (SELECT set_config('role','none',true) v) SELECT s.* FROM r, LATERAL pg_create_physical_replication_slot('rv2_'||length(r.v), true) s";

    async function replicationSlots(): Promise<number> {
      const [row] = await sql.unsafe(
        "SELECT count(*)::int AS n FROM pg_replication_slots",
      );
      return Number(row?.n);
    }

    function adapterOn(client: postgres.Sql): DevDatabase {
      return {
        transaction: (work) =>
          client.begin((tx) =>
            work(
              async (text): Promise<readonly DevRow[]> =>
                tx.unsafe(text, [], POSTGRES_JS_ONE_STATEMENT),
            ),
          ),
      };
    }

    const database = adapterOn(devSql);

    function asRole(role: string): postgres.Sql {
      const url = new URL(DATABASE_URL ?? "");
      url.username = role;
      url.password = "";
      return postgres(url.toString(), { max: 1, onnotice: () => {} });
    }

    async function advisoryLocks(): Promise<number> {
      const [row] = await sql.unsafe(
        "SELECT count(*)::int AS n FROM pg_locks WHERE locktype = 'advisory'",
      );
      return Number(row?.n);
    }

    // The unsafe shape: simple protocol, several statements in one message.
    const simpleProtocol: DevDatabase = {
      transaction: (work) =>
        devSql.begin((tx) =>
          work(async (text): Promise<readonly DevRow[]> => tx.unsafe(text)),
        ),
    };

    async function count(): Promise<number> {
      const [row] = await sql.unsafe(
        `SELECT count(*)::int AS n FROM ${SCHEMA}.item`,
      );
      return Number(row?.n);
    }

    beforeAll(async () => {
      await sql.unsafe(`DROP SCHEMA IF EXISTS ${SCHEMA} CASCADE`);
      await sql.unsafe(`CREATE SCHEMA ${SCHEMA}`);
      await sql.unsafe(
        `CREATE TABLE ${SCHEMA}.owner (id serial PRIMARY KEY, email text UNIQUE NOT NULL)`,
      );
      await sql.unsafe(
        `CREATE TABLE ${SCHEMA}.item (id serial PRIMARY KEY, owner_id int REFERENCES ${SCHEMA}.owner(id), name text NOT NULL DEFAULT 'x', big bigint, made timestamptz)`,
      );
      await sql.unsafe(`CREATE INDEX item_name_idx ON ${SCHEMA}.item (name)`);
      await sql.unsafe(
        `INSERT INTO ${SCHEMA}.owner (email) VALUES ('a@example.com')`,
      );
      await sql.unsafe(
        `INSERT INTO ${SCHEMA}.item (owner_id, name, big, made) VALUES (1, 'one', 9007199254740993, '2026-01-02T03:04:05Z'), (1, 'two', 1, NULL)`,
      );
      for (const role of [READER, SIGNALLER]) {
        await sql.unsafe(`CREATE ROLE ${role} LOGIN`);
        await sql.unsafe(`GRANT USAGE ON SCHEMA ${SCHEMA} TO ${role}`);
        await sql.unsafe(
          `GRANT SELECT ON ALL TABLES IN SCHEMA ${SCHEMA} TO ${role}`,
        );
      }
      await sql.unsafe(`GRANT pg_signal_backend TO ${SIGNALLER}`);
      await sql.unsafe(`CREATE ROLE ${REPLICATOR} LOGIN REPLICATION`);
      await sql.unsafe(`CREATE ROLE ${CUSTOM_READER} NOLOGIN`);
      await sql.unsafe(`GRANT pg_read_all_data TO ${CUSTOM_READER}`);
    });

    afterAll(async () => {
      await devSql.end();
      await sql.unsafe(`DROP SCHEMA IF EXISTS ${SCHEMA} CASCADE`);
      for (const role of [READER, SIGNALLER, REPLICATOR, CUSTOM_READER]) {
        await sql.unsafe(`DROP ROLE IF EXISTS ${role}`);
      }
      await sql.end();
    });

    test("caller SQL runs as pg_read_all_data, not the superuser the connection logs in as", async () => {
      expect(
        await runReadOnlyQuery(database, "SELECT current_user AS who"),
      ).toEqual([{ who: "pg_read_all_data" }]);
    });

    test("with the function list emptied, the role still stops a server file read (SQLSTATE 42501)", async () => {
      await expect(
        runReadOnlyQuery(database, "SELECT pg_read_file('/etc/hosts')", {
          refusedFunctions: [],
        }),
      ).rejects.toThrow("SQLSTATE 42501");
    });

    test("the ts_stat concatenation bypass is refused before it reaches the server", async () => {
      await expect(
        runReadOnlyQuery(
          database,
          "SELECT word FROM ts_stat($$SELECT to_tsvector(substr(pg_$$||$$read_file('/etc/hosts'),1,40))$$)",
        ),
      ).rejects.toMatchObject({ code: DEV_SQL_ERROR_CODE.QUERY_REFUSED });
    });

    test("and with the list emptied, the same bypass fails on the role (SQLSTATE 42501)", async () => {
      await expect(
        runReadOnlyQuery(
          database,
          "SELECT word FROM ts_stat($$SELECT to_tsvector(substr(pg_$$||$$read_file('/etc/hosts'),1,40))$$)",
          { refusedFunctions: [] },
        ),
      ).rejects.toThrow("SQLSTATE 42501");
    });

    test("no session advisory lock outlives a call, after success or failure", async () => {
      await runReadOnlyQuery(database, "SELECT pg_advisory_lock(4642)", {
        refusedFunctions: [],
      });
      expect(await advisoryLocks()).toBe(0);
      await expect(
        runReadOnlyQuery(database, "SELECT pg_advisory_lock(4643), 1 / 0", {
          refusedFunctions: [],
        }),
      ).rejects.toThrow("SQLSTATE 22012");
      expect(await advisoryLocks()).toBe(0);
    });

    test("a role that is not a superuser and holds no file or signal rights runs as itself", async () => {
      const reader = asRole(READER);
      try {
        expect(
          await runReadOnlyQuery(
            adapterOn(reader),
            `SELECT current_user AS who, count(*)::int AS n FROM ${SCHEMA}.item`,
          ),
        ).toEqual([{ who: READER, n: 2 }]);
      } finally {
        await reader.end();
      }
    });

    test("a member of pg_signal_backend that cannot switch is refused with UNSAFE_EXECUTOR", async () => {
      const signaller = asRole(SIGNALLER);
      try {
        await expect(
          runReadOnlyQuery(adapterOn(signaller), "SELECT 1"),
        ).rejects.toMatchObject({ code: DEV_SQL_ERROR_CODE.UNSAFE_EXECUTOR });
      } finally {
        await signaller.end();
      }
    });

    test("set_config cannot reset the role mid-query: the reviewer's payload is refused", async () => {
      await expect(
        runReadOnlyQuery(
          database,
          "SELECT set_config('role','none',true) r, current_user u, (SELECT rolsuper FROM pg_roles WHERE rolname=current_user) su",
        ),
      ).rejects.toMatchObject({ code: DEV_SQL_ERROR_CODE.QUERY_REFUSED });
    });

    test("the replication-slot payload is refused and leaves no slot", async () => {
      await expect(
        runReadOnlyQuery(database, SLOT_PAYLOAD),
      ).rejects.toMatchObject({
        code: DEV_SQL_ERROR_CODE.QUERY_REFUSED,
      });
      expect(await replicationSlots()).toBe(0);
    });

    test("as the read role, a replication slot is refused by Postgres (42501) even with the list emptied of slot functions", async () => {
      await expect(
        runReadOnlyQuery(
          database,
          "SELECT * FROM pg_create_physical_replication_slot('dev_mcp_slot', true)",
          {
            refusedFunctions: ["set_config"],
          },
        ),
      ).rejects.toThrow("SQLSTATE 42501");
      expect(await replicationSlots()).toBe(0);
    });

    test("a login role with REPLICATION that cannot switch is refused with UNSAFE_EXECUTOR and creates no slot", async () => {
      const replicator = asRole(REPLICATOR);
      try {
        await expect(
          runReadOnlyQuery(
            adapterOn(replicator),
            "SELECT * FROM pg_create_physical_replication_slot('dev_mcp_slot2', true)",
            { refusedFunctions: [] },
          ),
        ).rejects.toMatchObject({ code: DEV_SQL_ERROR_CODE.UNSAFE_EXECUTOR });
      } finally {
        await replicator.end();
      }
      expect(await replicationSlots()).toBe(0);
    });

    test("credential catalogs are refused by name, and table_to_xml cannot reach them by a built name", async () => {
      for (const text of [
        "SELECT rolname, rolpassword FROM pg_authid",
        "SELECT table_to_xml('pg_catalog.pg_aut'||'hid', true, false, '')",
      ]) {
        await expect(runReadOnlyQuery(database, text)).rejects.toMatchObject({
          code: DEV_SQL_ERROR_CODE.QUERY_REFUSED,
        });
      }
    });

    test("a non-default readRole is the role caller SQL runs as", async () => {
      expect(
        await runReadOnlyQuery(database, "SELECT current_user AS who", {
          readRole: CUSTOM_READER,
        }),
      ).toEqual([{ who: CUSTOM_READER }]);
    });

    test("under maxRows (query_db always passes it) a data-modifying WITH answers 0A000, SELECT INTO 42601, FOR UPDATE 25006", async () => {
      await expect(
        runReadOnlyQuery(
          database,
          `WITH gone AS (DELETE FROM ${SCHEMA}.item RETURNING *) SELECT * FROM gone`,
          { maxRows: 5 },
        ),
      ).rejects.toThrow("SQLSTATE 0A000");
      await expect(
        runReadOnlyQuery(
          database,
          `SELECT * INTO ${SCHEMA}.copy FROM ${SCHEMA}.item`,
          { maxRows: 5 },
        ),
      ).rejects.toThrow("SQLSTATE 42601");
      await expect(
        runReadOnlyQuery(database, `SELECT * FROM ${SCHEMA}.item FOR UPDATE`, {
          maxRows: 5,
        }),
      ).rejects.toThrow("SQLSTATE 25006");
      expect(await count()).toBe(2);
    });

    test("a statement with a trailing comment after its terminator still runs wrapped", async () => {
      expect(
        await runReadOnlyQuery(database, "SELECT 1 AS one; -- note", {
          maxRows: 5,
        }),
      ).toEqual([{ one: 1 }]);
    });

    test("maxRows makes the server send at most maxRows + 1 rows", async () => {
      const rows = await runReadOnlyQuery(
        database,
        "SELECT g FROM generate_series(1, 2000000) AS g;",
        { maxRows: 3, timeoutMs: 20_000 },
      );
      expect(rows).toEqual([{ g: 1 }, { g: 2 }, { g: 3 }, { g: 4 }]);
    });

    test("a SELECT returns its rows", async () => {
      const rows = await runReadOnlyQuery(
        database,
        `SELECT name FROM ${SCHEMA}.item ORDER BY id`,
      );
      expect(rows).toEqual([{ name: "one" }, { name: "two" }]);
    });

    test("a write never reaches the database: refused by keyword", async () => {
      await expect(
        runReadOnlyQuery(database, `DELETE FROM ${SCHEMA}.item`),
      ).rejects.toMatchObject({ code: DEV_SQL_ERROR_CODE.QUERY_REFUSED });
      expect(await count()).toBe(2);
    });

    test("a data-modifying CTE fails in the read-only transaction (SQLSTATE 25006)", async () => {
      const attempt = runReadOnlyQuery(
        database,
        `WITH gone AS (DELETE FROM ${SCHEMA}.item RETURNING *) SELECT * FROM gone`,
      );
      await expect(attempt).rejects.toMatchObject({
        code: DEV_SQL_ERROR_CODE.QUERY_FAILED,
      });
      await expect(attempt).rejects.toThrow("SQLSTATE 25006");
      expect(await count()).toBe(2);
    });

    test.each([
      `SELECT 1; DROP TABLE ${SCHEMA}.item`,
      `SELECT 1; COMMIT; DROP TABLE ${SCHEMA}.item`,
      `SELECT E'\\''; COMMIT; DROP TABLE ${SCHEMA}.item; SELECT '''`,
      `SELECT $$;$$; COMMIT; DELETE FROM ${SCHEMA}.item`,
    ])("several statements are refused by the server: %p", async (text) => {
      await expect(runReadOnlyQuery(database, text)).rejects.toMatchObject({
        code: DEV_SQL_ERROR_CODE.QUERY_FAILED,
      });
      expect(await count()).toBe(2);
    });

    test("SELECT INTO, FOR UPDATE and nextval fail (read only, or no right on the read role)", async () => {
      for (const text of [
        `SELECT * INTO ${SCHEMA}.copy FROM ${SCHEMA}.item`,
        `SELECT * FROM ${SCHEMA}.item FOR UPDATE`,
        `SELECT nextval('${SCHEMA}.item_id_seq')`,
      ]) {
        await expect(runReadOnlyQuery(database, text)).rejects.toMatchObject({
          code: DEV_SQL_ERROR_CODE.QUERY_FAILED,
        });
      }
      expect(await count()).toBe(2);
    });

    test("a slow statement is cut off by the statement timeout (SQLSTATE 57014)", async () => {
      await expect(
        runReadOnlyQuery(database, "SELECT pg_sleep(5)", { timeoutMs: 100 }),
      ).rejects.toThrow("SQLSTATE 57014");
    });

    test("a simple-protocol adapter is refused: the probe catches it and nothing is run", async () => {
      await expect(
        runReadOnlyQuery(
          simpleProtocol,
          `SELECT 1; COMMIT; DROP TABLE ${SCHEMA}.item`,
        ),
      ).rejects.toMatchObject({ code: DEV_SQL_ERROR_CODE.UNSAFE_EXECUTOR });
      expect(await count()).toBe(2);
    });

    test("db_schema and query_db over MCP", async () => {
      const endpoint = createMcpEndpoint({
        info: { name: "dev", version: "0.0.0" },
        authenticate: () => ({ id: "local" }),
        tools: () => devTools({ database }, { queryMaxRows: 1 }),
        logger: capturingLogger().logger,
      });
      const client = await httpClient(endpoint.fetch);
      const schema = await client.callTool({
        name: "db_schema",
        arguments: { schema: SCHEMA },
      });
      expect(schema.structuredContent).toEqual({
        tables: [
          {
            schema: SCHEMA,
            name: "item",
            columns: [
              {
                name: "id",
                type: "int4",
                nullable: false,
                default: `nextval('${SCHEMA}.item_id_seq'::regclass)`,
              },
              { name: "owner_id", type: "int4", nullable: true, default: null },
              {
                name: "name",
                type: "text",
                nullable: false,
                default: "'x'::text",
              },
              { name: "big", type: "int8", nullable: true, default: null },
              {
                name: "made",
                type: "timestamptz",
                nullable: true,
                default: null,
              },
            ],
            primaryKey: ["id"],
            unique: [],
            foreignKeys: [
              {
                name: "item_owner_id_fkey",
                columns: ["owner_id"],
                references: { schema: SCHEMA, table: "owner", columns: ["id"] },
              },
            ],
            indexes: [
              {
                name: "item_name_idx",
                definition: `CREATE INDEX item_name_idx ON ${SCHEMA}.item USING btree (name)`,
              },
              {
                name: "item_pkey",
                definition: `CREATE UNIQUE INDEX item_pkey ON ${SCHEMA}.item USING btree (id)`,
              },
            ],
          },
          {
            schema: SCHEMA,
            name: "owner",
            columns: [
              {
                name: "id",
                type: "int4",
                nullable: false,
                default: `nextval('${SCHEMA}.owner_id_seq'::regclass)`,
              },
              { name: "email", type: "text", nullable: false, default: null },
            ],
            primaryKey: ["id"],
            unique: [{ name: "owner_email_key", columns: ["email"] }],
            foreignKeys: [],
            indexes: [
              {
                name: "owner_email_key",
                definition: `CREATE UNIQUE INDEX owner_email_key ON ${SCHEMA}.owner USING btree (email)`,
              },
              {
                name: "owner_pkey",
                definition: `CREATE UNIQUE INDEX owner_pkey ON ${SCHEMA}.owner USING btree (id)`,
              },
            ],
          },
        ],
      });
      const query = await client.callTool({
        name: "query_db",
        arguments: { sql: `SELECT big, made FROM ${SCHEMA}.item ORDER BY id` },
      });
      expect(query.structuredContent).toEqual({
        columns: ["big", "made"],
        rows: [{ big: "9007199254740993", made: "2026-01-02T03:04:05.000Z" }],
        rowCount: 1,
        truncated: true,
      });
      const refused = await client.callTool({
        name: "query_db",
        arguments: { sql: `UPDATE ${SCHEMA}.item SET name = 'z'` },
      });
      expect(refused.isError).toBe(true);
      expect(await count()).toBe(2);
    });
  },
);
