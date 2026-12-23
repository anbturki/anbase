import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { parseAnswers } from "../src/answers";
import authModule from "../src/modules/auth";
import {
  type Caller,
  createRuntime,
  expectOk,
  expectRefused,
  LIB,
  type Runtime,
} from "./auth-runtime-harness";

const ORG_FILE = `${LIB}/auth-organization.ts`;

describe("auth.organizationLimit", () => {
  test("--answer takes 0 (no limit) or a positive count", () => {
    expect(parseAnswers(["auth.organizationLimit=0"], [authModule])).toEqual({
      auth: { organizationLimit: 0 },
    });
    expect(() =>
      parseAnswers(["auth.organizationLimit=-1"], [authModule]),
    ).toThrow();
  });

  test("the default renders no limit, as better-auth has none", async () => {
    const runtime = await createRuntime({
      organizations: true,
      methods: ["password"],
    });
    const source = await Bun.file(`${runtime.dir}/${ORG_FILE}`).text();
    runtime.cleanup();
    expect(source).not.toContain("organizationLimit");
  });
});

describe("auth.organizationLimit=2", () => {
  let runtime: Runtime;
  let user: Caller;

  beforeAll(async () => {
    runtime = await createRuntime({
      organizations: true,
      organizationLimit: 2,
      methods: ["password"],
    });
    user = await runtime.signUp("maker@example.com");
  });

  afterAll(() => runtime.cleanup());

  test("the file sets it, and a third organization is refused", async () => {
    const source = await Bun.file(`${runtime.dir}/${ORG_FILE}`).text();
    expect(source).toContain("const ORGANIZATION_LIMIT = 2;");
    expect(source).toContain("  organizationLimit: ORGANIZATION_LIMIT,\n");
    for (const slug of ["one", "two"]) {
      expectOk(
        await runtime.post("/organization/create", { name: slug, slug }, user),
      );
    }
    expectRefused(
      await runtime.post(
        "/organization/create",
        { name: "three", slug: "three" },
        user,
      ),
      "You have reached the maximum number of organizations",
    );
  });
});
