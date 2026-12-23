import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  test,
} from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { signInEmailCandidates } from "../src/modules/auth/email-sign-in-source";
import { renderAuth } from "./auth-mcp-render";
import { LIB } from "./auth-runtime-harness";
import { createProject, type Project } from "./auth-schema-project";

const SIGN_IN_EMAIL = `${LIB}/auth-sign-in-email.ts`;
const PASSWORDLESS = ["emailCode", "emailLink"] as const;

describe("auth.emailDarkMode", () => {
  let dir: string;

  beforeAll(() => {
    dir = mkdtempSync(join(tmpdir(), "anbase-auth-dark-mode-"));
  });

  afterAll(() => {
    rmSync(dir, { recursive: true, force: true });
  });

  test("default: no colorSchemes text, matching every sign-in email auth wrote before 0.19.0", async () => {
    const ctx = await renderAuth(join(dir, "default"), {
      methods: PASSWORDLESS,
      emailDelivery: "combined",
    });
    const source = await ctx.read(SIGN_IN_EMAIL);
    expect(source).not.toContain("colorSchemes");
    expect(signInEmailCandidates(source)).toContain(source);
  });

  test("false: light-only, and the file still reads as generated", async () => {
    const ctx = await renderAuth(join(dir, "light-only"), {
      methods: PASSWORDLESS,
      emailDelivery: "combined",
      emailDarkMode: false,
    });
    const source = await ctx.read(SIGN_IN_EMAIL);
    expect(source).toContain('  colorSchemes: ["light"],\n');
    expect(signInEmailCandidates(source)).toContain(source);
  });
});

describe("auth.emailDarkMode upgrade round trip", () => {
  let project: Project;

  beforeEach(() => {
    project = createProject();
  });

  afterEach(() => {
    project.cleanup();
  });

  test("false then true leaves the sign-in email as it started", async () => {
    await project.init();
    expect(
      await project.upgrade(
        ["auth.methods=emailCode, emailLink", "auth.emailDelivery=combined"],
        true,
      ),
    ).toBe(0);
    expect(project.read(SIGN_IN_EMAIL)).not.toContain("colorSchemes");
    expect(await project.upgrade(["auth.emailDarkMode=false"], true)).toBe(0);
    expect(project.read(SIGN_IN_EMAIL)).toContain('colorSchemes: ["light"]');
    expect(await project.upgrade(["auth.emailDarkMode=true"], true)).toBe(0);
    expect(project.read(SIGN_IN_EMAIL)).not.toContain("colorSchemes");
  });
});
