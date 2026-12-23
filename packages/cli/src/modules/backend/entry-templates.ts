import { BACKEND_DIR, ELYSIA_PACKAGE, sharedConfigSpecifier } from "../paths";
import {
  entryImportSpecifier,
  KNOWN_STARTUP_CHECKS,
  type StartupCheck,
} from "../startup-checks";

export { BACKEND_ENTRY as ENTRY_PATH } from "../paths";

export const APP_PATH = `${BACKEND_DIR}/src/app.ts`;

const LOGGER_NAME = "api";

export type SkipPaths = readonly string[];

export const ARRAY_COMMA = ",";

const SKIP_PATH_SEPARATOR = `${ARRAY_COMMA} `;

function skipPathsSource(skipPaths: SkipPaths): string {
  return skipPaths.map((path) => `"${path}"`).join(SKIP_PATH_SEPARATOR);
}

export type Checks = readonly StartupCheck[];

interface EntryImport {
  readonly name: string;
  readonly from: string;
}

function checkImport(check: StartupCheck): EntryImport {
  return { name: check.name, from: entryImportSpecifier(check.path) };
}

// Relative imports in path order, as the project's biome sorts them.
function relativeImports(own: EntryImport, checks: Checks): string {
  const imports = [own, ...checks.map(checkImport)].sort((a, b) =>
    a.from < b.from ? -1 : 1,
  );
  return imports
    .map(({ name, from }) => `import { ${name} } from "${from}";`)
    .join("\n");
}

function serveBlock(checks: Checks): string {
  const calls = checks.map(({ name }) => `  ${name}();\n`).join("");
  return `if (import.meta.main) {
${calls}  serve(config.server.port);
}`;
}

function entrySource(
  scope: string,
  listSource: string,
  checks: Checks,
): string {
  return `import { accessLogPlugin, createElysiaApp, errorPlugin, requestIdPlugin } from "${ELYSIA_PACKAGE}";
import { createLogger } from "@anbase/logger";
import { config } from "${sharedConfigSpecifier(scope)}";
${relativeImports({ name: "routes", from: "./routes" }, checks)}

const logger = createLogger({ name: "${LOGGER_NAME}", level: config.log.level });

const { app, serve } = createElysiaApp("bun", (server) =>
  server
    .use(requestIdPlugin)
    .use(errorPlugin(logger))
    .use(accessLogPlugin(logger, { skipPaths: [${listSource}] }))
    .use(routes),
);

export { app };
export type App = typeof app;

${serveBlock(checks)}
`;
}

// With a Worker entry too, the plugin chain moves to src/app.ts so the two
// entries cannot drift; without one the entry keeps it inline.
function appSource(scope: string, listSource: string): string {
  return `import { accessLogPlugin, errorPlugin, requestIdPlugin } from "${ELYSIA_PACKAGE}";
import { createLogger } from "@anbase/logger";
import { config } from "${sharedConfigSpecifier(scope)}";
import type { Elysia } from "elysia";
import { routes } from "./routes";

const logger = createLogger({ name: "${LOGGER_NAME}", level: config.log.level });

export function build(server: Elysia) {
  return server
    .use(requestIdPlugin)
    .use(errorPlugin(logger))
    .use(accessLogPlugin(logger, { skipPaths: [${listSource}] }))
    .use(routes);
}
`;
}

export function entryFile(
  scope: string,
  skipPaths: SkipPaths,
  checks: Checks = [],
): string {
  return entrySource(scope, skipPathsSource(skipPaths), checks);
}

export function appFile(scope: string, skipPaths: SkipPaths): string {
  return appSource(scope, skipPathsSource(skipPaths));
}

export function sharedEntryFile(scope: string, checks: Checks): string {
  return `import { createElysiaApp } from "${ELYSIA_PACKAGE}";
import { config } from "${sharedConfigSpecifier(scope)}";
${relativeImports({ name: "build", from: "./app" }, checks)}

const { app, serve } = createElysiaApp("bun", build);

export { app };
export type App = typeof app;

${serveBlock(checks)}
`;
}

/** Every subset of `known`, each in `known`'s order, the empty set first. */
export function checkSubsets(known: Checks): Checks[] {
  const subsets: Checks[] = [[]];
  for (const check of known) {
    const withCheck = subsets.map((subset) => [...subset, check]);
    subsets.push(...withCheck);
  }
  return subsets;
}

// An entry anbase wrote with any mix of the known startup checks, from before
// or after each module added its own, still reads as generated.
export const CHECK_SETS: readonly Checks[] = checkSubsets(KNOWN_STARTUP_CHECKS);
