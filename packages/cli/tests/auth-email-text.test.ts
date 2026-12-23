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
import { parseAnswers } from "../src/answers";
import { listBuiltInModules } from "../src/discovery";
import { signInEmailCandidates } from "../src/modules/auth/email-sign-in-source";
import { invitationEmailCandidates } from "../src/modules/auth/invitation-email-source";
import { renderAuth } from "./auth-mcp-render";
import { LIB } from "./auth-runtime-harness";
import { createProject, type Project } from "./auth-schema-project";

const SIGN_IN_EMAIL = `${LIB}/auth-sign-in-email.ts`;
const INVITATION = `${LIB}/auth-invitation-email.ts`;
const PASSWORDLESS = ["emailCode", "emailLink"] as const;

describe("auth.emailTextLink and auth.emailTextCode", () => {
  let dir: string;

  beforeAll(() => {
    dir = mkdtempSync(join(tmpdir(), "anbase-auth-email-text-"));
  });

  afterAll(() => {
    rmSync(dir, { recursive: true, force: true });
  });

  test("default: no text option, as every sign-in email auth wrote before", async () => {
    const ctx = await renderAuth(join(dir, "default"), {
      methods: PASSWORDLESS,
      emailDelivery: "combined",
    });
    const source = await ctx.read(SIGN_IN_EMAIL);
    expect(source).not.toContain("text: {");
    expect(signInEmailCandidates(source)).toContain(source);
  });

  test("the sign-in email gets both wordings, \\n as a line break, and still reads as generated", async () => {
    const ctx = await renderAuth(join(dir, "sign-in"), {
      methods: PASSWORDLESS,
      emailDelivery: "combined",
      emailLocale: "ar",
      emailTextLink: "{label}:\\n{href}",
      emailTextCode: "{label} {code}",
    });
    const source = await ctx.read(SIGN_IN_EMAIL);
    expect(source).toContain(`  text: {
    link: "{label}:\\n{href}",
    code: "{label} {code}",
  },
  messages: SIGN_IN_EMAIL_MESSAGES_AR,`);
    expect(signInEmailCandidates(source)).toContain(source);
  });

  test("the invitation email takes the link wording only, laid out as biome writes it", async () => {
    const ctx = await renderAuth(join(dir, "invitation"), {
      organizations: true,
      emailDarkMode: false,
      emailTextLink: "{label}:\\n{href}",
      emailTextCode: "{label} {code}",
    });
    const source = await ctx.read(INVITATION);
    expect(source).toContain(`  {
    locale: LOCALE,
    colorSchemes: ["light"],
    text: {
      link: "{label}:\\n{href}",
    },
  },
);`);
    expect(source).not.toContain("{label} {code}");
    expect(invitationEmailCandidates(source)).toContain(source);
  });

  test("a wording without its placeholder, or with a quote or backslash, is refused", () => {
    const auth = listBuiltInModules().find((m) => m.id === "auth");
    if (!auth) throw new Error("no auth module");
    expect(
      parseAnswers(["auth.emailTextLink={label} - {href}"], [auth]),
    ).toEqual({ auth: { emailTextLink: "{label} - {href}" } });
    for (const bad of [
      "auth.emailTextLink={label}",
      'auth.emailTextLink="{href}"',
      "auth.emailTextLink={href}\\t",
      "auth.emailTextCode={label}",
    ]) {
      expect(() => parseAnswers([bad], [auth])).toThrow("keeps {");
    }
  });
});

describe("auth.emailTextLink upgrade round trip", () => {
  let project: Project;

  beforeEach(() => {
    project = createProject();
  });

  afterEach(() => {
    project.cleanup();
  });

  test("set then cleared leaves the sign-in email as it started", async () => {
    await project.init();
    expect(
      await project.upgrade(
        ["auth.methods=emailCode, emailLink", "auth.emailDelivery=combined"],
        true,
      ),
    ).toBe(0);
    const before = project.read(SIGN_IN_EMAIL);
    expect(
      await project.upgrade(["auth.emailTextLink={label}:\\n{href}"], true),
    ).toBe(0);
    expect(project.read(SIGN_IN_EMAIL)).toContain('link: "{label}:\\n{href}",');
    expect(await project.upgrade(["auth.emailTextLink="], true)).toBe(0);
    expect(project.read(SIGN_IN_EMAIL)).toBe(before);
  });
});
