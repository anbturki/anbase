import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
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
import { listBuiltInModules, modulesByIds } from "../src/discovery";
import type { BuiltInModuleId } from "../src/module-ids";
import emailModule from "../src/modules/email";
import {
  EMAIL_EXTENSION_DEFAULTS,
  emailExtensionSeed,
} from "../src/modules/email/extension-file";
import {
  emailClient,
  extendedEmailClient,
  extendedWorkerEmailClient,
  workerEmailClient,
} from "../src/modules/email/sources";

const API: readonly BuiltInModuleId[] = [
  "base",
  "biome",
  "anbase",
  "shared",
  "backend",
];
const LIB = "apps/backend/src/lib";
const EMAIL = `${LIB}/email.ts`;
const APP = `${LIB}/${EMAIL_EXTENSION_DEFAULTS.extensionFile}.ts`;
const DEFAULT_EXTENSION = {
  file: EMAIL_EXTENSION_DEFAULTS.extensionFile,
  exported: EMAIL_EXTENSION_DEFAULTS.extensionExport,
};

let dir: string;
let ctx: Ctx;

beforeEach(async () => {
  dir = mkdtempSync(join(tmpdir(), "anbase-cli-email-extension-"));
  ctx = await createCtx({
    cwd: dir,
    scope: "@demo",
    appName: "demo",
    preset: "api",
    target: "render",
    log: createLogger({ quiet: true }),
  });
});

afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

function resolveModule(id: string) {
  return listBuiltInModules().find((m) => m.id === id);
}

async function apply(
  modules: readonly BuiltInModuleId[],
  email: Answers,
  extra: Record<string, Answers> = {},
) {
  await run(ctx, modulesByIds([...API, ...modules]), {
    answers: { ...extra, email },
    resolveModule,
  });
}

describe("email extension file", () => {
  test("by default email.ts reads a seeded email-app.ts", async () => {
    await apply(["email"], {});

    expect(await ctx.read(EMAIL)).toBe(
      extendedEmailClient("@demo", DEFAULT_EXTENSION),
    );
    expect(await ctx.read(APP)).toBe(emailExtensionSeed(DEFAULT_EXTENSION));
    expect(ctx.manifest.files[APP]?.kind).toBe("seeded");
  });

  test("an empty extensionFile writes email.ts exactly as before and seeds nothing", async () => {
    await apply(["email"], { extensionFile: "" });

    expect(await ctx.read(EMAIL)).toBe(emailClient("@demo"));
    expect(await ctx.exists(APP)).toBe(false);
  });

  test("an empty extensionFile on the Worker writes the per-request file as before", async () => {
    await apply(
      ["backend-workers", "email"],
      { extensionFile: "", sendEmailBinding: "EMAIL" },
      { "backend-workers": {} },
    );

    expect(await ctx.read(EMAIL)).toBe(workerEmailClient("@demo"));
  });

  test("a renamed file and export reach both files", async () => {
    const extension = { file: "mail-hooks", exported: "mailHooks" };
    await apply(["email"], {
      extensionFile: extension.file,
      extensionExport: extension.exported,
    });

    expect(await ctx.read(EMAIL)).toBe(extendedEmailClient("@demo", extension));
    expect(await ctx.read(`${LIB}/mail-hooks.ts`)).toContain(
      "export const mailHooks: EmailProjectExtension",
    );
  });

  test("the Worker variant reads the extension file too", async () => {
    await apply(
      ["backend-workers", "email"],
      { sendEmailBinding: "EMAIL" },
      {
        "backend-workers": {},
      },
    );

    expect(await ctx.read(EMAIL)).toBe(
      extendedWorkerEmailClient("@demo", DEFAULT_EXTENSION),
    );
  });

  test("a project's edits to the seeded file survive a re-apply", async () => {
    await apply(["email"], {});
    const edited = `${await ctx.read(APP)}// the project's own line\n`;
    await ctx.write(APP, edited, { overwrite: true });
    await apply(["email"], {});

    expect(await ctx.read(APP)).toBe(edited);
  });

  test.each([
    ["extensionFile", "email", "is already used by generated code"],
    ["extensionFile", "Mail", "must be a lowercase file name"],
    ["extensionExport", "email", "is already used by generated code"],
    ["extensionExport", "adapter", "is already used by generated code"],
    ["extensionExport", "providerSchema", "is already used by generated code"],
    ["extensionExport", "default", "is a JavaScript reserved word"],
    ["extensionExport", "class", "is a JavaScript reserved word"],
    ["extensionExport", "let", "is a JavaScript reserved word"],
    ["extensionExport", "this", "is a JavaScript reserved word"],
    ["extensionExport", "import", "is a JavaScript reserved word"],
  ])("refuses %s=%s", async (key, value, message) => {
    await expect(apply(["email"], { [key]: value })).rejects.toThrow(message);
  });

  test("refuses a file name another file already holds", async () => {
    await ctx.write(`${LIB}/mail.ts`, "export const mail = 1;\n");
    await expect(apply(["email"], { extensionFile: "mail" })).rejects.toThrow(
      'extensionFile "mail" names apps/backend/src/lib/mail.ts, a file already in the project',
    );
  });

  test("refuses a new export the edited seed does not have, before writing", async () => {
    await apply(["email"], {});
    await ctx.write(APP, `${await ctx.read(APP)}// edited\n`, {
      overwrite: true,
    });
    const email = await ctx.read(EMAIL);

    await expect(
      apply(["email"], { extensionExport: "mailHooks" }),
    ).rejects.toThrow(`${APP} does not export it`);
    expect(await ctx.read(EMAIL)).toBe(email);
  });

  test("renames the export in an unedited seed along with email.ts", async () => {
    await apply(["email"], {});
    await apply(["email"], { extensionExport: "mailHooks" });

    expect(await ctx.read(APP)).toContain(
      "export const mailHooks: EmailProjectExtension",
    );
    expect(await ctx.read(EMAIL)).toBe(
      extendedEmailClient("@demo", {
        ...DEFAULT_EXTENSION,
        exported: "mailHooks",
      }),
    );
  });
});

describe("retiring the extension file", () => {
  const RENAMED = `${LIB}/mail-hooks.ts`;
  const EDIT = "// the project's own line\n";

  async function editSeed(): Promise<void> {
    await ctx.write(APP, `${await ctx.read(APP)}${EDIT}`, { overwrite: true });
  }

  function warningCodes(): string[] {
    return ctx.warnings.map((warning) => warning.code);
  }

  test("turning it off deletes an unedited seed and writes email.ts as before", async () => {
    await apply(["email"], {});
    await apply(["email"], { extensionFile: "" });

    expect(await ctx.exists(APP)).toBe(false);
    expect(await ctx.read(EMAIL)).toBe(emailClient("@demo"));
  });

  test("turning it off keeps an edited seed, with a warning", async () => {
    await apply(["email"], {});
    await editSeed();
    await apply(["email"], { extensionFile: "" });

    expect(await ctx.read(APP)).toEndWith(EDIT);
    expect(warningCodes()).toContain("REMOVED_FILE_KEPT");
  });

  test("renaming it deletes an unedited old seed and seeds the new one", async () => {
    await apply(["email"], {});
    await apply(["email"], { extensionFile: "mail-hooks" });

    expect(await ctx.exists(APP)).toBe(false);
    expect(await ctx.read(RENAMED)).toContain("EmailProjectExtension");
  });

  test("renaming it keeps an edited old seed, with a warning", async () => {
    await apply(["email"], {});
    await editSeed();
    await apply(["email"], { extensionFile: "mail-hooks" });

    expect(await ctx.read(APP)).toEndWith(EDIT);
    expect(await ctx.exists(RENAMED)).toBe(true);
    expect(warningCodes()).toContain("REMOVED_FILE_KEPT");
  });

  test.each([
    ["unedited", false],
    ["edited", true],
  ])(
    "removing email keeps a %s seed by default, warning it imports @anbase/email",
    async (_label, edited) => {
      await apply(["email"], {});
      if (edited) await editSeed();
      await revert(ctx, emailModule, { resolveModule });

      expect(await ctx.exists(APP)).toBe(true);
      expect(warningCodes()).toContain("MANUAL_STEP");
    },
  );

  test.each([
    ["unedited", false],
    ["edited", true],
  ])(
    "removing email with --seeded delete deletes a %s seed",
    async (_label, edited) => {
      await apply(["email"], {});
      if (edited) await editSeed();
      await revert(ctx, emailModule, { resolveModule, seeded: "delete" });

      expect(await ctx.exists(APP)).toBe(false);
      expect(warningCodes()).not.toContain("MANUAL_STEP");
    },
  );

  test("removing email with --seeded delete keeps an adopted seed, and warns", async () => {
    await apply(["email"], {});
    const entry = ctx.manifest.files[APP];
    if (entry === undefined) throw new Error("the seed is not recorded");
    ctx.manifest.files[APP] = { ...entry, adopted: true };
    await revert(ctx, emailModule, { resolveModule, seeded: "delete" });

    expect(await ctx.exists(APP)).toBe(true);
    expect(warningCodes()).toContain("MANUAL_STEP");
  });
});
