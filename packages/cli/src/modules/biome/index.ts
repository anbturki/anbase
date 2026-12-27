import type { Ctx } from "@anbase/scaffold";
import type { BuiltInModule, BuiltInModuleId } from "../../module-ids";
import { BIOME_CONFIG_PATH } from "../biome-config";
import {
  CHECK_SCRIPT,
  LINT_AND_TYPES_CHECK,
  LINT_ONLY_CHECK,
} from "../check-script";
import {
  EXTERNAL_PACKAGE_RANGES,
  externalSpecs,
  modulePackages,
} from "../external-packages";
import { TURBOREPO_MODULE_ID } from "../turborepo/module-id";
import { BIOME_CHANGES } from "./changes";

export const BIOME_MODULE_ID = "biome" as const satisfies BuiltInModuleId;

const MODULE_VERSION = "0.4.0";

export const BIOME_VERSION = EXTERNAL_PACKAGE_RANGES["@biomejs/biome"];

export const BIOME_EXTERNAL_PACKAGES = modulePackages(["@biomejs/biome"]);

/** The generated biome.json's formatter width; generated code is laid out to fit it. */
export const BIOME_LINE_WIDTH = 100;

export const BIOME_CONFIG = {
  $schema: `https://biomejs.dev/schemas/${BIOME_VERSION}/schema.json`,
  vcs: {
    enabled: true,
    clientKind: "git",
    useIgnoreFile: true,
  },
  files: {
    ignoreUnknown: false,
    // `.anbase/base` holds copies of generated files, biome.json among
    // them, and biome fails on a nested root config it can see.
    includes: [
      "**",
      "!**/dist",
      "!**/node_modules",
      "!**/.turbo",
      "!**/.anbase",
      // Biome lints an .svg file as markup (noSvgWithoutTitle), but the page
      // that shows the image names it, and create-next-app ships untitled ones.
      "!**/*.svg",
    ],
  },
  formatter: {
    enabled: true,
    indentStyle: "space",
    indentWidth: 2,
    lineWidth: BIOME_LINE_WIDTH,
  },
  linter: {
    enabled: true,
    rules: {
      preset: "recommended",
    },
  },
  javascript: {
    formatter: {
      quoteStyle: "double",
      semicolons: "always",
      trailingCommas: "all",
    },
  },
  json: {
    formatter: {
      indentStyle: "space",
      indentWidth: 2,
    },
  },
  assist: {
    enabled: true,
    actions: {
      source: {
        organizeImports: "on",
      },
    },
  },
};

/** The root script that lints and format-checks the whole repo. */
export const LINT_SCRIPT = "lint";

/** The root script that applies biome's fixes and formatting. */
export const LINT_FIX_SCRIPT = "lint:fix";

const biomeModule: BuiltInModule = {
  id: BIOME_MODULE_ID,
  name: "Biome",
  description:
    "Biome linter and formatter, configured for the anbase house style.",
  category: "lint",
  version: MODULE_VERSION,
  changes: BIOME_CHANGES,
  requires: ["base"],
  defaultEnabled: true,

  async apply(ctx: Ctx) {
    // An exact version, because the generated biome.json's `$schema` names
    // it. Kept equal to this package's own biome devDependency, which the
    // registry lint test runs, so it checks what a scaffold runs. A project
    // that already declares its own biome range keeps it: `add --force`
    // never downgrades a dependency the project chose.
    await ctx.bunAddDev(
      ".",
      await externalSpecs(ctx, ".", BIOME_EXTERNAL_PACKAGES),
    );

    if (!(await ctx.exists(BIOME_CONFIG_PATH))) {
      await ctx.write(
        BIOME_CONFIG_PATH,
        `${JSON.stringify(BIOME_CONFIG, null, 2)}\n`,
      );
    }

    await ctx.addScript(".", LINT_SCRIPT, "biome check .");
    await ctx.addScript(".", LINT_FIX_SCRIPT, "biome check --write .");
    await ctx.addScript(".", "format", "biome format --write .");
    const typechecks = ctx.manifest.modules[TURBOREPO_MODULE_ID] !== undefined;
    await ctx.addScript(
      ".",
      CHECK_SCRIPT,
      typechecks ? LINT_AND_TYPES_CHECK : LINT_ONLY_CHECK,
    );
  },

  async revert(ctx: Ctx) {
    // Remove biome's config + scripts + dev dep. We delete biome.json
    // unconditionally because we created it; users who customized it will
    // need to back it up before running `anbase remove biome`. The scripts
    // are removed by name; missing scripts are silently ignored by patchPkg.
    await ctx.deleteFile(BIOME_CONFIG_PATH);
    await ctx.bunRemove(".", ["@biomejs/biome"]);
    await ctx.patchPkg(".", (pkg) => {
      if (!pkg.scripts) return;
      for (const name of [
        LINT_SCRIPT,
        LINT_FIX_SCRIPT,
        "format",
        CHECK_SCRIPT,
      ]) {
        delete pkg.scripts[name];
      }
    });
  },
};

export default biomeModule;
