import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import type { BetterAuthPlugin } from "better-auth";
import type { AuthAnswers } from "../src/modules/auth";
import { disabledPaths } from "../src/modules/auth/disabled-paths";
import { enabledMethods } from "../src/modules/auth/methods";
import {
  createRuntime,
  expectOk,
  ORIGIN,
  type Runtime,
} from "./auth-runtime-harness";

const ANSWERS: AuthAnswers = {
  methods: ["password", "emailCode", "emailLink"],
  emailDelivery: "combined",
  emailExpiresInSeconds: 600,
};

const EMAIL = "reader@example.test";
const CODE = /\n(\d{6})\n/;
const LINK = /Sign in: (\S+)/;

interface Sent {
  readonly to: string;
  readonly subject?: string;
  readonly text?: string;
}

let runtime: Runtime;
let sent: Sent[] = [];

function isPluginList(value: unknown): value is BetterAuthPlugin[] {
  return Array.isArray(value);
}

beforeAll(async () => {
  runtime = await createRuntime(ANSWERS, async (importLib) => {
    const signIn = await importLib("auth-sign-in-email.ts");
    const factory = signIn.signInEmailPlugins;
    if (typeof factory !== "function") throw new Error("no signInEmailPlugins");
    const plugins: unknown = factory((url: string) => url);
    if (!isPluginList(plugins)) throw new Error("plugins is not a list");
    return {
      plugins,
      disabledPaths: disabledPaths(enabledMethods(ANSWERS), true),
    };
  });
  const mail = await runtime.importLib("auth-email.ts");
  if (!Array.isArray(mail.sent)) throw new Error("no sent list");
  sent = mail.sent;
});

afterAll(() => {
  runtime.cleanup();
});

function only(message: Sent | undefined): { code: string; link: string } {
  const text = message?.text ?? "";
  return {
    code: CODE.exec(text)?.[1] ?? "",
    link: LINK.exec(text)?.[1] ?? "",
  };
}

describe("emailDelivery=combined against better-auth", () => {
  test("one request sends one message carrying a code and a link, both usable", async () => {
    expectOk(
      await runtime.post("/sign-in/magic-link", {
        email: EMAIL,
        callbackURL: "/dashboard",
      }),
    );
    expect(sent.map((message) => message.to)).toEqual([EMAIL]);
    const [message] = sent;
    expect(message?.subject).toBe("Sign in to demo");
    expect(message?.text).toContain("This expires in 10 minutes");
    const { code, link } = only(message);
    expect(code).toMatch(/^\d{6}$/);
    expect(link.startsWith(`${ORIGIN}/api/auth/magic-link/verify?token=`)).toBe(
      true,
    );

    const stored = runtime.rows("verification").map((row) => String(row.value));
    expect(stored.some((value) => value.startsWith(`${code}:`))).toBe(false);

    expectOk(
      await runtime.post("/sign-in/email-otp", { email: EMAIL, otp: code }),
    );

    const verified = await runtime.handle(new Request(link));
    expect(verified.status).toBe(302);
    expect(verified.headers.get("location")).toBe(`${ORIGIN}/dashboard`);
    expect(verified.headers.getSetCookie().length).toBeGreaterThan(0);
  });

  test("a sign-in code alone cannot be requested", async () => {
    const reply = await runtime.post("/email-otp/send-verification-otp", {
      email: EMAIL,
      type: "sign-in",
    });
    expect(reply.status).toBe(404);
  });
});
