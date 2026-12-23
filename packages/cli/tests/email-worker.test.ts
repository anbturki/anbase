import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  type Answers,
  type Ctx,
  createCtx,
  createLogger,
  revert,
  run,
} from "@anbase/scaffold";
import { checkAnswerValues, parseAnswers } from "../src/answers";
import { listBuiltInModules, modulesByIds } from "../src/discovery";
import type { BuiltInModuleId } from "../src/module-ids";
import { EMAIL_EXTENSION_DEFAULTS } from "../src/modules/email/extension-file";
import {
  extendedEmailClient,
  extendedWorkerEmailClient,
} from "../src/modules/email/sources";

const EXTENSION = {
  file: EMAIL_EXTENSION_DEFAULTS.extensionFile,
  exported: EMAIL_EXTENSION_DEFAULTS.extensionExport,
};
const emailClient = (scope: string) => extendedEmailClient(scope, EXTENSION);
const workerEmailClient = (scope: string) =>
  extendedWorkerEmailClient(scope, EXTENSION);

const API: readonly BuiltInModuleId[] = [
  "base",
  "biome",
  "anbase",
  "shared",
  "backend",
];

const WRANGLER = "apps/backend/wrangler.jsonc";
const BINDINGS = "apps/backend/src/lib/bindings.ts";
const EMAIL = "apps/backend/src/lib/email.ts";

const BINDING_ANSWERS = {
  sendEmailBinding: "EMAIL",
  allowedSenderAddresses: "noreply@example.com,prd:auth@example.com",
};

let dir: string;
let ctx: Ctx;
let warnings: string[];

beforeEach(async () => {
  dir = mkdtempSync(join(tmpdir(), "anbase-cli-email-worker-"));
  warnings = [];
  ctx = await createCtx({
    cwd: dir,
    scope: "@demo",
    appName: "demo",
    preset: "api",
    target: "render",
    log: createLogger({ quiet: true }),
  });
  ctx.log.warn = (message: string) => {
    warnings.push(message);
  };
});

afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

function resolveModule(id: string) {
  return listBuiltInModules().find((m) => m.id === id);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

async function wrangler(): Promise<Record<string, unknown>> {
  const parsed: unknown = Bun.JSONC.parse(await ctx.read(WRANGLER));
  if (!isRecord(parsed)) throw new Error("wrangler.jsonc is not an object");
  return parsed;
}

function environment(config: Record<string, unknown>, name: string) {
  const env = config.env;
  if (!isRecord(env) || !isRecord(env[name])) throw new Error(`no env.${name}`);
  return env[name];
}

const WORKER_ANSWERS = { "backend-workers": { environments: "dev,prd" } };

async function applyAll(order: readonly BuiltInModuleId[], answers: Answers) {
  await run(ctx, modulesByIds([...API, ...order]), {
    answers: { ...WORKER_ANSWERS, email: answers },
    resolveModule,
  });
}

describe("email on the backend Worker", () => {
  test("without sendEmailBinding nothing about the Worker changes", async () => {
    await applyAll(["backend-workers", "email"], {});

    const config = await wrangler();
    expect(config.send_email).toBeUndefined();
    expect(environment(config, "dev").send_email).toBeUndefined();
    expect(await ctx.read(BINDINGS)).not.toContain("SendEmailBinding");
    expect(await ctx.read(EMAIL)).toBe(emailClient("@demo"));
  });

  for (const order of [
    ["backend-workers", "email"],
    ["email", "backend-workers"],
  ] as const) {
    test(`binds send_email in every target, applied ${order.join(" then ")}`, async () => {
      await applyAll(order, BINDING_ANSWERS);

      const config = await wrangler();
      expect(config.send_email).toEqual([
        { name: "EMAIL", allowed_sender_addresses: ["noreply@example.com"] },
      ]);
      expect(environment(config, "dev").send_email).toEqual([
        { name: "EMAIL", allowed_sender_addresses: ["noreply@example.com"] },
      ]);
      expect(environment(config, "prd").send_email).toEqual([
        { name: "EMAIL", allowed_sender_addresses: ["auth@example.com"] },
      ]);

      const bindings = await ctx.read(BINDINGS);
      expect(bindings).toContain(
        'import { type SendEmailBinding } from "@anbase/email";',
      );
      expect(bindings).toContain("  EMAIL: SendEmailBinding;");
      expect(bindings).toContain(
        'import { runWithEmailBinding } from "./email";',
      );
      expect(bindings).toContain(
        "(next) => runWithEmailBinding(next, workerEnv<WorkerBindings>().EMAIL)",
      );
      expect(await ctx.read(EMAIL)).toBe(workerEmailClient("@demo"));
    });
  }

  test("destinations and remote are written as wrangler spells them", async () => {
    await applyAll(["backend-workers", "email"], {
      sendEmailBinding: "MAILER",
      allowedDestinationAddresses: "ops@example.com,dev:dev@example.com",
      sendEmailRemote: true,
    });

    const config = await wrangler();
    expect(config.send_email).toEqual([
      {
        name: "MAILER",
        allowed_destination_addresses: ["ops@example.com"],
        remote: true,
      },
    ]);
    expect(environment(config, "dev").send_email).toEqual([
      {
        name: "MAILER",
        allowed_destination_addresses: ["dev@example.com"],
        remote: true,
      },
    ]);
  });

  test("removing backend-workers puts the plain email.ts back", async () => {
    await applyAll(["backend-workers", "email"], BINDING_ANSWERS);
    const workers = resolveModule("backend-workers");
    if (!workers) throw new Error("no backend-workers module");

    await revert(ctx, workers, { resolveModule });

    expect(await ctx.read(EMAIL)).toBe(emailClient("@demo"));
  });

  test("a send_email block the project wrote itself is kept while no answer names one", async () => {
    await applyAll(["backend-workers"], {});
    const own = { ...(await wrangler()), send_email: [{ name: "ALERTS" }] };
    writeFileSync(join(dir, WRANGLER), `${JSON.stringify(own, null, 2)}\n`);

    await run(ctx, modulesByIds([...API, "email", "backend-workers"]), {
      answers: WORKER_ANSWERS,
      resolveModule,
      skipApplied: true,
    });

    expect((await wrangler()).send_email).toEqual([{ name: "ALERTS" }]);
  });
});

describe("send_email entries are owned by name", () => {
  const SUPPORT = {
    name: "SUPPORT_MAIL",
    destination_address: "ops@example.com",
  };

  function listOf(block: Record<string, unknown>): unknown {
    return block.send_email;
  }

  // Written past the ctx, as an editor would.
  async function addProjectEntry(): Promise<void> {
    const config = await wrangler();
    const own = [
      ...(Array.isArray(config.send_email) ? config.send_email : []),
      SUPPORT,
    ];
    const dev = environment(config, "dev");
    const devOwn = [
      ...(Array.isArray(dev.send_email) ? dev.send_email : []),
      SUPPORT,
    ];
    const edited = {
      ...config,
      send_email: own,
      env: { ...Object(config.env), dev: { ...dev, send_email: devOwn } },
    };
    writeFileSync(join(dir, WRANGLER), `${JSON.stringify(edited, null, 2)}\n`);
  }

  async function reapplyEmail(answers: Answers): Promise<void> {
    await run(ctx, modulesByIds([...API, "backend-workers", "email"]), {
      answers: { email: answers },
      resolveModule,
      skipApplied: true,
      forceIds: new Set(["email"]),
    });
  }

  const EMAIL_ENTRY = {
    name: "EMAIL",
    allowed_sender_addresses: ["noreply@example.com"],
  };

  test("a project entry under another name stays when the answer adds anbase's", async () => {
    await applyAll(["backend-workers"], {});
    await addProjectEntry();

    await run(ctx, modulesByIds([...API, "backend-workers", "email"]), {
      answers: { ...WORKER_ANSWERS, email: BINDING_ANSWERS },
      resolveModule,
      skipApplied: true,
    });

    const config = await wrangler();
    expect(listOf(config)).toEqual([SUPPORT, EMAIL_ENTRY]);
    expect(listOf(environment(config, "dev"))).toEqual([SUPPORT, EMAIL_ENTRY]);
  });

  test("clearing the answer removes anbase's entry and keeps the project's", async () => {
    await applyAll(["backend-workers", "email"], BINDING_ANSWERS);
    await addProjectEntry();

    await reapplyEmail({ sendEmailBinding: "" });

    const config = await wrangler();
    expect(listOf(config)).toEqual([SUPPORT]);
    expect(listOf(environment(config, "dev"))).toEqual([SUPPORT]);
    expect(listOf(environment(config, "prd"))).toBeUndefined();
    expect(await ctx.read(BINDINGS)).not.toContain("SendEmailBinding");
  });

  test("a change to anbase's entry keeps the comments and layout around the project's", async () => {
    await applyAll(["backend-workers", "email"], BINDING_ANSWERS);
    await addProjectEntry();
    const text = await Bun.file(join(dir, WRANGLER)).text();
    const project = `    {
      "name": "SUPPORT_MAIL",
      "destination_address": "ops@example.com"
    }`;
    const commented = `    // support desk, written by hand
    { "name": "SUPPORT_MAIL", "destination_address": "ops@example.com" } // ops inbox`;
    writeFileSync(join(dir, WRANGLER), text.replace(project, commented));

    await reapplyEmail({
      ...BINDING_ANSWERS,
      allowedSenderAddresses: "hello@example.com,prd:auth@example.com",
    });

    const out = await ctx.read(WRANGLER);
    expect(out).toContain(commented);
    expect(listOf(await wrangler())).toEqual([
      { name: "EMAIL", allowed_sender_addresses: ["hello@example.com"] },
      SUPPORT,
    ]);
    expect(warnings.join("\n")).not.toContain("comments are dropped");
  });

  test("renaming the binding replaces anbase's entry, not the project's", async () => {
    await applyAll(["backend-workers", "email"], BINDING_ANSWERS);
    await addProjectEntry();

    await reapplyEmail({ sendEmailBinding: "MAILER" });

    expect(listOf(await wrangler())).toEqual([SUPPORT, { name: "MAILER" }]);
  });

  test("removing email removes anbase's entry and keeps the project's", async () => {
    await applyAll(["backend-workers", "email"], BINDING_ANSWERS);
    await addProjectEntry();
    const email = resolveModule("email");
    if (!email) throw new Error("no email module");

    await revert(ctx, email, { resolveModule });

    const config = await wrangler();
    expect(listOf(config)).toEqual([SUPPORT]);
    expect(listOf(environment(config, "dev"))).toEqual([SUPPORT]);
    expect(listOf(environment(config, "prd"))).toBeUndefined();
  });

  test("an env block backend-workers does not list keeps an entry under anbase's name", async () => {
    await applyAll(["backend-workers", "email"], BINDING_ANSWERS);
    const staging = { send_email: [{ name: "EMAIL" }] };
    const config = await wrangler();
    const edited = { ...config, env: { ...Object(config.env), staging } };
    writeFileSync(join(dir, WRANGLER), `${JSON.stringify(edited, null, 2)}\n`);
    const email = resolveModule("email");
    if (!email) throw new Error("no email module");

    await revert(ctx, email, { resolveModule });

    const reverted = await wrangler();
    expect(listOf(environment(reverted, "staging"))).toEqual([
      { name: "EMAIL" },
    ]);
    expect(listOf(environment(reverted, "dev"))).toBeUndefined();
  });

  test("an edited email.ts is left alone, with a warning", async () => {
    await applyAll(["email"], {});
    await ctx.write(EMAIL, "export const email = null;\n", { overwrite: true });

    await applyAll(["backend-workers"], BINDING_ANSWERS);

    expect(await ctx.read(EMAIL)).toBe("export const email = null;\n");
    expect(warnings.join("\n")).toContain(`${EMAIL} has local changes`);
  });
});

describe("send_email answers", () => {
  test("restrictions without a binding name are refused", async () => {
    await expect(
      applyAll(["backend-workers", "email"], {
        allowedSenderAddresses: "noreply@example.com",
      }),
    ).rejects.toThrow(
      "name it with --answer email.sendEmailBinding=<name> first",
    );
  });

  test("an environment backend-workers does not generate is refused", async () => {
    await expect(
      applyAll(["backend-workers", "email"], {
        sendEmailBinding: "EMAIL",
        allowedSenderAddresses: "stg:noreply@example.com",
      }),
    ).rejects.toThrow(
      "names stg, which is not one of backend-workers.environments",
    );
  });

  test("sendEmailRemote takes a bare value environments inherit, and per-environment overrides", async () => {
    await applyAll(["backend-workers", "email"], {
      sendEmailBinding: "EMAIL",
      sendEmailRemote: "true,prd:false",
    });

    const config = await wrangler();
    expect(config.send_email).toEqual([{ name: "EMAIL", remote: true }]);
    expect(environment(config, "dev").send_email).toEqual([
      { name: "EMAIL", remote: true },
    ]);
    expect(environment(config, "prd").send_email).toEqual([{ name: "EMAIL" }]);
  });

  test("one environment can send remotely while the rest use the simulator", async () => {
    await applyAll(["backend-workers", "email"], {
      sendEmailBinding: "EMAIL",
      sendEmailRemote: "dev:true",
    });

    const config = await wrangler();
    expect(config.send_email).toEqual([{ name: "EMAIL" }]);
    expect(environment(config, "dev").send_email).toEqual([
      { name: "EMAIL", remote: true },
    ]);
    expect(environment(config, "prd").send_email).toEqual([{ name: "EMAIL" }]);
  });

  test("--answer email.sendEmailRemote takes true or false per target", () => {
    const email = resolveModule("email");
    if (!email) throw new Error("no email module");
    expect(
      parseAnswers(["email.sendEmailRemote=false,stg:true"], [email]),
    ).toEqual({ email: { sendEmailRemote: "false,stg:true" } });
    expect(() => parseAnswers(["email.sendEmailRemote=yes"], [email])).toThrow(
      "--answer email.sendEmailRemote takes a comma-separated list",
    );
  });

  test("a recorded boolean sendEmailRemote passes the answer checks and still writes remote: true", async () => {
    const email = resolveModule("email");
    if (!email) throw new Error("no email module");
    checkAnswerValues(email, { sendEmailRemote: true });
    await applyAll(["backend-workers", "email"], {
      sendEmailBinding: "EMAIL",
      sendEmailRemote: true,
    });

    expect((await wrangler()).send_email).toEqual([
      { name: "EMAIL", remote: true },
    ]);
  });

  test("a per-environment remote needs a binding name and a known environment", async () => {
    await expect(
      applyAll(["backend-workers", "email"], { sendEmailRemote: "dev:true" }),
    ).rejects.toThrow(
      "name it with --answer email.sendEmailBinding=<name> first",
    );
    await expect(
      applyAll(["backend-workers", "email"], {
        sendEmailBinding: "EMAIL",
        sendEmailRemote: "stg:true",
      }),
    ).rejects.toThrow(
      "email: sendEmailRemote names stg, which is not one of backend-workers.environments",
    );
  });

  test("a binding name another binding uses is refused", async () => {
    await expect(
      run(ctx, modulesByIds([...API, "storage", "backend-workers", "email"]), {
        answers: {
          "backend-workers": {},
          storage: { r2Buckets: "files" },
          email: { sendEmailBinding: "BUCKET" },
        },
        resolveModule,
      }),
    ).rejects.toThrow("Worker binding BUCKET is declared twice.");
  });

  test("a binding named without backend-workers warns and writes the plain client", async () => {
    await applyAll(["email"], { sendEmailBinding: "EMAIL" });

    expect(await ctx.read(EMAIL)).toBe(emailClient("@demo"));
    expect(warnings.join("\n")).toContain(
      "sendEmailBinding takes effect once backend-workers is applied",
    );
  });
});
