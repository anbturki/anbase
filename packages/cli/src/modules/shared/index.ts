import { DEFAULT_LOG_LEVEL, LOG_LEVELS } from "@anbase/logger/levels";
import type { Ctx } from "@anbase/scaffold";
import type { BuiltInModule } from "../../module-ids";
import { anbaseSpec } from "../../versions";
import {
  type ExtensionAnswers,
  type ExtensionPoint,
  extensionAnswerSpecs,
  extensionExport,
  extensionFile,
  SEEDED_HEADER,
} from "../extension";
import { externalSpecs, modulePackages } from "../external-packages";
import { DATABASE_URL_ENV, SHARED_DIR, sharedPackage } from "../paths";
import { localUrl, type Ports, projectPorts } from "../ports";
import { TYPECHECK_SCRIPT, TYPECHECK_SCRIPT_NAME } from "../toolchain";

const MODULE_VERSION = "0.3.0";

export const SHARED_EXTERNAL_PACKAGES = modulePackages(["zod"]);

const SHARED_TSCONFIG = {
  extends: "../../tsconfig.base.json",
  compilerOptions: {
    rootDir: ".",
    noEmit: true,
  },
  include: ["**/*.ts"],
  exclude: ["node_modules", "dist"],
};

const SHARED_INDEX = `export { config } from "./config";
export * from "./schemas";
`;

const CONFIG_DIR = `${SHARED_DIR}/config`;

const DEFAULT_CONFIG_EXPORT = "appConfig";

// Each key of the generated `config` object and its value.
const CONFIG_SECTIONS: Readonly<Record<string, string>> = {
  env: `{
    nodeEnv: env.NODE_ENV,
    isDevelopment: env.NODE_ENV !== "production",
    isProduction: env.NODE_ENV === "production",
  }`,
  server: `{
    port: env.PORT,
  }`,
  database: `{
    url: env.${DATABASE_URL_ENV},
  }`,
  cors: `{
    origins: env.TRUSTED_ORIGINS.split(",").filter((origin) => origin.length > 0),
  }`,
  log: `{
    level: env.LOG_LEVEL,
  }`,
};

// The file name becomes the key under `config`, so it may not shadow one of
// the generated keys; the export may not shadow a binding of the barrel.
const CONFIG_EXTENSION: ExtensionPoint = {
  module: "shared",
  reservedFiles: ["index", ...Object.keys(CONFIG_SECTIONS)],
  reservedExports: ["config", "env", "schema", "z", "loadEnv", "blankAsUnset"],
};

interface ConfigExtension {
  file: string;
  exported: string;
}

/** The seeded config file, or undefined when `extensionFile` is empty. */
function configExtension(
  answers: ExtensionAnswers,
): ConfigExtension | undefined {
  const file = extensionFile(CONFIG_EXTENSION, answers);
  if (file === undefined) return undefined;
  return {
    file,
    exported: extensionExport(CONFIG_EXTENSION, answers, DEFAULT_CONFIG_EXPORT),
  };
}

function extensionImport(extension: ConfigExtension | undefined): string {
  if (extension === undefined) return "";
  return `import { ${extension.exported} } from "./${extension.file}";\n`;
}

function configEntries(extension: ConfigExtension | undefined): string {
  const entries = Object.entries(CONFIG_SECTIONS).map(
    ([key, value]) => `  ${key}: ${value},\n`,
  );
  if (extension !== undefined) {
    entries.push(`  ${extension.file}: ${extension.exported},\n`);
  }
  return entries.join("");
}

function appConfigSeed({ exported }: ConfigExtension): string {
  return `${SEEDED_HEADER}
export const ${exported} = {} as const;
`;
}

const LOG_LEVEL_LIST = LOG_LEVELS.map((level) => JSON.stringify(level)).join(
  ", ",
);

function sharedConfig(
  ports: Ports,
  extension: ConfigExtension | undefined,
): string {
  return `import { blankAsUnset, loadEnv } from "@anbase/env";
import { z } from "zod";
${extensionImport(extension)}
const schema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  PORT: z.coerce.number().int().positive().default(${ports.api}),
  ${DATABASE_URL_ENV}: blankAsUnset(z.string()),
  TRUSTED_ORIGINS: z.string().default(""),
  LOG_LEVEL: z
    .enum([${LOG_LEVEL_LIST}])
    .default("${DEFAULT_LOG_LEVEL}"),
});

const env = loadEnv(schema);

export const config = {
${configEntries(extension)}} as const;
`;
}

const SHARED_SCHEMAS = `// Domain Zod schemas live here. Each schema file (e.g. auth.ts, user.ts)
// exports its zod object + inferred TS types, then re-exports from this barrel.
// Example:
//   export * from "./auth";
export {};
`;

const sharedModule: BuiltInModule<ExtensionAnswers> = {
  id: "shared",
  name: "Shared package",
  description:
    "Typed env config over @anbase/env plus a domain-schema barrel at packages/shared. Errors come straight from @anbase/errors, not a local copy. The config exposes a project-owned config/<extensionFile>.ts (default app.ts, exporting appConfig) as config.<extensionFile>, seeded once and never changed by anbase.",
  category: "shared",
  version: MODULE_VERSION,
  requires: ["base", "anbase"],
  defaultEnabled: true,
  answerSpecs: extensionAnswerSpecs("the shared config", {
    what: "object the config exposes",
    defaultExport: DEFAULT_CONFIG_EXPORT,
  }),

  async apply(ctx: Ctx, answers: ExtensionAnswers) {
    const dir = SHARED_DIR;
    const extension = configExtension(answers);

    await ctx.patchPkg(
      dir,
      (pkg) => {
        pkg.name ??= sharedPackage(ctx.scope);
        pkg.version ??= "0.0.0";
        pkg.private ??= true;
        pkg.type ??= "module";
        const exports =
          (pkg.exports as Record<string, unknown> | undefined) ?? {};
        pkg.exports = {
          ".": "./index.ts",
          "./config": "./config/index.ts",
          "./schemas": "./schemas/index.ts",
          ...exports,
        };
        pkg.scripts ??= {};
        pkg.scripts[TYPECHECK_SCRIPT_NAME] ??= TYPECHECK_SCRIPT;
      },
      { create: true },
    );

    if (!(await ctx.exists(`${dir}/tsconfig.json`))) {
      await ctx.write(
        `${dir}/tsconfig.json`,
        `${JSON.stringify(SHARED_TSCONFIG, null, 2)}\n`,
      );
    }
    if (!(await ctx.exists(`${dir}/index.ts`))) {
      await ctx.write(`${dir}/index.ts`, SHARED_INDEX);
    }
    if (!(await ctx.exists(`${CONFIG_DIR}/index.ts`))) {
      await ctx.write(
        `${CONFIG_DIR}/index.ts`,
        sharedConfig(projectPorts(ctx), extension),
      );
    }
    if (extension !== undefined) {
      await ctx.seed(
        `${CONFIG_DIR}/${extension.file}.ts`,
        appConfigSeed(extension),
      );
    }
    if (!(await ctx.exists(`${dir}/schemas/index.ts`))) {
      await ctx.write(`${dir}/schemas/index.ts`, SHARED_SCHEMAS);
    }

    const external = await externalSpecs(ctx, dir, SHARED_EXTERNAL_PACKAGES);
    await ctx.bunAdd(dir, [anbaseSpec("@anbase/env"), ...external]);

    await ctx.addEnv({
      LOG_LEVEL: {
        description: `pino level for service logs (${LOG_LEVELS.join("|")})`,
        value: DEFAULT_LOG_LEVEL,
      },
      TRUSTED_ORIGINS: {
        description: "Comma-separated list of origins allowed to call the API",
        value: localUrl(ctx, projectPorts(ctx).web),
      },
    });
  },

  async revert(ctx: Ctx) {
    // shared owns the entire packages/shared/ tree (we created the dir,
    // its package.json, and every file in it). Wiping the dir is the
    // cleanest revert: the workspace glob auto-stops matching it, and the
    // lockfile drops the workspace dep on next install.
    await ctx.deleteDir(SHARED_DIR);
    await ctx.removeEnv(["LOG_LEVEL", "TRUSTED_ORIGINS"]);
  },
};

export default sharedModule;
