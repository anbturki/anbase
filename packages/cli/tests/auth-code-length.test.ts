import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { betterAuth } from "better-auth";
import { memoryAdapter } from "better-auth/adapters/memory";
import { emailOTP } from "better-auth/plugins";
import { parseAnswers } from "../src/answers";
import authModule, { type AuthAnswers } from "../src/modules/auth";
import { clientAuthConfigSource } from "../src/modules/auth/client-config-source";
import { signInEmailCandidates } from "../src/modules/auth/email-sign-in-source";
import { renderAuth } from "./auth-mcp-render";
import { LIB } from "./auth-runtime-harness";

const AUTH_FILE = `${LIB}/auth.ts`;
const SIGN_IN_EMAIL = `${LIB}/auth-sign-in-email.ts`;
const CLIENT_CONFIG = "apps/client/src/lib/auth-config.ts";
const OTP_LENGTH = /otpLength: (\d+),/;

describe("auth.codeLength", () => {
  test("--answer takes 6 to 12 digits", () => {
    expect(parseAnswers(["auth.codeLength=8"], [authModule])).toEqual({
      auth: { codeLength: 8 },
    });
    expect(() => parseAnswers(["auth.codeLength=5"], [authModule])).toThrow();
    expect(() => parseAnswers(["auth.codeLength=13"], [authModule])).toThrow();
  });
});

describe("auth.codeLength render", () => {
  let dir: string;

  beforeAll(() => {
    dir = mkdtempSync(join(tmpdir(), "anbase-auth-code-length-"));
  });

  afterAll(() => {
    rmSync(dir, { recursive: true, force: true });
  });

  async function rendered(name: string, answers: AuthAnswers) {
    const ctx = await renderAuth(join(dir, name), answers);
    return {
      server: await ctx.read(AUTH_FILE),
      client: await ctx.read(CLIENT_CONFIG),
      ctx,
    };
  }

  test("default: no otpLength and the client config as before", async () => {
    const { server, client } = await rendered("default", {});
    expect(server).not.toContain("otpLength");
    expect(client).toBe(clientAuthConfigSource(6));
    expect(client).not.toContain("emailCode");
  });

  test("8: the server's otpLength and the client's code length move together", async () => {
    const { server, client } = await rendered("eight", { codeLength: 8 });
    expect(server).toContain(
      "    emailOTP({\n      storeOTP: OTP_STORAGE,\n      otpLength: 8,\n",
    );
    expect(client).toContain("    emailCode: { length: 8 },\n");
  });

  test("combined delivery writes it into the sign-in email file, which still reads as generated", async () => {
    const { ctx } = await rendered("combined", {
      codeLength: 10,
      emailDelivery: "combined",
      methods: ["emailCode", "emailLink"],
    });
    const source = await ctx.read(SIGN_IN_EMAIL);
    expect(source).toContain("      otpLength: 10,\n");
    expect(signInEmailCandidates(source)).toContain(source);
  });
});

describe("auth.codeLength runtime", () => {
  test("better-auth issues a code of the rendered length", async () => {
    const dir = mkdtempSync(join(tmpdir(), "anbase-auth-code-runtime-"));
    const ctx = await renderAuth(dir, { codeLength: 8 });
    const rendered = OTP_LENGTH.exec(await ctx.read(AUTH_FILE))?.[1];
    rmSync(dir, { recursive: true, force: true });
    const codes: string[] = [];
    const auth = betterAuth({
      database: memoryAdapter({
        user: [],
        session: [],
        account: [],
        verification: [],
      }),
      secret: "a-test-secret-that-is-long-enough-000",
      baseURL: "http://localhost:8080",
      plugins: [
        emailOTP({
          otpLength: Number(rendered),
          sendVerificationOTP: async ({ otp }) => {
            codes.push(otp);
          },
        }),
      ],
    });
    await auth.api.sendVerificationOTP({
      body: { email: "digits@example.com", type: "sign-in" },
    });
    expect(codes.map((code) => code.length)).toEqual([8]);
  });
});
