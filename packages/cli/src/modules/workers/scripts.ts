import type { Ctx } from "@anbase/scaffold";
import { MODULE_WARNING_CODE, warn } from "../warnings";

/** A release script's command for the top-level Worker (`undefined`) or one environment. */
export type ReleaseCommand = (environment: string | undefined) => string;

export type ReleaseCommands = Readonly<Record<string, ReleaseCommand>>;

/** The release script that deploys a Worker, `deploy` or `deploy:<env>`. */
export const DEPLOY_SCRIPT = "deploy";

/** Generates a Worker's types from its wrangler config; both Workers modules' `cf-typegen` run it. */
export const WRANGLER_TYPES_COMMAND = "wrangler types";

export const CF_TYPEGEN_SCRIPT = "cf-typegen";

/** Both Workers modules generate deploy/upload scripts unless `deployScripts` is false. */
export const DEFAULT_DEPLOY_SCRIPTS = true;

const ENV_FLAG = "--env";

const ENVIRONMENT_SCRIPT_SEPARATOR = ":";

/** The flags that point wrangler (or a CLI passing them on) at one environment. */
export function environmentArgs(
  environment: string | undefined,
): readonly string[] {
  return environment === undefined ? [] : [ENV_FLAG, environment];
}

export function environmentScriptName(
  script: string,
  environment: string,
): string {
  return `${script}${ENVIRONMENT_SCRIPT_SEPARATOR}${environment}`;
}

// Plain echo and exit: both are builtins of the Bun Shell `bun run` uses on
// Windows, and of the sh it uses elsewhere.
const GUARD_TEXT = "targets one wrangler environment, run";
const GUARD_END = '" 1>&2 && exit 1';

function guardStart(script: string): string {
  return `echo "${script} ${GUARD_TEXT} `;
}

/** A bare script that fails, naming the per-environment scripts to run instead. */
function environmentGuard(
  script: string,
  environments: readonly string[],
): string {
  const choices = environments
    .map((environment) => environmentScriptName(script, environment))
    .join(" or ");
  return `${guardStart(script)}${choices}${GUARD_END}`;
}

/**
 * Without environments, one script per command. With them, one
 * `<script>:<env>` each, and the bare script fails: the top-level Worker is
 * not the one any environment deploys. `topLevelRelease` keeps the bare
 * script releasing the top-level Worker, for a layout whose top level is
 * one of the Workers it deploys (production, next to `env.stg`).
 */
export function releaseScripts(
  commands: ReleaseCommands,
  environments: readonly string[],
  topLevelRelease = false,
): Record<string, string> {
  const scripts: Record<string, string> = {};
  const bareReleases = topLevelRelease || !environments.length;
  for (const [script, command] of Object.entries(commands)) {
    scripts[script] = bareReleases
      ? command(undefined)
      : environmentGuard(script, environments);
    for (const environment of environments) {
      scripts[environmentScriptName(script, environment)] =
        command(environment);
    }
  }
  return scripts;
}

/**
 * Whether a script is one anbase generated, for any of `environmentLists`:
 * the lists the module generated before and generates now. A script for an
 * environment in none of them is the project's, whatever its text.
 */
export function generatedReleaseScripts(
  commandSets: readonly ReleaseCommands[],
  environmentLists: readonly (readonly string[])[],
): (name: string, current: string) => boolean {
  const known = new Map<string, Set<string>>();
  for (const commands of commandSets) {
    for (const environments of environmentLists) {
      for (const [name, command] of Object.entries(
        releaseScripts(commands, environments),
      )) {
        const values = known.get(name) ?? new Set<string>();
        values.add(command);
        known.set(name, values);
      }
    }
  }
  return (name, current) => known.get(name)?.has(current) ?? false;
}

/**
 * Writes `wanted` over scripts still as anbase generated them, and removes
 * generated ones `wanted` no longer lists (an environment dropped, or
 * deployScripts switched), so no script deploys a Worker nothing manages.
 * A script the project edited is kept, and `kept` is told about it.
 */
export function syncReleaseScripts(
  scripts: Record<string, string>,
  wanted: Readonly<Record<string, string>>,
  isGenerated: (name: string, current: string) => boolean,
  kept: (name: string, generated: string) => void,
): void {
  for (const [name, current] of Object.entries(scripts)) {
    if (!Object.hasOwn(wanted, name) && isGenerated(name, current)) {
      delete scripts[name];
    }
  }
  for (const [name, command] of Object.entries(wanted)) {
    const current = scripts[name];
    if (current === undefined || isGenerated(name, current)) {
      scripts[name] = command;
    } else if (current !== command) {
      kept(name, command);
    }
  }
}

/** Tells the project a release script it edited was kept over the generated one. */
export function warnKept(
  ctx: Ctx,
  workspace: string,
  name: string,
  generated: string,
): void {
  warn(
    ctx,
    MODULE_WARNING_CODE.EDIT_KEPT,
    `${workspace}/package.json: "${name}" is your own and was kept; anbase generates \`${generated}\` for it. Replace it by hand if the Worker's environments changed.`,
  );
}
