import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { mkdirSync, symlinkSync } from "node:fs";
import { dirname, join } from "node:path";
import type { BetterAuthPlugin } from "better-auth";
import { emailOTP, magicLink } from "better-auth/plugins";
import type { AuthAnswers } from "../src/modules/auth";
import {
  AUTH_EMAIL_LIMIT_FILE,
  EMAIL_SEND_LIMIT_CODE,
} from "../src/modules/auth/email-limit";
import {
  createRuntime,
  expectOk,
  ORIGIN,
  type Runtime,
} from "./auth-runtime-harness";

const REPO = join(import.meta.dir, "../../..");
const LIMIT = 2;
const SPAM = 5;
const WINDOW_SECONDS = 3600;
const OTP_PATH = "/email-otp/send-verification-otp";
const LINK_PATH = "/sign-in/magic-link";
const CALLBACK = "/dashboard";
const TIE_BREAK_MS = 5;

function isPluginList(value: unknown): value is BetterAuthPlugin[] {
  return Array.isArray(value);
}

describe("signInEmailLimit through better-auth's own HTTP handler", () => {
  const answers: AuthAnswers = {
    methods: ["emailCode", "emailLink"],
    signInEmailLimit: LIMIT,
  };
  const mail: { email: string; secret: string }[] = [];
  let runtime: Runtime;

  beforeAll(async () => {
    runtime = await createRuntime(answers, async (importLib, dir) => {
      const link = join(dir, "node_modules/@anbase/rate-limit");
      mkdirSync(dirname(link), { recursive: true });
      symlinkSync(join(REPO, "packages/rate-limit"), link);
      const loaded = await importLib(`${AUTH_EMAIL_LIMIT_FILE.file}.ts`);
      const limit: unknown = loaded[AUTH_EMAIL_LIMIT_FILE.exported];
      if (!isPluginList(limit)) throw new Error("no email limit plugins");
      return {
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
          ...limit,
        ],
      };
    });
  });

  afterAll(() => runtime.cleanup());

  function sentTo(email: string): number {
    return mail.filter((sent) => sent.email === email).length;
  }

  async function postRaw(path: string, body: object): Promise<Response> {
    return runtime.handle(
      new Request(`${ORIGIN}/api/auth${path}`, {
        method: "POST",
        headers: { "content-type": "application/json", origin: ORIGIN },
        body: JSON.stringify(body),
      }),
    );
  }

  async function expectRefused(response: Response): Promise<void> {
    expect(response.status).toBe(429);
    expect(await response.json()).toMatchObject({
      code: EMAIL_SEND_LIMIT_CODE,
    });
    const retryAfter = Number(response.headers.get("retry-after"));
    expect(retryAfter).toBeGreaterThan(WINDOW_SECONDS - 100);
    expect(retryAfter).toBeLessThanOrEqual(WINDOW_SECONDS);
  }

  test("an email-otp request past the limit answers 429 EMAIL_SEND_LIMIT and sends nothing", async () => {
    const email = "otp@example.test";
    for (let sent = 0; sent < LIMIT; sent++) {
      expectOk(await runtime.post(OTP_PATH, { email, type: "sign-in" }));
    }
    await expectRefused(await postRaw(OTP_PATH, { email, type: "sign-in" }));
    expect(sentTo(email)).toBe(LIMIT);
  });

  test("a magic-link request past the limit answers 429 EMAIL_SEND_LIMIT and sends nothing", async () => {
    const email = "link@example.test";
    for (let sent = 0; sent < LIMIT; sent++) {
      expectOk(await runtime.post(LINK_PATH, { email, callbackURL: CALLBACK }));
    }
    await expectRefused(
      await postRaw(LINK_PATH, { email, callbackURL: CALLBACK }),
    );
    expect(sentTo(email)).toBe(LIMIT);
  });

  test("one address shares one count across routes and letter case; another address is not counted", async () => {
    const email = "shared@example.test";
    expectOk(await runtime.post(OTP_PATH, { email, type: "sign-in" }));
    expectOk(
      await runtime.post(LINK_PATH, {
        email: "Shared@Example.test",
        callbackURL: CALLBACK,
      }),
    );
    await expectRefused(
      await postRaw("/email-otp/request-password-reset", {
        email: " SHARED@example.test",
      }),
    );
    expectOk(
      await runtime.post(OTP_PATH, {
        email: "someone-else@example.test",
        type: "sign-in",
      }),
    );
  });

  test("refused requests never replace the code the address was already sent", async () => {
    const email = "victim@example.test";
    for (let sent = 0; sent < LIMIT; sent++) {
      expectOk(await runtime.post(OTP_PATH, { email, type: "sign-in" }));
      // better-auth reads an address's newest code by createdAt; two
      // requests in one millisecond tie.
      await Bun.sleep(TIE_BREAK_MS);
    }
    const code = mail.filter((sent) => sent.email === email).at(-1)?.secret;
    for (let attempt = 0; attempt < SPAM; attempt++) {
      await expectRefused(await postRaw(OTP_PATH, { email, type: "sign-in" }));
      await expectRefused(
        await postRaw(LINK_PATH, { email, callbackURL: CALLBACK }),
      );
    }
    expect(sentTo(email)).toBe(LIMIT);
    expectOk(await runtime.post("/sign-in/email-otp", { email, otp: code }));
  });

  test("a body without an address is left to the route's own validation", async () => {
    const reply = await runtime.post(OTP_PATH, { type: "sign-in" });
    expect(reply.status).toBe(400);
  });
});
