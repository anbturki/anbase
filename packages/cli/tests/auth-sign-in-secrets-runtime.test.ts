import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import type { BetterAuthPlugin } from "better-auth";
import { emailOTP, magicLink } from "better-auth/plugins";
import type { AuthAnswers } from "../src/modules/auth";
import { disabledPaths } from "../src/modules/auth/disabled-paths";
import { enabledMethods } from "../src/modules/auth/methods";
import { AUTH_SIGN_IN_SECRETS_FILE } from "../src/modules/auth/sign-in-secrets";
import {
  createRuntime,
  expectOk,
  ORIGIN,
  type Runtime,
} from "./auth-runtime-harness";

const SECRETS_FILE = `${AUTH_SIGN_IN_SECRETS_FILE.file}.ts`;
const CODE = /\n(\d{6})\n/;
const LINK = /Sign in: (\S+)/;
const CALLBACK = "/dashboard";
const TIE_BREAK_MS = 5;

function isPluginList(value: unknown): value is BetterAuthPlugin[] {
  return Array.isArray(value);
}

async function secretsPlugins(
  importLib: (file: string) => Promise<Record<string, unknown>>,
): Promise<BetterAuthPlugin[]> {
  const loaded = await importLib(SECRETS_FILE);
  const plugins: unknown = loaded[AUTH_SIGN_IN_SECRETS_FILE.exported];
  if (!isPluginList(plugins)) throw new Error("no sign-in secrets plugins");
  return plugins;
}

async function spendLink(runtime: Runtime, link: string): Promise<string> {
  const response = await runtime.handle(new Request(link));
  expect(response.status).toBe(302);
  return response.headers.get("location") ?? "";
}

describe("emailDelivery=combined: one secret signs in, the other is gone", () => {
  const answers: AuthAnswers = {
    methods: ["emailCode", "emailLink"],
    emailDelivery: "combined",
    emailRevokeSibling: "all",
  };
  let runtime: Runtime;
  let sent: { to: string; text?: string }[] = [];

  beforeAll(async () => {
    runtime = await createRuntime(answers, async (importLib) => {
      const signIn = await importLib("auth-sign-in-email.ts");
      const factory = signIn.signInEmailPlugins;
      if (typeof factory !== "function") throw new Error("no plugins");
      const plugins: unknown = factory((url: string) => url);
      if (!isPluginList(plugins)) throw new Error("plugins is not a list");
      return {
        plugins: [...plugins, ...(await secretsPlugins(importLib))],
        disabledPaths: disabledPaths(enabledMethods(answers), true),
      };
    });
    const mail = await runtime.importLib("auth-email.ts");
    if (!Array.isArray(mail.sent)) throw new Error("no sent list");
    sent = mail.sent;
  });

  afterAll(() => runtime.cleanup());

  async function requestBoth(email: string) {
    expectOk(
      await runtime.post("/sign-in/magic-link", {
        email,
        callbackURL: CALLBACK,
      }),
    );
    const text = sent.at(-1)?.text ?? "";
    return {
      code: CODE.exec(text)?.[1] ?? "",
      link: LINK.exec(text)?.[1] ?? "",
    };
  }

  test("the code signs in, then the link from the same message is refused", async () => {
    const email = "code-first@example.test";
    const { code, link } = await requestBoth(email);
    expectOk(await runtime.post("/sign-in/email-otp", { email, otp: code }));
    expect(await spendLink(runtime, link)).toContain("error=INVALID_TOKEN");
  });

  test("the link signs in, then the code from the same message is refused", async () => {
    const email = "link-first@example.test";
    const { code, link } = await requestBoth(email);
    expect(await spendLink(runtime, link)).toBe(`${ORIGIN}${CALLBACK}`);
    const reply = await runtime.post("/sign-in/email-otp", {
      email,
      otp: code,
    });
    expect(reply.status).toBe(400);
  });

  test("a link from an earlier message is refused too, and nothing is left behind", async () => {
    const email = "Two-Requests@example.test";
    const first = await requestBoth(email);
    // better-auth reads an address's newest code by createdAt; two requests
    // in one millisecond tie.
    await Bun.sleep(TIE_BREAK_MS);
    const second = await requestBoth(email);
    expectOk(
      await runtime.post("/sign-in/email-otp", { email, otp: second.code }),
    );
    expect(await spendLink(runtime, first.link)).toContain(
      "error=INVALID_TOKEN",
    );
    const left = runtime
      .rows("verification")
      .map((row) => String(row.identifier))
      .filter((id) => id.includes("two-requests@example.test"));
    expect(left).toEqual([]);
  });
});

describe("emailDelivery=separate: a code sign-in revokes a link asked for apart", () => {
  const answers: AuthAnswers = { methods: ["emailCode", "emailLink"] };
  const mail: { email: string; secret: string }[] = [];
  let runtime: Runtime;

  beforeAll(async () => {
    runtime = await createRuntime(answers, async (importLib) => ({
      plugins: [
        magicLink({
          storeToken: "hashed",
          sendMagicLink: async ({ email, url }) => {
            mail.push({ email, secret: url });
          },
        }),
        emailOTP({
          storeOTP: "hashed",
          sendVerificationOTP: async ({ email, otp }) => {
            mail.push({ email, secret: otp });
          },
        }),
        ...(await secretsPlugins(importLib)),
      ],
    }));
  });

  afterAll(() => runtime.cleanup());

  test("the hashed link's own row is the one deleted", async () => {
    const email = "apart@example.test";
    expectOk(
      await runtime.post("/sign-in/magic-link", {
        email,
        callbackURL: CALLBACK,
      }),
    );
    const link = mail.at(-1)?.secret ?? "";
    expectOk(
      await runtime.post("/email-otp/send-verification-otp", {
        email,
        type: "sign-in",
      }),
    );
    const code = mail.at(-1)?.secret ?? "";
    expectOk(await runtime.post("/sign-in/email-otp", { email, otp: code }));
    expect(await spendLink(runtime, link)).toContain("error=INVALID_TOKEN");
  });
});

describe("emailRevokeSibling=code: a link sign-in leaves the code, a code sign-in revokes the link", () => {
  const answers: AuthAnswers = {
    methods: ["emailCode", "emailLink"],
    emailDelivery: "combined",
  };
  let runtime: Runtime;
  let sent: { to: string; text?: string }[] = [];

  beforeAll(async () => {
    runtime = await createRuntime(answers, async (importLib) => {
      const signIn = await importLib("auth-sign-in-email.ts");
      const factory = signIn.signInEmailPlugins;
      if (typeof factory !== "function") throw new Error("no plugins");
      const plugins: unknown = factory((url: string) => url);
      if (!isPluginList(plugins)) throw new Error("plugins is not a list");
      return {
        plugins: [...plugins, ...(await secretsPlugins(importLib))],
        disabledPaths: disabledPaths(enabledMethods(answers), true),
      };
    });
    const mail = await runtime.importLib("auth-email.ts");
    if (!Array.isArray(mail.sent)) throw new Error("no sent list");
    sent = mail.sent;
  });

  afterAll(() => runtime.cleanup());

  test("a scanner-style link sign-in first, then the code still signs in", async () => {
    const email = "scanned@example.test";
    expectOk(
      await runtime.post("/sign-in/magic-link", {
        email,
        callbackURL: CALLBACK,
      }),
    );
    const text = sent.at(-1)?.text ?? "";
    const code = CODE.exec(text)?.[1] ?? "";
    const link = LINK.exec(text)?.[1] ?? "";
    expect(await spendLink(runtime, link)).toBe(`${ORIGIN}${CALLBACK}`);
    expectOk(await runtime.post("/sign-in/email-otp", { email, otp: code }));
  });
});
