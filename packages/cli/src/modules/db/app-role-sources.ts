import { APP_ROLE_ACCESS_MODE, type AppRoleState } from "./app-role-answers";
import {
  INSUFFICIENT_PRIVILEGE_SQLSTATE,
  MIGRATION_LEDGER,
  quoteIdent,
} from "./app-role-sql";

const PROBE_TABLE = "anbase_grant_probe";

export interface AppRoleTestOptions {
  readonly state: AppRoleState;
  readonly ownerUrlEnv: string;
}

function header(options: AppRoleTestOptions): string {
  const { state, ownerUrlEnv } = options;
  return `import { afterAll, describe, expect, test } from "bun:test";
import postgres, { type TransactionSql } from "postgres";

// Runs against a migrated database, connecting as the owner role that ran the
// migrations; each test switches to the app role inside a rolled-back
// transaction, which needs the owner to hold SET on it (a superuser does).
const APP_ROLE = "${state.role}";
const SCHEMA = "${state.schema}";
const OWNER_URL_ENV = "${ownerUrlEnv}";
const LEDGER = "${MIGRATION_LEDGER.schema}.${MIGRATION_LEDGER.table}";
const PROBE_TABLE = \`\${SCHEMA}.${PROBE_TABLE}\`;
const DENIED = { code: "${INSUFFICIENT_PRIVILEGE_SQLSTATE}" };

const ownerUrl = process.env[OWNER_URL_ENV];
if (!ownerUrl) {
  throw new Error(\`\${OWNER_URL_ENV} must point at a migrated database as the owner role\`);
}

const sql = postgres(ownerUrl, { max: 1, onnotice: () => {} });

afterAll(async () => {
  await sql.end();
});

class Rollback extends Error {}

async function rolledBack(work: (tx: TransactionSql) => Promise<unknown>): Promise<void> {
  try {
    await sql.begin(async (tx) => {
      await work(tx);
      throw new Rollback();
    });
  } catch (error) {
    if (!(error instanceof Rollback)) throw error;
  }
}

async function becomeAppRole(tx: TransactionSql): Promise<void> {
  await tx\`set local role \${tx(APP_ROLE)}\`;
}

async function createProbeTable(tx: TransactionSql): Promise<void> {
  await tx\`create table \${tx(PROBE_TABLE)} (id serial primary key, note text)\`;
}
`;
}

const ROLE_ATTRIBUTES = `
describe(\`\${APP_ROLE} role\`, () => {
  test("has no elevated attributes", async () => {
    const [role] = await sql<
      {
        rolsuper: boolean;
        rolbypassrls: boolean;
        rolcreaterole: boolean;
        rolcreatedb: boolean;
      }[]
    >\`select rolsuper, rolbypassrls, rolcreaterole, rolcreatedb from pg_roles where rolname = \${APP_ROLE}\`;

    expect(role).toEqual({
      rolsuper: false,
      rolbypassrls: false,
      rolcreaterole: false,
      rolcreatedb: false,
    });
  });

  test("can read every existing table in the schema", async () => {
    const unreadable = await sql<{ tablename: string }[]>\`
      select tablename from pg_tables
      where schemaname = \${SCHEMA}
        and not has_table_privilege(\${APP_ROLE}, format('%I.%I', schemaname, tablename), 'SELECT')\`;
    expect(unreadable.map((row) => row.tablename)).toEqual([]);
  });
});
`;

const DML_ON_NEW_TABLES = `
describe("tables created by later migrations", () => {
  test("grant select, insert, update and delete through default privileges", async () => {
    await rolledBack(async (tx) => {
      await createProbeTable(tx);
      await becomeAppRole(tx);
      await tx\`insert into \${tx(PROBE_TABLE)} (note) values ('a')\`;
      await tx\`update \${tx(PROBE_TABLE)} set note = 'b'\`;
      const notes = await tx<{ note: string }[]>\`select note from \${tx(PROBE_TABLE)}\`;
      expect(notes.map((row) => row.note)).toEqual(["b"]);
      await tx\`delete from \${tx(PROBE_TABLE)}\`;
    });
  });

  test("revoking update and delete leaves a table append-only", async () => {
    const appendOnly = async (tx: TransactionSql) => {
      await createProbeTable(tx);
      await tx\`revoke update, delete on \${tx(PROBE_TABLE)} from \${tx(APP_ROLE)}\`;
      await becomeAppRole(tx);
      await tx\`insert into \${tx(PROBE_TABLE)} (note) values ('a')\`;
    };
    await rolledBack(appendOnly);

    const update = rolledBack(async (tx) => {
      await appendOnly(tx);
      await tx\`update \${tx(PROBE_TABLE)} set note = 'b'\`;
    });
    await expect(update).rejects.toMatchObject(DENIED);

    const remove = rolledBack(async (tx) => {
      await appendOnly(tx);
      await tx\`delete from \${tx(PROBE_TABLE)}\`;
    });
    await expect(remove).rejects.toMatchObject(DENIED);
  });
});
`;

const READ_ON_NEW_TABLES = `
describe("read-only access", () => {
  test("tables later migrations create grant select through default privileges", async () => {
    await rolledBack(async (tx) => {
      await createProbeTable(tx);
      await tx\`insert into \${tx(PROBE_TABLE)} (note) values ('a')\`;
      await becomeAppRole(tx);
      const notes = await tx<{ note: string }[]>\`select note from \${tx(PROBE_TABLE)}\`;
      expect(notes.map((row) => row.note)).toEqual(["a"]);
    });
  });

  test("no existing table in the schema lets the app role write", async () => {
    const writable = await sql<{ tablename: string }[]>\`
      select tablename from pg_tables
      where schemaname = \${SCHEMA}
        and has_table_privilege(\${APP_ROLE}, format('%I.%I', schemaname, tablename), 'INSERT, UPDATE, DELETE')\`;
    expect(writable.map((row) => row.tablename)).toEqual([]);
  });

  test("tables later migrations create deny insert, update and delete", async () => {
    const writes = [
      (tx: TransactionSql) => tx\`insert into \${tx(PROBE_TABLE)} (note) values ('a')\`,
      (tx: TransactionSql) => tx\`update \${tx(PROBE_TABLE)} set note = 'b'\`,
      (tx: TransactionSql) => tx\`delete from \${tx(PROBE_TABLE)}\`,
    ];
    for (const write of writes) {
      const denied = rolledBack(async (tx) => {
        await createProbeTable(tx);
        await becomeAppRole(tx);
        await write(tx);
      });
      await expect(denied).rejects.toMatchObject(DENIED);
    }
  });
});
`;

const DDL_DENIED = `
describe(\`\${APP_ROLE} DDL\`, () => {
  test("truncate is denied, while the owner may", async () => {
    await rolledBack(async (tx) => {
      await createProbeTable(tx);
      await tx\`truncate \${tx(PROBE_TABLE)}\`;
    });

    const asApp = rolledBack(async (tx) => {
      await createProbeTable(tx);
      await becomeAppRole(tx);
      await tx\`truncate \${tx(PROBE_TABLE)}\`;
    });
    await expect(asApp).rejects.toMatchObject(DENIED);
  });

  test("drop and alter of an existing table are denied", async () => {
    const drop = rolledBack(async (tx) => {
      await createProbeTable(tx);
      await becomeAppRole(tx);
      await tx\`drop table \${tx(PROBE_TABLE)}\`;
    });
    await expect(drop).rejects.toMatchObject(DENIED);

    const alter = rolledBack(async (tx) => {
      await createProbeTable(tx);
      await becomeAppRole(tx);
      await tx\`alter table \${tx(PROBE_TABLE)} add column probe text\`;
    });
    await expect(alter).rejects.toMatchObject(DENIED);
  });
`;

const CREATE_DENIED = `
  test("create table in the schema is denied, while the owner may", async () => {
    await rolledBack(createProbeTable);

    const asApp = rolledBack(async (tx) => {
      await becomeAppRole(tx);
      await createProbeTable(tx);
    });
    await expect(asApp).rejects.toMatchObject(DENIED);
  });
`;

const LEDGER_READ = `
  test("the app role can read the ledger", async () => {
    await rolledBack(async (tx) => {
      await becomeAppRole(tx);
      const [row] = await tx<{ count: number }[]>\`
        select count(*)::int as count from \${tx(LEDGER)}\`;
      expect(row?.count).toBeGreaterThan(0);
    });
  });
`;

const LEDGER_READ_DENIED = `
  test("the app role cannot read the ledger", async () => {
    const read = rolledBack(async (tx) => {
      await becomeAppRole(tx);
      await tx\`select count(*) from \${tx(LEDGER)}\`;
    });
    await expect(read).rejects.toMatchObject(DENIED);
  });
`;

const LEDGER_WRITE_DENIED = `
  test("the app role cannot write to the ledger", async () => {
    const forge = rolledBack(async (tx) => {
      await becomeAppRole(tx);
      await tx\`insert into \${tx(LEDGER)} (hash, created_at) values ('forged', 0)\`;
    });
    await expect(forge).rejects.toMatchObject(DENIED);
  });
});
`;

/** The project's grant tests for the app role, one file per rendered state. */
export function appRoleTest(options: AppRoleTestOptions): string {
  const { state } = options;
  const dml = state.access === APP_ROLE_ACCESS_MODE.dml;
  const parts = [
    header(options),
    ROLE_ATTRIBUTES,
    dml ? DML_ON_NEW_TABLES : READ_ON_NEW_TABLES,
    DDL_DENIED,
  ];
  if (state.revokePublicCreate) parts.push(CREATE_DENIED);
  parts.push("});\n", '\ndescribe("migration ledger", () => {');
  parts.push(state.ledgerRead ? LEDGER_READ : LEDGER_READ_DENIED);
  parts.push(LEDGER_WRITE_DENIED);
  return parts.join("");
}

export interface InitdbOptions {
  readonly role: string;
  readonly passwordEnv: string;
}

// The postgres image runs *.sql in docker-entrypoint-initdb.d through psql on
// the first start of an empty data directory only (docker-entrypoint.sh
// docker_process_init_files). A *.sh there is run instead of sourced whenever
// `[ -x ]` passes, which a bind mount can report for a 0644 file. psql's
// \getenv reads the password, so it never passes through a shell or into the
// migration ledger.
export function appRoleInitdb(options: InitdbOptions): string {
  return `-- Gives the app role LOGIN and a password on the local Postgres; the app-role
-- migration then finds it and only grants. Runs once, on an empty data dir.
\\getenv password ${options.passwordEnv}
CREATE ROLE ${quoteIdent(options.role)} LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE PASSWORD :'password';
`;
}
