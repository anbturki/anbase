import type { Ctx } from "@anbase/scaffold";
import type { BuiltInModule } from "../../module-ids";
import { externalSpecs, modulePackages } from "../external-packages";
import {
  type BaseAnswers,
  DEFAULT_BIND_ADDRESS,
  PORT_ANSWER_SPECS,
  PORT_BLOCK_LAYOUT,
  resolveBindAddress,
  resolvePorts,
} from "../ports";
import { BUN_VERSION } from "../toolchain";

const MODULE_VERSION = "0.3.0";

export const BASE_EXTERNAL_PACKAGES = modulePackages([
  "typescript",
  "@types/bun",
  "@types/node",
]);

const GITIGNORE = `node_modules/
dist/
.turbo/
*.tsbuildinfo
.DS_Store
.env
.env.local
.env.*.local
*.log
`;

const EDITORCONFIG = `root = true

[*]
indent_style = space
indent_size = 2
end_of_line = lf
charset = utf-8
trim_trailing_whitespace = true
insert_final_newline = true

[*.md]
trim_trailing_whitespace = false
`;

const TSCONFIG_BASE = {
  $schema: "https://json.schemastore.org/tsconfig",
  compilerOptions: {
    target: "ESNext",
    module: "ESNext",
    moduleResolution: "bundler",
    lib: ["ESNext", "DOM"],
    types: ["bun", "node"],
    strict: true,
    noUncheckedIndexedAccess: true,
    noImplicitOverride: true,
    noFallthroughCasesInSwitch: true,
    esModuleInterop: true,
    skipLibCheck: true,
    isolatedModules: true,
    verbatimModuleSyntax: true,
    resolveJsonModule: true,
    allowImportingTsExtensions: true,
    forceConsistentCasingInFileNames: true,
    noEmit: true,
  },
};

function readme(appName: string): string {
  return `# ${appName}

## Getting started

\`\`\`sh
bun install
bun run dev
\`\`\`

See \`.anbase/manifest.json\` for the list of installed modules.
`;
}

const baseModule: BuiltInModule<BaseAnswers> = {
  id: "base",
  name: "Base workspace",
  description: `Bun monorepo skeleton: package.json, tsconfig.base, .gitignore, .editorconfig, README. Owns the project's local port layout: \`portBlock\` places each slot at an offset from it (${PORT_BLOCK_LAYOUT}), \`<slot>Port\` overrides one slot, \`bindAddress\` is the host address compose publishes on (default ${DEFAULT_BIND_ADDRESS}).`,
  category: "base",
  version: MODULE_VERSION,
  defaultEnabled: true,
  answerSpecs: PORT_ANSWER_SPECS,

  async apply(ctx: Ctx, answers: BaseAnswers) {
    resolvePorts(answers);
    resolveBindAddress(answers);
    await ctx.patchPkg(
      ".",
      (pkg) => {
        pkg.name ??= `${ctx.scope}/root`;
        pkg.version ??= "0.0.0";
        pkg.description ??= ctx.appName;
        pkg.private ??= true;
        pkg.type ??= "module";
        pkg.packageManager ??= `bun@${BUN_VERSION}`;
        pkg.workspaces ??= ["apps/*", "packages/*"];
      },
      { create: true },
    );
    if (!(await ctx.exists("tsconfig.base.json"))) {
      await ctx.write(
        "tsconfig.base.json",
        `${JSON.stringify(TSCONFIG_BASE, null, 2)}\n`,
      );
    }
    if (!(await ctx.exists(".gitignore"))) {
      await ctx.write(".gitignore", GITIGNORE);
    }
    if (!(await ctx.exists(".editorconfig"))) {
      await ctx.write(".editorconfig", EDITORCONFIG);
    }
    if (!(await ctx.exists("README.md"))) {
      await ctx.write("README.md", readme(ctx.appName));
    }

    // typescript + @types/{bun,node} at the workspace root power every
    // package's `tsc --noEmit`. The base tsconfig declares `types: ["bun", "node"]`
    // so all three must be present or every workspace fails to typecheck.
    await ctx.bunAddDev(
      ".",
      await externalSpecs(ctx, ".", BASE_EXTERNAL_PACKAGES),
    );
  },

  async revert(ctx: Ctx) {
    // base is the foundation: removing it only makes sense as the final
    // teardown step (every dependent must be removed first via the
    // dependents check). We undo what we can: drop the three workspace-
    // root dev deps we added, delete the four config/doc files we wrote.
    // root package.json is left in place - patchPkg used `??=` so we
    // can't reliably tell which values came from us vs. the user, and
    // deleting the file would leave the workspace half-broken.
    await ctx.bunRemove(".", ["typescript", "@types/bun", "@types/node"]);
    await ctx.deleteFile("tsconfig.base.json");
    await ctx.deleteFile(".gitignore");
    await ctx.deleteFile(".editorconfig");
    await ctx.deleteFile("README.md");
  },
};

export default baseModule;
