import { CTX_TARGET, type Ctx } from "@anbase/scaffold";
import type { BuiltInModule } from "../../module-ids";
import { anbaseSpec } from "../../versions";
import { BIOME_MODULE_ID } from "../biome";
import { patchBiomeConfig } from "../biome-config";
import {
  API_MOUNT,
  API_URL_ENV,
  CLIENT_DIR,
  CLIENT_NEXT_CONFIG,
} from "../paths";
import { localUrl, projectPorts, resolvePorts } from "../ports";
import { recordedAnswersOnDisk } from "../recorded-on-disk";
import { TYPECHECK_SCRIPT, TYPECHECK_SCRIPT_NAME } from "../toolchain";
import { CLIENT_CHANGES } from "./changes";
import {
  DEFAULT_START_SCRIPT,
  managedScripts,
  resolveStartScript,
  START_SCRIPT_ANSWER,
  START_SCRIPT_MODES,
  START_SCRIPT_RECORDED_BEFORE,
  type StartScriptMode,
} from "./scripts";
import { TAILWIND_LOADER, usesTailwindLoader } from "./tailwind-loader";

const MODULE_VERSION = "0.5.0";

export interface ClientAnswers extends Record<string, unknown> {
  sameOriginApiProxy?: boolean;
  startScript?: StartScriptMode;
}

const DEFAULT_SAME_ORIGIN_API_PROXY = false;

function useSameOriginApiProxy(answers: ClientAnswers): boolean {
  return answers.sameOriginApiProxy ?? DEFAULT_SAME_ORIGIN_API_PROXY;
}

// `--react-compiler` makes create-next-app write `reactCompiler: true` and
// install babel-plugin-react-compiler itself, so the config below only has to
// preserve it. `--no-agents-md` keeps the generator from dropping its own
// AGENTS.md/CLAUDE.md next to the ones this project owns, and pins the run to
// explicit flags instead of "using defaults for unprovided options".
const CREATE_NEXT_APP_ARGS = [
  "--bun",
  "create-next-app@latest",
  CLIENT_DIR,
  "--ts",
  "--tailwind",
  "--no-eslint",
  "--app",
  "--src-dir",
  "--react-compiler",
  "--use-bun",
  "--skip-install",
  "--disable-git",
  "--no-agents-md",
  "--import-alias",
  "@/*",
];

// `satisfies` rather than a `: NextConfig` annotation: withPreset takes a
// Record<string, unknown>, and an object literal only gets the implicit index
// signature that makes it assignable when its type isn't widened to an
// interface.
//
// The proxy rewrite is opt-in, not the default: a consumer without a
// co-deployed web app (an api-only preset, or a web app on a separate
// team/deploy) has no backend to proxy to, and credentialed cross-origin CORS
// already works for plain API calls. A
// project that does co-deploy both would want it - same-origin OAuth
// redirects, no preflight on normal fetches.
interface NextConfigInput {
  readonly answers: ClientAnswers;
  readonly apiUrl: string;
  readonly tailwindLoader: boolean;
}

const TURBOPACK_RULES = `
  turbopack: {
    rules: {
      "*.css": { loaders: ["${TAILWIND_LOADER}"] },
    },
  },`;

function buildNextConfig({
  answers,
  apiUrl,
  tailwindLoader,
}: NextConfigInput): string {
  const turbopack = tailwindLoader ? TURBOPACK_RULES : "";
  const rewrites = useSameOriginApiProxy(answers)
    ? `
  rewrites() {
    const apiOrigin = process.env.${API_URL_ENV} ?? "${apiUrl}";
    return [{ source: "${API_MOUNT}/:path*", destination: \`\${apiOrigin}${API_MOUNT}/:path*\` }];
  },`
    : "";

  return `import { withPreset } from "@anbase/next";
import type { NextConfig } from "next";

const nextConfig = {
  reactCompiler: true,${turbopack}${rewrites}
} satisfies NextConfig;

export default withPreset(nextConfig);
`;
}

async function patchBiomeCss(ctx: Ctx, enabled: boolean): Promise<void> {
  await patchBiomeConfig(ctx, (config) => {
    if (enabled) {
      config.css ??= {};
      config.css.parser ??= {};
      config.css.parser.tailwindDirectives = true;
    } else if (config.css?.parser) {
      delete config.css.parser.tailwindDirectives;
    }
  });
}

const clientModule: BuiltInModule<ClientAnswers> = {
  id: "client",
  name: "Next.js client on @anbase/next",
  description:
    "apps/client scaffolded by create-next-app (TypeScript, Tailwind v4, App Router, src dir, React Compiler) with next.config.ts routed through @anbase/next's withPreset. Optionally proxies /api/* to the backend origin so a co-deployed web app calls it same-origin.",
  category: "frontend",
  version: MODULE_VERSION,
  requires: ["base", "anbase"],
  // Tailwind v4's @theme/@apply are a syntax error to biome's CSS parser
  // until `css.parser.tailwindDirectives` is on, and this module is the one
  // that brings Tailwind in.
  observes: [BIOME_MODULE_ID],
  defaultEnabled: true,
  changes: CLIENT_CHANGES,
  answerSpecs: {
    sameOriginApiProxy: {
      kind: "boolean",
      description:
        "Proxy /api/* to the backend so the web app calls it same-origin (default: false).",
      default: DEFAULT_SAME_ORIGIN_API_PROXY,
    },
    [START_SCRIPT_ANSWER]: {
      kind: "choice",
      values: START_SCRIPT_MODES,
      description: `The start script: local loads the root .env and binds the web port, like dev; stock keeps next start, which binds $PORT, for a host that sets it (default: ${DEFAULT_START_SCRIPT}; ${START_SCRIPT_RECORDED_BEFORE.value} for a project recorded before client ${START_SCRIPT_RECORDED_BEFORE.version}).`,
      default: DEFAULT_START_SCRIPT,
      recordedBefore: START_SCRIPT_RECORDED_BEFORE,
    },
  },

  async apply(ctx: Ctx, answers: ClientAnswers) {
    const ports = projectPorts(ctx);
    const apiUrl = localUrl(ctx, ports.api);
    const previousBaseAnswers = await recordedAnswersOnDisk(ctx, "base");
    const previousWebPort = previousBaseAnswers
      ? resolvePorts(previousBaseAnswers).web
      : undefined;
    // create-next-app refuses a non-empty target and bails with "application
    // path is not writable" when the immediate parent is missing.
    await ctx.ensureDir("apps");

    if (!(await ctx.exists(`${CLIENT_DIR}/package.json`))) {
      await ctx.exec("bunx", CREATE_NEXT_APP_ARGS, { cwd: ctx.cwd });
    }

    await ctx.patchPkg(CLIENT_DIR, (pkg) => {
      pkg.name = `${ctx.scope}/client`;
      pkg.private ??= true;
      pkg.scripts ??= {};
      // `next typegen` first: the generated layout is typed with Next's
      // LayoutProps, which only exists once route types have been emitted, so
      // a bare tsc fails on a freshly scaffolded app.
      pkg.scripts[TYPECHECK_SCRIPT_NAME] ??=
        `next typegen && ${TYPECHECK_SCRIPT}`;
      const scripts = managedScripts({
        webPort: ports.web,
        previousWebPort:
          previousWebPort === ports.web ? undefined : previousWebPort,
        start: resolveStartScript(answers[START_SCRIPT_ANSWER]),
        rendering: ctx.target === CTX_TARGET.render,
      });
      for (const script of scripts) {
        const current = pkg.scripts[script.name];
        if (script.replaceable.includes(current)) {
          pkg.scripts[script.name] = script.value;
        }
      }

      // create-next-app pins typescript locally. A second copy alongside the
      // root one makes bun resolve duplicate elysia instances (one per
      // peer-resolved typescript version), which breaks Eden treaty's
      // `treaty<App>` type identity.
      const devDeps = pkg.devDependencies as Record<string, string> | undefined;
      if (devDeps?.typescript) {
        delete devDeps.typescript;
      }

      // create-next-app declares the Bun that ran it (bunx reports a stale
      // one), and Corepack stops at the nearest declaration, so the member's
      // would shadow base's root one.
      delete pkg.packageManager;
    });

    const nextConfigPath = CLIENT_NEXT_CONFIG;
    const currentConfig = (await ctx.exists(nextConfigPath))
      ? await ctx.read(nextConfigPath)
      : "";
    if (!currentConfig.includes("withPreset")) {
      const tailwindLoader = await usesTailwindLoader(ctx);
      await ctx.write(
        nextConfigPath,
        buildNextConfig({ answers, apiUrl, tailwindLoader }),
        { overwrite: true },
      );
    }

    await ctx.bunAdd(CLIENT_DIR, [anbaseSpec("@anbase/next")]);

    await ctx.addEnv({
      [API_URL_ENV]: {
        description: "Base URL the client uses to reach the backend",
        value: apiUrl,
      },
    });

    await patchBiomeCss(ctx, true);
  },

  async revert(ctx: Ctx) {
    await ctx.deleteDir(CLIENT_DIR);
    await ctx.removeEnv([API_URL_ENV]);
    await patchBiomeCss(ctx, false);
  },

  async onSiblingApplied(ctx: Ctx) {
    await patchBiomeCss(ctx, true);
  },

  async onSiblingReverted(ctx: Ctx) {
    await patchBiomeCss(ctx, false);
  },
};

export default clientModule;
