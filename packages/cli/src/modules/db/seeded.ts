import type { Ctx } from "@anbase/scaffold";
import { AUDIT_SCHEMA_FILE } from "../audit/sources";
import { AUTH_SCHEMA_FILE } from "../auth/files";
import {
  type ExtensionAnswers,
  type ExtensionPoint,
  extensionAnswerSpecs,
  extensionFile,
  SEEDED_HEADER,
} from "../extension";
import { replaceGenerated } from "../generated";
import {
  DB_INDEX_BEFORE_EXTENSION,
  dbIndex,
  WORKER_DB_INDEX_BEFORE_EXTENSION,
  workerDbIndex,
} from "./sources";

// Files the db package and its schemas barrel already hold, including the
// schema files other modules write. db checks these on every apply, so a
// later audit or auth apply never lands on the project's extension file.
const DB_EXTENSION: ExtensionPoint = {
  module: "db",
  reservedFiles: [
    "index",
    "client",
    "schemas",
    AUTH_SCHEMA_FILE,
    AUDIT_SCHEMA_FILE,
  ],
};

export const dbExtensionAnswerSpecs = extensionAnswerSpecs(
  "both the db package barrel and its schemas barrel",
);

/** The extension file's name, or undefined when `extensionFile` is empty. */
export function dbExtensionFile(answers: ExtensionAnswers): string | undefined {
  return extensionFile(DB_EXTENSION, answers);
}

const DB_SEED = `${SEEDED_HEADER}
export {};
`;

/** Seeds `<dir>/src/<file>.ts` (queries, helpers) and `<dir>/src/schemas/<file>.ts` (tables). */
export async function seedDbExtension(
  ctx: Ctx,
  dir: string,
  file: string | undefined,
): Promise<void> {
  if (file === undefined) return;
  await ctx.seed(`${dir}/src/${file}.ts`, DB_SEED);
  await ctx.seed(`${dir}/src/schemas/${file}.ts`, DB_SEED);
}

/** The db barrel's shape per runtime: the Worker one also exports `runWithDatabase`. */
export const DB_RUNTIMES = ["bun", "worker"] as const;
export type DbRuntime = (typeof DB_RUNTIMES)[number];
export const DB_RUNTIME = {
  bun: "bun",
  worker: "worker",
} as const satisfies Record<DbRuntime, DbRuntime>;

const INDEX_OF: Readonly<
  Record<DbRuntime, (file: string | undefined) => string>
> = {
  bun: dbIndex,
  worker: workerDbIndex,
};

const INDEX_BEFORE_EXTENSION: Readonly<Record<DbRuntime, string>> = {
  bun: DB_INDEX_BEFORE_EXTENSION,
  worker: WORKER_DB_INDEX_BEFORE_EXTENSION,
};

const OTHER_RUNTIME: Readonly<Record<DbRuntime, DbRuntime>> = {
  bun: "worker",
  worker: "bun",
};

/**
 * Moves the db barrel to `to`'s shape while it is still as generated. A
 * barrel from before the extension point keeps that shape: its project has
 * no seeded file to export until `anbase upgrade` adds one.
 */
export async function switchDbIndex(
  ctx: Ctx,
  path: string,
  answers: ExtensionAnswers,
  to: DbRuntime,
): Promise<void> {
  const from = OTHER_RUNTIME[to];
  const current = (await ctx.exists(path)) ? await ctx.read(path) : undefined;
  if (current === INDEX_BEFORE_EXTENSION[from]) {
    await ctx.write(path, INDEX_BEFORE_EXTENSION[to], { overwrite: true });
    return;
  }
  const file = dbExtensionFile(answers);
  await replaceGenerated(ctx, path, INDEX_OF[from](file), INDEX_OF[to](file));
}
