import type { DevMcpPlan } from "./answers";
import { devMcpLibSource } from "./sources";

// Comments and string literals hold words, not bindings.
const COMMENTS = /\/\*[\s\S]*?\*\/|\/\/[^\n]*/g;
const STRINGS = /"(?:[^"\\\n]|\\.)*"|`(?:[^`\\]|\\.)*`/g;
const IDENTIFIER = /[A-Za-z_$][\w$]*/g;
const PLACEHOLDER_EXTENSION = {
  file: "dev-mcp-extension",
  exported: "extensionPlaceholder",
};

/**
 * Globals the generated file reads. An extension export of the same name
 * would shadow one: `process` would make the gate read the extension
 * object instead of the environment.
 */
export const LIB_GLOBALS = [
  "process",
  "URL",
  "Error",
  "Promise",
  "globalThis",
  "undefined",
  "import",
] as const;

/** Every identifier the source uses (declarations, locals, parameters, properties and globals), outside comments and strings. */
function namesIn(source: string): string[] {
  const code = source.replace(COMMENTS, " ").replace(STRINGS, " ");
  const names = code.match(IDENTIFIER) ?? [];
  return names.filter((name) => name !== PLACEHOLDER_EXTENSION.exported);
}

// The names do not depend on these values, only on which parts are rendered.
const BASE_PLAN: DevMcpPlan = {
  path: "/dev",
  enableEnv: "DEV",
  tools: [],
  loopbackOnly: true,
  allowedHosts: [],
  logCapacity: 1,
  requestCapacity: 1,
  queryMaxRows: 1,
  queryTimeoutMs: 1,
  typecheckScript: "typecheck",
  typecheckDirs: ["."],
  typecheckTimeoutMs: 1,
  extension: PLACEHOLDER_EXTENSION,
  database: false,
};

let known: readonly string[] | undefined;

/**
 * Every name the generated lib declares or imports, read off its renders
 * (with and without the database, both client checks, both host lists), so
 * the extension file's export can never collide with one.
 */
export function libIdentifiers(): readonly string[] {
  known ??= collectIdentifiers(BASE_PLAN);
  return known;
}

function collectIdentifiers(base: DevMcpPlan): string[] {
  const names = new Set<string>(LIB_GLOBALS);
  for (const database of [true, false]) {
    for (const loopbackOnly of [true, false]) {
      for (const allowedHosts of [[], ["localhost"]]) {
        const plan = {
          ...base,
          database,
          loopbackOnly,
          allowedHosts,
          extension: PLACEHOLDER_EXTENSION,
        };
        for (const name of namesIn(devMcpLibSource(plan, "@scope", "app")))
          names.add(name);
      }
    }
  }
  return [...names].sort();
}
