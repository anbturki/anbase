import { ROOT_ENV_FROM_MEMBER } from "../paths";
import type { Ports } from "../ports";
import {
  environmentArgs,
  generatedReleaseScripts,
  NO_PROVISION_FLAG,
  type ReleaseCommands,
  releaseScripts,
  WRANGLER_PACKAGE,
} from "../workers";
import {
  CF_TYPEGEN_SCRIPT,
  DEPLOY_SCRIPT,
  WRANGLER_TYPES_COMMAND,
} from "../workers/scripts";
import {
  type BuildOutput,
  buildOutdirFor,
  SHARED_BUILD_OUTPUT,
} from "./build-outdir";
import type { BackendWorkerPlan } from "./plan";

// An explicit --env-file stops wrangler reading .dev.vars
// (wrangler-dist/cli.js getVarsForDev), so the Worker sees the same root
// .env the Bun entry runs on, and loadEnv's required values are present.
export function localScripts(ports: Ports): Record<string, string> {
  return {
    "dev:worker": `wrangler dev --port ${ports.apiPreview} --env-file ${ROOT_ENV_FROM_MEMBER}`,
    [CF_TYPEGEN_SCRIPT]: WRANGLER_TYPES_COMMAND,
  };
}

function wrangler(
  command: readonly string[],
  environment: string | undefined,
): string {
  return [
    WRANGLER_PACKAGE,
    ...command,
    ...environmentArgs(environment),
    NO_PROVISION_FLAG,
  ].join(" ");
}

// `--env <e>` deploys and uploads <name>-<e> with that environment's
// bindings (wrangler-dist/cli.js normalizeAndValidateEnvironment, appendEnvName).
const DEPLOY_SCRIPTS: ReleaseCommands = {
  [DEPLOY_SCRIPT]: (environment) => wrangler(["deploy"], environment),
  upload: (environment) => wrangler(["versions", "upload"], environment),
};
// `--dry-run --outdir` writes the bundle without deploying
// (developers.cloudflare.com/workers/wrangler/commands/workers/).
function buildOnlyScripts(output: BuildOutput): ReleaseCommands {
  return {
    "build:worker": (environment) =>
      wrangler(
        [
          "deploy",
          "--dry-run",
          "--outdir",
          buildOutdirFor(output, environment),
        ],
        environment,
      ),
  };
}

export function releaseScriptsFor(
  plan: BackendWorkerPlan,
): Record<string, string> {
  const commands = plan.deployScripts
    ? DEPLOY_SCRIPTS
    : buildOnlyScripts(plan.buildOutput);
  const { environments, topLevelRelease } = plan.settings;
  return releaseScripts(commands, environments, topLevelRelease);
}

// The bare commands count for every project: releases before environments
// existed generated them whatever the answers were. So do 0.2.0's
// environment builds, which all wrote to one directory.
export function generatedRelease(
  environmentLists: readonly (readonly string[])[],
  outputs: readonly BuildOutput[],
) {
  const commandSets = [
    DEPLOY_SCRIPTS,
    ...[SHARED_BUILD_OUTPUT, ...outputs].map(buildOnlyScripts),
  ];
  return generatedReleaseScripts(commandSets, [[], ...environmentLists]);
}
