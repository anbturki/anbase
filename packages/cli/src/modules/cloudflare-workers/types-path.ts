import type { Answers, Ctx } from "@anbase/scaffold";
import type { AnswerSpec } from "../../answers";
import { isWorkerTypesPath } from "../backend-workers/workflow-paths";
import {
  addBiomeIgnore,
  patchBiomeConfig,
  removeBiomeIgnore,
} from "../biome-config";
import { CLIENT_DIR } from "../paths";
import { WRANGLER_TYPES_COMMAND } from "../workers/scripts";

export const TYPES_PATH_ANSWER = "workerTypesPath";

// OpenNext's own name for the file (its templates' cf-typegen script).
export const DEFAULT_CLIENT_TYPES_PATH = "cloudflare-env.d.ts";

const TYPES_PATH_FORMAT = `a path relative to ${CLIENT_DIR} to a file named <name>.d.ts: letters, digits, . _ - separated by /, with no . or .. segment`;

export const CLIENT_TYPES_PATH_SPEC: AnswerSpec = {
  kind: "text",
  pattern: /^.+\.d\.ts$/,
  check: (value) =>
    isWorkerTypesPath(value) ? undefined : `must be ${TYPES_PATH_FORMAT}`,
  format: TYPES_PATH_FORMAT,
  description: `Where cf-typegen writes wrangler's types (the CloudflareEnv interface), kept out of biome; a path in a dot directory also needs an include in ${CLIENT_DIR}/tsconfig.json (default: ${DEFAULT_CLIENT_TYPES_PATH}).`,
  default: DEFAULT_CLIENT_TYPES_PATH,
};

/** The answered types path; lenient on a hand-edited recorded value, which falls back to the default. */
export function clientTypesPath(answers: Answers): string {
  const value = answers[TYPES_PATH_ANSWER];
  if (typeof value === "string" && isWorkerTypesPath(value)) return value;
  return DEFAULT_CLIENT_TYPES_PATH;
}

function directoryOf(path: string): string | undefined {
  const at = path.lastIndexOf("/");
  return at === -1 ? undefined : path.slice(0, at);
}

// wrangler types does not create the output directory.
export function clientTypegen(typesPath: string): string {
  const command = `${WRANGLER_TYPES_COMMAND} --env-interface CloudflareEnv ${typesPath}`;
  const directory = directoryOf(typesPath);
  if (directory === undefined) return command;
  return `mkdir -p ${directory} && ${command}`;
}

function biomeEntry(typesPath: string): string {
  return `${CLIENT_DIR}/${typesPath}`;
}

// wrangler's generated runtime types break biome's lint rules
// (noExplicitAny), and the project never edits them.
export async function ignoreTypes(
  ctx: Ctx,
  next: string,
  recorded: string | undefined,
): Promise<void> {
  if (recorded !== undefined && recorded !== next) {
    await patchBiomeConfig(ctx, removeBiomeIgnore(biomeEntry(recorded)));
  }
  await patchBiomeConfig(ctx, addBiomeIgnore(biomeEntry(next)));
}

export async function unignoreTypes(
  ctx: Ctx,
  typesPath: string,
): Promise<void> {
  await patchBiomeConfig(ctx, removeBiomeIgnore(biomeEntry(typesPath)));
}
