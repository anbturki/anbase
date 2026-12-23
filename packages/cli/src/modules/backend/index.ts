import type { Ctx, SiblingEvent } from "@anbase/scaffold";
import type { BuiltInModule } from "../../module-ids";
import { anbaseSpec } from "../../versions";
import { AUTH_ROUTE_FILE } from "../auth/files";
import {
  type ExtensionAnswers,
  type ExtensionPoint,
  extensionAnswerSpecs,
  extensionExport,
  extensionFile,
  SEEDED_HEADER,
} from "../extension";
import { externalSpecs, modulePackages } from "../external-packages";
import { MCP_ROUTE_FILE } from "../mcp/files";
import {
  BACKEND_DIR,
  BACKEND_ROUTES_BARREL,
  BACKEND_ROUTES_DIR,
  COMPOSE_DATA_DIR,
  ELYSIA_PACKAGE,
  sharedPackage,
  withRootEnv,
  workspaceSpec,
} from "../paths";
import { POLAR_ROUTE_FILE } from "../polar/files";
import { type Ports, projectPorts } from "../ports";
import { wiredStartupChecks } from "../startup-checks";
import { STRIPE_ROUTE_FILE } from "../stripe/files";
import {
  BUN_VERSION,
  TYPECHECK_SCRIPT,
  TYPECHECK_SCRIPT_NAME,
} from "../toolchain";
import { BACKEND_WORKERS_MODULE_ID } from "../workers";
import { ENTRY_PATH, entryFile, inlineEntry, shareEntry } from "./entry";
import {
  HEALTH_ANSWER_SPECS,
  type HealthAnswers,
  healthPath,
  logSkipPaths,
} from "./health";

export { checkEntryShareable } from "./entry";

import { BACKEND_MODULE_ID } from "./module-id";

const MODULE_VERSION = "0.6.0";

export const BACKEND_EXTERNAL_PACKAGES = modulePackages(["elysia"]);

// Every workspace manifest goes in before the install: Bun 1.3 fails a
// frozen install when a workspace the lockfile lists is missing. The sed
// points local Verdaccio at the host, since 127.0.0.1 inside a build is the
// build container itself - in bun.lock too, whose tarball URLs a frozen
// install downloads from directly. A project on npm has no match and may have
// no bunfig.toml, hence the glob in COPY and the find.
function dockerfileDev(ports: Ports): string {
  return `# syntax=docker/dockerfile:1
# Local-development image. Production builds use a smaller multi-stage variant.
FROM oven/bun:${BUN_VERSION}-alpine

WORKDIR /app

COPY --parents package.json bun.lock bunfig.toml* apps/*/package.json packages/*/package.json ./
RUN find . -maxdepth 1 \\( -name bunfig.toml -o -name bun.lock \\) -exec sed -i 's#http://127.0.0.1:4873/#http://host.docker.internal:4873/#g' {} +
RUN bun install --frozen-lockfile

COPY . .

WORKDIR /app/${BACKEND_DIR}
EXPOSE ${ports.api}
CMD ["bun", "--watch", "src/index.ts"]
`;
}

// Picked up only for this Dockerfile (BuildKit's <Dockerfile>.dockerignore),
// so the host's node_modules and secrets never enter the image.
const DOCKERIGNORE_DEV = `**/node_modules
**/.turbo
**/.next
.git
.env
.env.*
!.env.example
${COMPOSE_DATA_DIR}
`;

// The only .env the scaffold writes is the workspace root's; Bun loads the
// cwd's, and turbo loads none.
const DEV_SCRIPT = withRootEnv("--watch src/index.ts");

interface BackendAnswers extends ExtensionAnswers, HealthAnswers {}

interface HealthRoute {
  path: string;
  skipPaths: readonly string[];
}

function healthRoute(
  ctx: Ctx,
  answers: Readonly<Record<string, unknown>>,
): HealthRoute {
  return {
    path: healthPath(ctx, answers),
    skipPaths: logSkipPaths(ctx, answers),
  };
}

const DEFAULT_ROUTES_EXPORT = "appRoutes";

// Route files other modules write next to the barrel and mount on it.
const MOUNTED_ROUTE_FILES = [
  AUTH_ROUTE_FILE,
  STRIPE_ROUTE_FILE,
  POLAR_ROUTE_FILE,
  MCP_ROUTE_FILE,
] as const;

const ROUTES_EXTENSION: ExtensionPoint = {
  module: BACKEND_MODULE_ID,
  reservedFiles: ["index", ...MOUNTED_ROUTE_FILES.map(({ file }) => file)],
  reservedExports: [
    "Elysia",
    "routes",
    ...MOUNTED_ROUTE_FILES.map(({ exported }) => exported),
  ],
};

interface RoutesExtension {
  file: string;
  exported: string;
}

/** The seeded routes file, or undefined when `extensionFile` is empty. */
function routesExtension(
  answers: ExtensionAnswers,
): RoutesExtension | undefined {
  const file = extensionFile(ROUTES_EXTENSION, answers);
  if (file === undefined) return undefined;
  return {
    file,
    exported: extensionExport(ROUTES_EXTENSION, answers, DEFAULT_ROUTES_EXPORT),
  };
}

function routesIndexWithoutExtension(health: HealthRoute): string {
  return `import { Elysia } from "elysia";

export const routes = new Elysia().get("${health.path}", () => ({ status: "ok" }));
`;
}

function routesIndex(
  extension: RoutesExtension | undefined,
  health: HealthRoute,
): string {
  if (extension === undefined) return routesIndexWithoutExtension(health);
  const { file, exported } = extension;
  return `import { Elysia } from "elysia";
import { ${exported} } from "./${file}";

export const routes = new Elysia().use(${exported}).get("${health.path}", () => ({ status: "ok" }));
`;
}

// Elysia deduplicates plugins by name (elysia dist/types.d.ts, ElysiaConfig.name).
function appRoutesSeed({ exported }: RoutesExtension): string {
  return `${SEEDED_HEADER}
import { Elysia } from "elysia";

export const ${exported} = new Elysia({ name: "${exported}" });
`;
}

const BACKEND_TSCONFIG = {
  extends: "../../tsconfig.base.json",
  compilerOptions: {
    rootDir: "src",
  },
  include: ["src/**/*"],
};

const backendModule: BuiltInModule<BackendAnswers> = {
  id: BACKEND_MODULE_ID,
  name: "Elysia backend on @anbase/elysia",
  description:
    "apps/backend wired through @anbase/elysia's request-id, error, and access-log plugins with an injected @anbase/logger; exports `App` for typed clients and serves on config.server.port. `dev` loads the workspace-root .env; Dockerfile.dev installs the whole workspace and reaches local Verdaccio through host.docker.internal. With backend-workers applied, the plugin chain moves to src/app.ts, shared by the Bun and Worker entries. The routes barrel mounts a project-owned src/routes/<extensionFile>.ts (default app.ts, exporting appRoutes), seeded once and never changed by anbase. The health route answers on the healthPath answer (default /healthz); the access log skips it and any logSkipPaths.",
  category: "backend",
  version: MODULE_VERSION,
  requires: ["base", "anbase", "shared"],
  observes: [BACKEND_WORKERS_MODULE_ID],
  defaultEnabled: true,
  answerSpecs: {
    ...extensionAnswerSpecs("the routes barrel", {
      what: "Elysia plugin the routes barrel mounts",
      defaultExport: DEFAULT_ROUTES_EXPORT,
    }),
    ...HEALTH_ANSWER_SPECS,
  },

  async apply(ctx: Ctx, answers: BackendAnswers) {
    const dir = BACKEND_DIR;
    const ports = projectPorts(ctx);
    const extension = routesExtension(answers);
    const health = healthRoute(ctx, answers);

    await ctx.patchPkg(
      dir,
      (pkg) => {
        pkg.name ??= `${ctx.scope}/backend`;
        pkg.version ??= "0.0.0";
        pkg.private ??= true;
        pkg.type ??= "module";
        pkg.scripts ??= {};
        pkg.scripts.dev ??= DEV_SCRIPT;
        pkg.scripts.start ??= "bun src/index.ts";
        pkg.scripts[TYPECHECK_SCRIPT_NAME] ??= TYPECHECK_SCRIPT;
      },
      { create: true },
    );

    if (!(await ctx.exists(`${dir}/tsconfig.json`))) {
      await ctx.write(
        `${dir}/tsconfig.json`,
        `${JSON.stringify(BACKEND_TSCONFIG, null, 2)}\n`,
      );
    }
    if (!(await ctx.exists(`${dir}/Dockerfile.dev`))) {
      await ctx.write(`${dir}/Dockerfile.dev`, dockerfileDev(ports));
    }
    if (!(await ctx.exists(`${dir}/Dockerfile.dev.dockerignore`))) {
      await ctx.write(`${dir}/Dockerfile.dev.dockerignore`, DOCKERIGNORE_DEV);
    }
    if (!(await ctx.exists(ENTRY_PATH))) {
      await ctx.write(
        ENTRY_PATH,
        entryFile(ctx.scope, health.skipPaths, await wiredStartupChecks(ctx)),
      );
    }
    if (!(await ctx.exists(BACKEND_ROUTES_BARREL))) {
      await ctx.write(BACKEND_ROUTES_BARREL, routesIndex(extension, health));
    }
    if (extension !== undefined) {
      await ctx.seed(
        `${BACKEND_ROUTES_DIR}/${extension.file}.ts`,
        appRoutesSeed(extension),
      );
    }

    // elysia is @anbase/elysia's peer dependency: the generated project owns
    // the single copy so route typing and plugin types stay identical.
    // @anbase/errors is declared directly because route handlers throw its
    // typed errors themselves, not only through the error plugin.
    await ctx.bunAdd(dir, [
      workspaceSpec(sharedPackage(ctx.scope)),
      anbaseSpec(ELYSIA_PACKAGE),
      anbaseSpec("@anbase/errors"),
      anbaseSpec("@anbase/logger"),
      ...(await externalSpecs(ctx, dir, BACKEND_EXTERNAL_PACKAGES)),
    ]);

    await ctx.addEnv({
      PORT: {
        description: "Port the backend listens on",
        value: String(ports.api),
      },
    });
  },

  async onSiblingApplied(ctx: Ctx, sibling: SiblingEvent) {
    if (sibling.id === BACKEND_WORKERS_MODULE_ID) await shareEntry(ctx);
  },

  async onSiblingReverted(ctx: Ctx, sibling: SiblingEvent) {
    if (sibling.id === BACKEND_WORKERS_MODULE_ID) await inlineEntry(ctx);
  },

  async revert(ctx: Ctx) {
    // Wipe the whole apps/backend/ tree (we own the dir + its package.json
    // + every file in it). PORT gets commented out so the user can
    // uncomment to restore it.
    await ctx.deleteDir(BACKEND_DIR);
    await ctx.removeEnv(["PORT"]);
  },
};

export default backendModule;
