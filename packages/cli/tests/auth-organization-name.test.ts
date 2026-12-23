import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { parseAnswers } from "../src/answers";
import authModule from "../src/modules/auth";
import {
  type Caller,
  createRuntime,
  expectOk,
  LIB,
  type Reply,
  type Runtime,
} from "./auth-runtime-harness";

const ORG_FILE = `${LIB}/auth-organization.ts`;
const INVITATION_FILE = `${LIB}/auth-invitation-email.ts`;
const TOO_LONG = "ORGANIZATION_NAME_TOO_LONG";

function expectTooLong(reply: Reply, max: number): void {
  expect({ status: reply.status, body: reply.body }).toEqual({
    status: 400,
    body: {
      code: TOO_LONG,
      message: `An organization name may have at most ${max} characters.`,
    },
  });
}

async function created(
  runtime: Runtime,
  caller: Caller,
  name: string,
  slug: string,
) {
  return runtime.post("/organization/create", { name, slug }, caller);
}

describe("auth.organizationNameMaxLength", () => {
  test("--answer takes 1 to 1000", () => {
    expect(
      parseAnswers(["auth.organizationNameMaxLength=40"], [authModule]),
    ).toEqual({
      auth: { organizationNameMaxLength: 40 },
    });
    expect(() =>
      parseAnswers(["auth.organizationNameMaxLength=0"], [authModule]),
    ).toThrow();
    expect(() =>
      parseAnswers(["auth.organizationNameMaxLength=1001"], [authModule]),
    ).toThrow();
  });
});

describe("default: 100, the invitation email's own limit", () => {
  let runtime: Runtime;
  let owner: Caller;

  beforeAll(async () => {
    runtime = await createRuntime({
      organizations: true,
      methods: ["password"],
    });
    owner = await runtime.signUp("long-names@example.com");
  });

  afterAll(() => runtime.cleanup());

  test("both files read the same limit", async () => {
    const organization = await Bun.file(`${runtime.dir}/${ORG_FILE}`).text();
    const invitation = await Bun.file(
      `${runtime.dir}/${INVITATION_FILE}`,
    ).text();
    expect(organization).toContain("export const ORGANIZATION_NAME_MAX = 100;");
    expect(invitation).toContain("const ORGANIZATION_NAME_MAX = 100;");
  });

  test("a 100-character name is created; 101 is refused with a code, and no row is written", async () => {
    expectOk(await created(runtime, owner, "a".repeat(100), "exactly-100"));
    const before = runtime.rows("organization").length;
    expectTooLong(
      await created(runtime, owner, "b".repeat(101), "too-long"),
      100,
    );
    expect(runtime.rows("organization")).toHaveLength(before);
  });

  test("renaming to a longer name is refused, so no invitation is sent for it", async () => {
    const reply = await created(runtime, owner, "Short", "short");
    expectOk(reply);
    const organizationId = String(reply.body.id);
    expectTooLong(
      await runtime.post(
        "/organization/update",
        { organizationId, data: { name: "c".repeat(101) } },
        owner,
      ),
      100,
    );
    expectOk(
      await runtime.post(
        "/organization/update",
        { organizationId, data: { slug: "still-short" } },
        owner,
      ),
    );
  });
});

describe("auth.organizationNameMaxLength=10", () => {
  let runtime: Runtime;
  let owner: Caller;

  beforeAll(async () => {
    runtime = await createRuntime({
      organizations: true,
      organizationNameMaxLength: 10,
      personalOrgOnSignUp: true,
      methods: ["password"],
    });
    owner = await runtime.signUp("averyveryverylongname@example.com");
  });

  afterAll(() => runtime.cleanup());

  test("the answer moves the limit, and a personal organization's name is cut to it", async () => {
    expectTooLong(await created(runtime, owner, "eleven-char", "eleven"), 10);
    expectOk(await created(runtime, owner, "ten-chars!", "ten"));
    const personal = runtime
      .rows("organization")
      .find((row) => String(row.slug).startsWith("personal-"));
    expect(personal?.name).toBe("averyveryv");
  });
});

const LONGER_NAME_EXTENSION = `import type { AuthExtension } from "./auth-extension";

export const appAuth = {
  plugins: [] as const,
  organizationHooks: {
    beforeCreateOrganization: async ({ organization }) => ({
      data: { ...organization, name: \`\${organization.name}\${"x".repeat(200)}\` },
    }),
  },
} satisfies AuthExtension;
`;

describe("the limit holds whatever path the name takes", () => {
  test("a project hook returning a longer name is refused", async () => {
    const runtime = await createRuntime(
      { organizations: true, methods: ["password"] },
      async (_importLib, root) => {
        writeFileSync(join(root, LIB, "auth-app.ts"), LONGER_NAME_EXTENSION);
        return {};
      },
    );
    const owner = await runtime.signUp("hooked@example.com");
    const reply = await created(runtime, owner, "Short", "hooked");
    runtime.cleanup();
    expectTooLong(reply, 100);
  });

  test("the server-side updateOrganization call is refused too", async () => {
    const runtime = await createRuntime({
      organizations: true,
      methods: ["password"],
    });
    const owner = await runtime.signUp("server-side@example.com");
    const made = await created(runtime, owner, "Server", "server-side");
    const { auth } = await runtime.importLib("auth.ts");
    const update = Reflect.get(
      Object(Reflect.get(Object(auth), "api")),
      "updateOrganization",
    );
    if (typeof update !== "function") throw new Error("no updateOrganization");
    let code: unknown;
    try {
      await update({
        body: {
          organizationId: String(made.body.id),
          data: { name: "s".repeat(101) },
        },
        headers: new Headers({ cookie: owner.cookie }),
      });
    } catch (error) {
      code = Reflect.get(Object(Reflect.get(Object(error), "body")), "code");
    }
    runtime.cleanup();
    expect(code).toBe("ORGANIZATION_NAME_TOO_LONG");
  });

  test("a personal organization's name is cut at a whole character, never inside a surrogate pair", async () => {
    const runtime = await createRuntime({
      organizations: true,
      organizationNameMaxLength: 5,
      personalOrgOnSignUp: true,
      methods: ["password"],
    });
    const { auth } = await runtime.importLib("auth.ts");
    const signUpEmail = Reflect.get(
      Object(Reflect.get(Object(auth), "api")),
      "signUpEmail",
    );
    if (typeof signUpEmail !== "function") throw new Error("no signUpEmail");
    const reply: unknown = await signUpEmail({
      body: {
        email: "emoji@example.com",
        password: "password1234",
        name: "ab\u{1F600}\u{1F600}",
      },
    });
    const userId = String(
      Reflect.get(Object(Reflect.get(Object(reply), "user")), "id"),
    );
    const personal = runtime
      .rows("organization")
      .find((row) => row.personalOwnerId === userId);
    runtime.cleanup();
    expect(personal?.name).toBe("ab\u{1F600}");
  });
});
