// Shared by the passkey runtime tests: a browser's cookie jar, ceremonies
// through a software authenticator, and a better-auth runtime per test.
import { expect } from "bun:test";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import type { BetterAuthPlugin } from "better-auth";
import { emailOTP } from "better-auth/plugins";
import type { AuthAnswers } from "../../src/modules/auth";
import {
  createRuntime,
  type ExtraOptions,
  ORIGIN,
  type Runtime,
} from "../auth-runtime-harness";
import type { SoftAuthenticator } from "../webauthn-soft-authenticator";

// The web app's origin differs from the api's (ORIGIN, better-auth's baseURL),
// so an RP ID or origin taken from the api or the request would show.
export const APP_ORIGIN = "http://app.localhost:3001";
// Trusted by better-auth for CSRF, but not a TRUSTED_ORIGINS entry.
export const OTHER_ORIGIN = "http://other.localhost:3001";
export const APP_RP_ID = "app.localhost";
export const CLOSED = "Sign-up is closed.";
export const RP_ID_ENV = "AUTH_PASSKEY_RP_ID";

export interface Answer {
  readonly status: number;
  readonly body: Record<string, unknown>;
}

/** Cookies a browser keeps between calls to the api. */
export class Jar {
  private readonly cookies = new Map<string, string>();

  keep(response: Response): void {
    for (const line of response.headers.getSetCookie()) {
      const [pair = ""] = line.split(";");
      const at = pair.indexOf("=");
      this.cookies.set(pair.slice(0, at), pair.slice(at + 1));
    }
  }

  header(): string {
    return [...this.cookies]
      .map(([name, value]) => `${name}=${value}`)
      .join("; ");
  }
}

interface Call {
  readonly jar: Jar;
  readonly body?: object;
  readonly origin?: string;
}

export async function call(
  runtime: Runtime,
  path: string,
  input: Call,
): Promise<Answer> {
  const headers = new Headers({
    origin: input.origin ?? APP_ORIGIN,
    cookie: input.jar.header(),
  });
  if (input.body) headers.set("content-type", "application/json");
  const response = await runtime.handle(
    new Request(`${ORIGIN}/api/auth${path}`, {
      method: input.body ? "POST" : "GET",
      headers,
      body: input.body ? JSON.stringify(input.body) : undefined,
    }),
  );
  input.jar.keep(response);
  const text = await response.text();
  const parsed: unknown = text === "" ? {} : JSON.parse(text);
  const body =
    typeof parsed === "object" && parsed !== null ? { ...parsed } : {};
  return { status: response.status, body };
}

export function text(value: unknown, ...path: string[]): string {
  let current = value;
  for (const key of path) {
    current =
      typeof current === "object" && current !== null
        ? Reflect.get(current, key)
        : undefined;
  }
  if (typeof current !== "string")
    throw new Error(`no ${path.join(".")} in ${JSON.stringify(value)}`);
  return current;
}

export interface Ceremony {
  readonly origin?: string;
  readonly userVerified?: boolean;
}

export async function register(
  runtime: Runtime,
  jar: Jar,
  device: SoftAuthenticator,
  ceremony: Ceremony = {},
): Promise<Answer> {
  const options = await call(runtime, "/passkey/generate-register-options", {
    jar,
  });
  if (options.status !== 200) return options;
  const response = device.register({
    challenge: text(options.body, "challenge"),
    rpId: text(options.body, "rp", "id"),
    origin: ceremony.origin ?? APP_ORIGIN,
    userVerified: ceremony.userVerified ?? true,
  });
  return call(runtime, "/passkey/verify-registration", {
    jar,
    origin: ceremony.origin,
    body: { response, name: "Laptop" },
  });
}

export async function signInWithPasskey(
  runtime: Runtime,
  device: SoftAuthenticator,
  ceremony: Ceremony = {},
): Promise<Answer> {
  const jar = new Jar();
  const options = await call(
    runtime,
    "/passkey/generate-authenticate-options",
    { jar },
  );
  const response = device.authenticate({
    challenge: text(options.body, "challenge"),
    rpId: text(options.body, "rpId"),
    origin: ceremony.origin ?? APP_ORIGIN,
    userVerified: ceremony.userVerified ?? true,
  });
  return call(runtime, "/passkey/verify-authentication", {
    jar,
    origin: ceremony.origin,
    body: { response },
  });
}

const sentCodes: { email: string; otp: string }[] = [];

function pluginsOf(value: unknown): BetterAuthPlugin[] {
  return Array.isArray(value) ? value : [];
}

// TRUSTED_ORIGINS holds the web app only; better-auth's CSRF check also
// trusts OTHER_ORIGIN, so a test can reach the passkey checks from it.
function webApp(origins: readonly string[]): ExtraOptions {
  return async (importLib, root) => {
    writeFileSync(
      join(root, "node_modules/@demo/shared/config.ts"),
      `export const config = { cors: { origins: ${JSON.stringify(origins)} }, env: { isProduction: false }, log: { level: "info" } };\n`,
    );
    const signUp = await importLib("auth-sign-up.ts").catch(() => ({}));
    const otp = emailOTP({
      sendVerificationOTP: async ({ email, otp: code }) => {
        sentCodes.push({ email, otp: code });
      },
    });
    return {
      trustedOrigins: [APP_ORIGIN, OTHER_ORIGIN],
      plugins: [...pluginsOf(Reflect.get(signUp, "signUpPlugins")), otp],
    };
  };
}

let runtime: Runtime | undefined;

/** For afterEach: drops the runtime a test started and the RP ID it set. */
export function stopPasskeyRuntime(): void {
  runtime?.cleanup();
  runtime = undefined;
  Reflect.deleteProperty(process.env, RP_ID_ENV);
}

export async function start(
  answers: AuthAnswers,
  origins: readonly string[] = [APP_ORIGIN],
): Promise<Runtime> {
  runtime = await createRuntime({ passkey: true, ...answers }, webApp(origins));
  return runtime;
}

export async function passwordUser(rt: Runtime, email: string): Promise<Jar> {
  const jar = new Jar();
  const answer = await call(rt, "/sign-up/email", {
    jar,
    body: { email, password: "password1234", name: "P" },
  });
  expect(answer.status).toBe(200);
  return jar;
}

export function verifyEmail(rt: Runtime, email: string): void {
  const user = rt.rows("user").find((row) => row.email === email);
  if (!user) throw new Error(`no user ${email}`);
  user.emailVerified = true;
}

export async function codeSignIn(
  rt: Runtime,
  email: string,
): Promise<Answer & { jar: Jar }> {
  const jar = new Jar();
  await call(rt, "/email-otp/send-verification-otp", {
    jar,
    body: { email, type: "sign-in" },
  });
  const otp =
    [...sentCodes].reverse().find((sent) => sent.email === email)?.otp ?? "";
  const answer = await call(rt, "/sign-in/email-otp", {
    jar,
    body: { email, otp },
  });
  return { ...answer, jar };
}

export async function seedVerifiedUser(
  rt: Runtime,
  email: string,
): Promise<void> {
  const trust = await rt.importLib("auth-server-trust.ts");
  const run = trust.asTrustedServer;
  if (typeof run !== "function") throw new Error("no asTrustedServer");
  const context = await rt.context();
  await run(() =>
    context.internalAdapter.createUser(
      { email, name: "S", emailVerified: true },
      { method: "seed" },
    ),
  );
}
