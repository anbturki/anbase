import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import type { AuthAnswers } from "../src/modules/auth";
import {
  type Caller,
  createRuntime,
  expectOk,
  type Runtime,
  type Table,
} from "./auth-runtime-harness";

const ANSWERS: AuthAnswers = {
  organizations: true,
  personalOrgOnSignUp: true,
  methods: ["password"],
};
const PASSWORD = "password1234";
const ORG_FILE = "auth-organization.ts";

type Row = Record<string, unknown>;
type Where = { field: string; value: unknown };
type Ensure = (adapter: unknown, user: Row) => Promise<void>;

function matches(row: Row, where: readonly Where[]): boolean {
  return where.every((clause) => row[clause.field] === clause.value);
}

/** Unmarks the user's personal organization, as one made before the marker. */
function unmark(runtime: Runtime, userId: string): Row {
  const personal = runtime
    .rows("organization")
    .find((row) => row.personalOwnerId === userId);
  if (personal === undefined) throw new Error("no personal organization");
  delete personal.personalOwnerId;
  return personal;
}

function invite(runtime: Runtime, organizationId: string, id: string): void {
  runtime.rows("invitation").push({
    id,
    organizationId,
    email: `${id}@example.com`,
    role: "member",
    status: "pending",
    inviterId: "someone",
    expiresAt: new Date(Date.now() + 60_000),
    createdAt: new Date(),
  });
}

function statusOf(runtime: Runtime, id: string): unknown {
  return runtime.rows("invitation").find((row) => row.id === id)?.status;
}

async function ensureOf(runtime: Runtime): Promise<Ensure> {
  const lib = await runtime.importLib(ORG_FILE);
  const ensure = lib.ensurePersonalOrganization;
  if (typeof ensure !== "function")
    throw new Error("no ensurePersonalOrganization");
  return (adapter, user) => ensure(adapter, user);
}

/**
 * An adapter over the runtime's rows whose transaction stages its writes and
 * applies them only when the callback returns, like a database rollback;
 * a write outside a transaction fails the test.
 */
function stagingAdapter(tables: Record<string, Table>, failOn?: string) {
  const reads = {
    findOne: async ({ model, where }: { model: string; where: Where[] }) =>
      (tables[model] ?? []).find((row) => matches(row, where)) ?? null,
    findMany: async ({ model, where }: { model: string; where: Where[] }) =>
      (tables[model] ?? []).filter((row) => matches(row, where)),
  };
  type Write = { model: string; where: Where[]; update: Row };
  const apply = (write: Write) => {
    for (const row of tables[write.model] ?? []) {
      if (matches(row, write.where)) Object.assign(row, write.update);
    }
  };
  return {
    ...reads,
    update: async () => {
      throw new Error("written outside a transaction");
    },
    async transaction<R>(callback: (tx: object) => Promise<R>): Promise<R> {
      const staged: Write[] = [];
      const stage = async (write: Write) => {
        if (write.model === failOn) throw new Error(`${failOn} write failed`);
        staged.push(write);
        return null;
      };
      const result = await callback({
        ...reads,
        update: stage,
        updateMany: stage,
      });
      for (const write of staged) apply(write);
      return result;
    },
  };
}

describe("adopting an unmarked personal organization", () => {
  let runtime: Runtime;
  let owner: Caller;

  beforeAll(async () => {
    runtime = await createRuntime(ANSWERS);
    owner = await runtime.signUp("legacy@example.com");
  });

  afterAll(() => runtime.cleanup());

  test("a sign-in marks it and cancels its pending invitations, and no other organization's", async () => {
    const personal = unmark(runtime, owner.userId);
    invite(runtime, String(personal.id), "own-invite");
    invite(runtime, "another-org", "other-invite");
    expectOk(
      await runtime.post("/sign-in/email", {
        email: "legacy@example.com",
        password: PASSWORD,
      }),
    );
    // The memory adapter's transaction replaces the rows it wrote.
    const adopted = runtime
      .rows("organization")
      .find((row) => row.id === personal.id);
    expect(adopted?.personalOwnerId).toBe(owner.userId);
    expect(statusOf(runtime, "own-invite")).toBe("canceled");
    expect(statusOf(runtime, "other-invite")).toBe("pending");
  });

  test("two repairs at once adopt it once and create nothing", async () => {
    const user = await runtime.signUp("racing@example.com");
    unmark(runtime, user.userId);
    const before = runtime.rows("organization").length;
    const ensure = await ensureOf(runtime);
    const { adapter } = await runtime.context();
    const row = runtime.rows("user").find((entry) => entry.id === user.userId);
    if (row === undefined) throw new Error("no user row");
    await Promise.all([ensure(adapter, row), ensure(adapter, row)]);
    const marked = runtime
      .rows("organization")
      .filter((entry) => entry.personalOwnerId === user.userId);
    expect({
      count: runtime.rows("organization").length,
      marked: marked.length,
    }).toEqual({
      count: before,
      marked: 1,
    });
  });

  test("a failed write leaves it unmarked with its invitations open", async () => {
    const user = await runtime.signUp("rollback@example.com");
    const personal = unmark(runtime, user.userId);
    invite(runtime, String(personal.id), "kept-invite");
    const ensure = await ensureOf(runtime);
    const row = runtime.rows("user").find((entry) => entry.id === user.userId);
    if (row === undefined) throw new Error("no user row");
    const failing = stagingAdapter(runtime.tables, "invitation");
    await expect(ensure(failing, row)).rejects.toThrow(
      "invitation write failed",
    );
    expect(personal.personalOwnerId).toBeUndefined();
    expect(statusOf(runtime, "kept-invite")).toBe("pending");
    await ensure(stagingAdapter(runtime.tables), row);
    expect(personal.personalOwnerId).toBe(user.userId);
    expect(statusOf(runtime, "kept-invite")).toBe("canceled");
  });
});

describe("adoption with personalOrgProtection=false", () => {
  test("marks the organization and leaves its invitations open, as on any organization", async () => {
    const runtime = await createRuntime({
      ...ANSWERS,
      personalOrgProtection: false,
    });
    const owner = await runtime.signUp("unprotected@example.com");
    const personal = unmark(runtime, owner.userId);
    invite(runtime, String(personal.id), "open-invite");
    expectOk(
      await runtime.post("/sign-in/email", {
        email: "unprotected@example.com",
        password: PASSWORD,
      }),
    );
    const adopted = runtime
      .rows("organization")
      .find((row) => row.id === personal.id);
    const status = statusOf(runtime, "open-invite");
    runtime.cleanup();
    expect({ marked: adopted?.personalOwnerId, status }).toEqual({
      marked: owner.userId,
      status: "pending",
    });
  });
});
