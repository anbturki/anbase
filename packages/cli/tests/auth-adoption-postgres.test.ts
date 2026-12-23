import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { createPostgresDb } from "@anbase/db";
import { type BetterAuthPlugin, betterAuth } from "better-auth";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { boolean, pgSchema, text, timestamp } from "drizzle-orm/pg-core";
import { AUTH_ADAPTER_OPTIONS } from "../src/modules/auth/auth-config-source";
import {
  createRuntime,
  LIB,
  loggedLines,
  type Runtime,
} from "./auth-runtime-harness";

/**
 * Runs only with a reachable Postgres: `AUTH_TEST_DATABASE_URL=postgres://...`.
 * Each run works in its own schema and drops it afterwards.
 */
// biome-ignore lint/suspicious/noUndeclaredEnvVars: `bun test` runs outside turbo, so no turbo cache key depends on it.
const databaseUrl = process.env.AUTH_TEST_DATABASE_URL ?? "";
const schemaName = `auth_adoption_${process.pid}_${Date.now()}`;
const ORIGIN = "http://localhost:3001";
const SIGN_UP_TIMEOUT_MS = 10_000;

type AdapterOptions = {
  readonly provider: "pg";
  readonly transaction: boolean;
};
type Ensure = (
  adapter: unknown,
  user: Record<string, unknown>,
) => Promise<void>;

// Columns named as better-auth's fields, so one table serves the adapter as is.
const DDL = [
  `create table "user" ("id" text primary key, "name" text not null, "email" text not null unique, "emailVerified" boolean not null, "image" text, "createdAt" timestamp not null, "updatedAt" timestamp not null)`,
  `create table "session" ("id" text primary key, "expiresAt" timestamp not null, "token" text not null unique, "createdAt" timestamp not null, "updatedAt" timestamp not null, "ipAddress" text, "userAgent" text, "userId" text not null references "user"("id") on delete cascade, "activeOrganizationId" text)`,
  `create table "account" ("id" text primary key, "accountId" text not null, "providerId" text not null, "userId" text not null references "user"("id") on delete cascade, "accessToken" text, "refreshToken" text, "idToken" text, "accessTokenExpiresAt" timestamp, "refreshTokenExpiresAt" timestamp, "scope" text, "password" text, "createdAt" timestamp not null, "updatedAt" timestamp not null)`,
  `create table "verification" ("id" text primary key, "identifier" text not null, "value" text not null, "expiresAt" timestamp not null, "createdAt" timestamp not null, "updatedAt" timestamp not null)`,
  `create table "organization" ("id" text primary key, "name" text not null, "slug" text not null unique, "logo" text, "createdAt" timestamp not null, "metadata" text, "personalOwnerId" text unique references "user"("id") on delete cascade)`,
  `create table "member" ("id" text primary key, "organizationId" text not null references "organization"("id") on delete cascade, "userId" text not null references "user"("id") on delete cascade, "role" text not null, "createdAt" timestamp not null)`,
  `create table "invitation" ("id" text primary key, "organizationId" text not null references "organization"("id") on delete cascade, "email" text not null, "role" text, "status" text not null, "expiresAt" timestamp not null, "createdAt" timestamp not null, "inviterId" text not null)`,
];

function tables(schema: ReturnType<typeof pgSchema>) {
  const id = text("id").primaryKey();
  return {
    user: schema.table("user", {
      id,
      name: text("name").notNull(),
      email: text("email").notNull(),
      emailVerified: boolean("emailVerified").notNull(),
      image: text("image"),
      createdAt: timestamp("createdAt").notNull(),
      updatedAt: timestamp("updatedAt").notNull(),
    }),
    session: schema.table("session", {
      id: text("id").primaryKey(),
      expiresAt: timestamp("expiresAt").notNull(),
      token: text("token").notNull(),
      createdAt: timestamp("createdAt").notNull(),
      updatedAt: timestamp("updatedAt").notNull(),
      ipAddress: text("ipAddress"),
      userAgent: text("userAgent"),
      userId: text("userId").notNull(),
      activeOrganizationId: text("activeOrganizationId"),
    }),
    account: schema.table("account", {
      id: text("id").primaryKey(),
      accountId: text("accountId").notNull(),
      providerId: text("providerId").notNull(),
      userId: text("userId").notNull(),
      accessToken: text("accessToken"),
      refreshToken: text("refreshToken"),
      idToken: text("idToken"),
      accessTokenExpiresAt: timestamp("accessTokenExpiresAt"),
      refreshTokenExpiresAt: timestamp("refreshTokenExpiresAt"),
      scope: text("scope"),
      password: text("password"),
      createdAt: timestamp("createdAt").notNull(),
      updatedAt: timestamp("updatedAt").notNull(),
    }),
    verification: schema.table("verification", {
      id: text("id").primaryKey(),
      identifier: text("identifier").notNull(),
      value: text("value").notNull(),
      expiresAt: timestamp("expiresAt").notNull(),
      createdAt: timestamp("createdAt").notNull(),
      updatedAt: timestamp("updatedAt").notNull(),
    }),
    organization: schema.table("organization", {
      id: text("id").primaryKey(),
      name: text("name").notNull(),
      slug: text("slug").notNull(),
      logo: text("logo"),
      createdAt: timestamp("createdAt").notNull(),
      metadata: text("metadata"),
      personalOwnerId: text("personalOwnerId"),
    }),
    member: schema.table("member", {
      id: text("id").primaryKey(),
      organizationId: text("organizationId").notNull(),
      userId: text("userId").notNull(),
      role: text("role").notNull(),
      createdAt: timestamp("createdAt").notNull(),
    }),
    invitation: schema.table("invitation", {
      id: text("id").primaryKey(),
      organizationId: text("organizationId").notNull(),
      email: text("email").notNull(),
      role: text("role"),
      status: text("status").notNull(),
      expiresAt: timestamp("expiresAt").notNull(),
      createdAt: timestamp("createdAt").notNull(),
      inviterId: text("inviterId").notNull(),
    }),
  };
}

function isPluginList(value: unknown): value is BetterAuthPlugin[] {
  return Array.isArray(value);
}

describe.skipIf(databaseUrl === "")(
  "personal organizations on Postgres",
  () => {
    const { db, queryClient: client } = createPostgresDb({
      url: databaseUrl,
      schema: tables(pgSchema(schemaName)),
      options: { connection: { search_path: schemaName } },
    });
    let runtime: Runtime;
    let plugins: BetterAuthPlugin[];
    let ensure: Ensure;

    function authWith(options: AdapterOptions) {
      return betterAuth({
        database: drizzleAdapter(db, { ...options }),
        secret: "a-test-secret-that-is-long-enough-000",
        baseURL: ORIGIN,
        emailAndPassword: { enabled: true },
        plugins,
      });
    }

    async function signUp(auth: ReturnType<typeof authWith>, email: string) {
      const request = new Request(`${ORIGIN}/api/auth/sign-up/email`, {
        method: "POST",
        headers: { "content-type": "application/json", origin: ORIGIN },
        body: JSON.stringify({ email, password: "password1234", name: "pg" }),
      });
      const timeout = new Promise<never>((_, reject) =>
        setTimeout(() => reject(new Error("sign-up hung")), SIGN_UP_TIMEOUT_MS),
      );
      const response = await Promise.race([auth.handler(request), timeout]);
      const body: unknown = await response.json();
      return {
        status: response.status,
        userId: String(
          Reflect.get(Object(Reflect.get(Object(body), "user")), "id"),
        ),
      };
    }

    async function personalOf(userId: string) {
      return client`select "id", "personalOwnerId" from "organization" where "slug" = ${`personal-${userId}`}`;
    }

    beforeAll(async () => {
      await client.unsafe(`create schema "${schemaName}"`);
      for (const statement of DDL) await client.unsafe(statement);
      runtime = await createRuntime({
        organizations: true,
        personalOrgOnSignUp: true,
        methods: ["password"],
      });
      const lib = await runtime.importLib("auth-organization.ts");
      const list = lib.organizationPlugins;
      if (!isPluginList(list)) throw new Error("no organizationPlugins");
      plugins = list;
      const found = lib.ensurePersonalOrganization;
      if (typeof found !== "function")
        throw new Error("no ensurePersonalOrganization");
      ensure = (adapter, user) => found(adapter, user);
    });

    afterAll(async () => {
      runtime?.cleanup();
      await client.unsafe(`drop schema if exists "${schemaName}" cascade`);
      await client.end();
    });

    test("the generated auth.ts passes the adapter options this suite runs as generated", async () => {
      const rendered = await Bun.file(
        `${runtime.dir}/${LIB}/auth.rendered.txt`,
      ).text();
      expect(rendered).toContain(
        '  // Real transactions: every multi-row write commits or rolls back whole.\n  database: drizzleAdapter(database.db, {\n    provider: "pg",\n    transaction: true,\n  })',
      );
      expect(AUTH_ADAPTER_OPTIONS).toEqual({
        provider: "pg",
        transaction: true,
      });
    });

    test("sign-up inside better-auth's own transaction gets its personal organization once it commits", async () => {
      const auth = authWith(AUTH_ADAPTER_OPTIONS);
      loggedLines();
      const { status, userId } = await signUp(auth, "pg-sign-up@example.com");
      expect(status).toBe(200);
      const [personal] = await personalOf(userId);
      expect(personal?.personalOwnerId).toBe(userId);
      expect(loggedLines()).toEqual([]);
    });

    test("a repair that fails during sign-up neither aborts it nor blocks the next sign-in's repair", async () => {
      const auth = authWith(AUTH_ADAPTER_OPTIONS);
      await client.unsafe(
        `create or replace function "${schemaName}".refuse_org() returns trigger language plpgsql as $$ begin raise exception 'organization write refused'; end $$`,
      );
      await client.unsafe(
        `create trigger refuse_org_insert before insert on "${schemaName}"."organization" for each row execute function "${schemaName}".refuse_org()`,
      );
      loggedLines();
      const email = "pg-failing-repair@example.com";
      const { status, userId } = await signUp(auth, email);
      const logged = loggedLines();
      await client.unsafe(
        `drop trigger refuse_org_insert on "${schemaName}"."organization"`,
      );
      expect({ status, created: (await personalOf(userId)).length }).toEqual({
        status: 200,
        created: 0,
      });
      expect(logged).toContainEqual({
        level: "error",
        message: "personal organization creation failed",
      });
      const signIn = await auth.handler(
        new Request(`${ORIGIN}/api/auth/sign-in/email`, {
          method: "POST",
          headers: { "content-type": "application/json", origin: ORIGIN },
          body: JSON.stringify({ email, password: "password1234" }),
        }),
      );
      expect(signIn.status).toBe(200);
      const [personal] = await personalOf(userId);
      expect(personal?.personalOwnerId).toBe(userId);
    });

    test("a failed adoption rolls back the marker with the generated options, and does not without transactions", async () => {
      const results: Record<string, unknown> = {};
      const runs = {
        generated: AUTH_ADAPTER_OPTIONS,
        off: { ...AUTH_ADAPTER_OPTIONS, transaction: false },
      } as const;
      for (const [run, options] of Object.entries(runs)) {
        const auth = authWith(options);
        const email = `pg-rollback-${run}@example.com`;
        const { userId } = await signUp(auth, email);
        const [personal] = await personalOf(userId);
        const organizationId = String(personal?.id);
        await client`update "organization" set "personalOwnerId" = null where "id" = ${organizationId}`;
        await client`insert into "invitation" values (${`inv-${run}`}, ${organizationId}, 'x@example.com', 'member', 'pending', now() + interval '1 day', now(), ${userId})`;
        await client.unsafe(
          `create or replace function "${schemaName}".refuse() returns trigger language plpgsql as $$ begin raise exception 'invitation write refused'; end $$`,
        );
        await client.unsafe(
          `create trigger refuse_update before update on "${schemaName}"."invitation" for each row execute function "${schemaName}".refuse()`,
        );
        const { adapter } = await auth.$context;
        const user = { id: userId, email, name: "pg" };
        await expect(ensure(adapter, user)).rejects.toThrow();
        await client.unsafe(
          `drop trigger refuse_update on "${schemaName}"."invitation"`,
        );
        const [after] =
          await client`select "personalOwnerId" from "organization" where "id" = ${organizationId}`;
        results[run] = after?.personalOwnerId ?? null;
      }
      expect(results).toEqual({ generated: null, off: expect.any(String) });
    });
  },
);
