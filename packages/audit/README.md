# @anbase/audit

Append-only audit events: an `AuditPort` with a `drizzle-postgres` adapter,
keyset listing per scope (tenant, account, project), metadata redaction and a
size cap, and a table factory for the consumer's drizzle schema.

Part of [anbase](../../README.md). Zero business logic: see the boundary check
at `tools/boundary/`.

## Usage

```ts
import { createAuditPort, createAuditTable } from "@anbase/audit";
import { createKeysetCursorCodec } from "@anbase/db";

export const auditEvents = createAuditTable(); // in the drizzle schema
// createAuditTable({ scopeRequired: true }) when every event has a scope

const audit = createAuditPort({
  adapter: "drizzle-postgres",
  options: {
    db,
    table: auditEvents,
    cursorCodec: createKeysetCursorCodec(env.AUDIT_CURSOR_KEY),
  },
  redactKeys: ["ssn"],
});

await db.transaction(async (tx) => {
  await updateDocument(tx, input);
  await audit.append(
    {
      action: "document.updated",
      actor: { kind: "user", id: session.userId },
      targets: [{ kind: "document", id: input.id }],
      scopeId: session.accountId,
      surface: "http",
      requestId,
      metadata: { fields: ["title"] },
    },
    { executor: tx },
  );
});

const page = await audit.list({ scopeId: session.accountId, limit: 50 });
// inside a transaction: audit.list(query, { executor: tx }) sees its uncommitted rows
```

The full reference (every option and its default, the table shape, and the
failure modes) is the `anbase-audit` skill.

## Tests

The adapter tests run against a real Postgres and are skipped without one:

```sh
docker run --rm -d -p 127.0.0.1:55433:5432 -e POSTGRES_PASSWORD=audit-test postgres:17-alpine
AUDIT_TEST_DATABASE_URL=postgres://postgres:audit-test@127.0.0.1:55433/postgres \
  bun test --isolate packages/audit
```
