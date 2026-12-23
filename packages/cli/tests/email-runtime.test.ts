import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import {
  mkdirSync,
  mkdtempSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { createCtx, createLogger } from "@anbase/scaffold";
import baseModule from "../src/modules/base";
import emailModule from "../src/modules/email";
import { EMAIL_EXTENSION_DEFAULTS } from "../src/modules/email/extension-file";
import {
  extendedWorkerEmailClient,
  workerEmailClient,
} from "../src/modules/email/sources";

// Loads the email.ts the module renders against the real @anbase/email, in a
// child process per environment, since it reads process.env when imported.
const REPO = join(import.meta.dir, "../../..");
const LIB = "apps/backend/src/lib";
const PLAIN_FILE = `${LIB}/email.ts`;
const WORKER_FILE = `${LIB}/email-worker.ts`;
const EXTENDED_WORKER_FILE = `${LIB}/email-worker-extended.ts`;
const APP_FILE = `${LIB}/${EMAIL_EXTENSION_DEFAULTS.extensionFile}.ts`;
const EXTENSION = {
  file: EMAIL_EXTENSION_DEFAULTS.extensionFile,
  exported: EMAIL_EXTENSION_DEFAULTS.extensionExport,
};

// The seeded extension file as a project fills it: a development-only adapter
// EMAIL_PROVIDER can name (the shape of a real project's log-only adapter,
// which before had to be added to email.ts by hand) and an afterSend hook.
const PROJECT_EXTENSION = `import type { EmailPort, EmailProjectExtension } from "@anbase/email";
import type { Logger } from "@anbase/logger";

export const delivered: string[] = [];
export const seen: string[] = [];

function devLogEmailAdapter(logger: Logger): EmailPort {
  return {
    async send({ to, subject }) {
      logger.info({ subject }, "email not sent (development)");
      delivered.push(to);
      return { messageId: null };
    },
  };
}

export const appEmail: EmailProjectExtension = {
  hooks: { afterSend: (_result, event) => void seen.push(event.provider ?? "project") },
  adapters: { "development-log": devLogEmailAdapter },
};
`;

const EXTENSION_PROBE = `const app = await import(process.env.APP_FILE);
const mod = await import(process.env.EMAIL_FILE);
await mod.email.send({ to: "u@example.com", subject: "s", html: "h" });
console.log(JSON.stringify({ delivered: app.delivered, seen: app.seen }));`;

let dir: string;

function link(name: string, target: string): void {
  const path = join(dir, "node_modules", name);
  mkdirSync(dirname(path), { recursive: true });
  symlinkSync(target, path);
}

function stubProject(): void {
  const shared = join(dir, "node_modules/@demo/shared");
  mkdirSync(shared, { recursive: true });
  writeFileSync(
    join(shared, "package.json"),
    JSON.stringify({
      name: "@demo/shared",
      type: "module",
      exports: { "./config": "./config.ts" },
    }),
  );
  writeFileSync(
    join(shared, "config.ts"),
    'export const config = { log: { level: "silent" as const } };\n',
  );
  for (const pkg of ["email", "env", "logger"]) {
    link(`@anbase/${pkg}`, join(REPO, "packages", pkg));
  }
  const envDir = join(REPO, "packages/env");
  link("zod", dirname(Bun.resolveSync("zod/package.json", envDir)));
  link("@types/bun", dirname(Bun.resolveSync("@types/bun/package.json", REPO)));
}

// Prints what the loaded module exports, and with a binding which port sent.
const PROBE = `const mod = await import(process.env.EMAIL_FILE);
const sent = [];
const binding = { send: async (message) => { sent.push(message.to); return { messageId: "id" }; } };
const send = () => mod.email.send({ to: "u@example.com", subject: "s", html: "h" });
if (mod.runWithEmailBinding) await mod.runWithEmailBinding(send, binding);
console.log(typeof mod.email.send, sent.length);`;

// Sends once through the REST adapter against a stubbed fetch and prints the
// posted `from`.
const FROM_PROBE = `let body;
globalThis.fetch = async (_url, init) => { body = JSON.parse(init.body); return new Response(null, { status: 200 }); };
const mod = await import(process.env.EMAIL_FILE);
await mod.email.send({ to: "u@example.com", subject: "s", html: "h" });
console.log(JSON.stringify(body.from));`;

function load(file: string, env: Record<string, string>, probe = PROBE) {
  const result = Bun.spawnSync([process.execPath, "-e", probe], {
    cwd: dir,
    env: {
      PATH: process.env.PATH ?? "",
      EMAIL_FILE: join(dir, file),
      APP_FILE: join(dir, APP_FILE),
      ...env,
    },
  });
  return {
    exitCode: result.exitCode,
    stdout: result.stdout.toString().trim(),
    stderr: result.stderr.toString(),
  };
}

const SENDER = { EMAIL_FROM_ADDRESS: "noreply@example.com" };
const CLOUDFLARE = {
  ...SENDER,
  EMAIL_PROVIDER: "cloudflare",
  CLOUDFLARE_ACCOUNT_ID: "acct",
  CLOUDFLARE_EMAIL_API_TOKEN: "token",
};

beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), "anbase-email-runtime-"));
  const ctx = await createCtx({
    cwd: dir,
    scope: "@demo",
    appName: "demo",
    preset: "api",
    target: "render",
    log: createLogger({ quiet: true }),
  });
  await baseModule.apply(ctx, {});
  await emailModule.apply(ctx, {});
  await ctx.write(WORKER_FILE, workerEmailClient("@demo"));
  await ctx.write(
    EXTENDED_WORKER_FILE,
    extendedWorkerEmailClient("@demo", EXTENSION),
  );
  await ctx.write(APP_FILE, PROJECT_EXTENSION, { overwrite: true });
  stubProject();
});

afterAll(() => {
  rmSync(dir, { recursive: true, force: true });
});

describe("generated email.ts", () => {
  test("defaults to the logging provider with nothing set", () => {
    expect(load(PLAIN_FILE, {})).toMatchObject({
      exitCode: 0,
      stdout: "function 0",
    });
  });

  test("cloudflare with every setting starts", () => {
    expect(load(PLAIN_FILE, CLOUDFLARE)).toMatchObject({ exitCode: 0 });
    expect(
      load(PLAIN_FILE, {
        ...CLOUDFLARE,
        EMAIL_FROM_NAME: "",
        EMAIL_TIMEOUT_MS: "",
      }),
    ).toMatchObject({ exitCode: 0 });
  });

  test("cloudflare with an empty credential fails at startup, naming it", () => {
    for (const key of [
      "EMAIL_FROM_ADDRESS",
      "CLOUDFLARE_ACCOUNT_ID",
      "CLOUDFLARE_EMAIL_API_TOKEN",
    ]) {
      const result = load(PLAIN_FILE, { ...CLOUDFLARE, [key]: "" });
      expect(result.exitCode).not.toBe(0);
      expect(result.stderr).toContain(key);
    }
  });

  test("an unknown provider or a bad timeout fails at startup", () => {
    expect(load(PLAIN_FILE, { EMAIL_PROVIDER: "smtp" }).stderr).toContain(
      "EMAIL_PROVIDER",
    );
    expect(
      load(PLAIN_FILE, { ...CLOUDFLARE, EMAIL_TIMEOUT_MS: "soon" }).stderr,
    ).toContain("EMAIL_TIMEOUT_MS");
  });

  test("the Bun-only file refuses cloudflare-binding", () => {
    const result = load(PLAIN_FILE, {
      ...SENDER,
      EMAIL_PROVIDER: "cloudflare-binding",
    });
    expect(result.exitCode).not.toBe(0);
    expect(result.stderr).toContain("EMAIL_PROVIDER");
  });
});

describe("generated email.ts sender name", () => {
  test("a blank EMAIL_FROM_NAME sends no display name", () => {
    const result = load(
      PLAIN_FILE,
      { ...CLOUDFLARE, EMAIL_FROM_NAME: "" },
      FROM_PROBE,
    );
    expect(result.stdout).toBe('{"address":"noreply@example.com"}');
  });

  test("a set EMAIL_FROM_NAME is sent beside the address", () => {
    const result = load(
      PLAIN_FILE,
      { ...CLOUDFLARE, EMAIL_FROM_NAME: "Example" },
      FROM_PROBE,
    );
    expect(result.stdout).toBe(
      '{"address":"noreply@example.com","name":"Example"}',
    );
  });
});

describe("generated email.ts with a send_email binding", () => {
  const BINDING = { ...SENDER, EMAIL_PROVIDER: "cloudflare-binding" };

  test("cloudflare-binding refuses to start outside a Worker (on Bun)", () => {
    const result = load(WORKER_FILE, BINDING);
    expect(result.exitCode).not.toBe(0);
    expect(result.stderr).toContain(
      "sends only inside a backend Worker request",
    );
  });

  test("another provider ignores the binding and sends through its own port", () => {
    expect(load(WORKER_FILE, {})).toMatchObject({
      exitCode: 0,
      stdout: "function 0",
    });
  });

  test("cloudflare-binding without a from address fails at startup", () => {
    const result = load(WORKER_FILE, { EMAIL_PROVIDER: "cloudflare-binding" });
    expect(result.stderr).toContain("EMAIL_FROM_ADDRESS");
  });
});

describe("generated email.ts with the project's extension file", () => {
  const DEV = { EMAIL_PROVIDER: "development-log" };

  for (const file of [PLAIN_FILE, EXTENDED_WORKER_FILE]) {
    test(`${file}: EMAIL_PROVIDER names a project adapter, and hooks see its name`, () => {
      const result = load(file, DEV, EXTENSION_PROBE);
      expect(result.stdout).toBe(
        '{"delivered":["u@example.com"],"seen":["development-log"]}',
      );
    });

    test(`${file}: a built-in provider still applies, with the same hooks`, () => {
      const result = load(file, {}, EXTENSION_PROBE);
      expect(result.stdout).toBe('{"delivered":[],"seen":["logging"]}');
    });

    test(`${file}: a provider nothing names still fails at startup`, () => {
      const result = load(file, { EMAIL_PROVIDER: "smtp" }, EXTENSION_PROBE);
      expect(result.exitCode).not.toBe(0);
      expect(result.stderr).toContain("EMAIL_PROVIDER");
    });
  }

  test("the extended Worker file still refuses cloudflare-binding on Bun", () => {
    const result = load(EXTENDED_WORKER_FILE, {
      ...SENDER,
      EMAIL_PROVIDER: "cloudflare-binding",
    });
    expect(result.stderr).toContain(
      "sends only inside a backend Worker request",
    );
  });

  test("the extended Worker file leaves the binding unused for another provider", () => {
    expect(load(EXTENDED_WORKER_FILE, {})).toMatchObject({
      exitCode: 0,
      stdout: "function 0",
    });
  });
});

describe("generated email.ts types", () => {
  test("both files typecheck against the real @anbase/email", () => {
    writeFileSync(
      join(dir, "tsconfig.json"),
      JSON.stringify({
        extends: join(REPO, "packages/config/tsconfig/base.json"),
        compilerOptions: { types: ["bun"], noEmit: true },
        files: [PLAIN_FILE, WORKER_FILE, EXTENDED_WORKER_FILE, APP_FILE],
      }),
    );
    const tsc = join(REPO, "node_modules/.bin/tsc");
    const result = Bun.spawnSync([tsc, "-p", join(dir, "tsconfig.json")], {
      cwd: dir,
    });
    expect(result.stdout.toString()).toBe("");
    expect(result.exitCode).toBe(0);
  });
});
