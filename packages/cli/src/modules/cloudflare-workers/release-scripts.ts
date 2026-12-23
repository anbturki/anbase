import type { Ctx } from "@anbase/scaffold";
import { CLIENT_DIR } from "../paths";
import { type Ports, projectPorts } from "../ports";
import {
  answeredEnvironments,
  CLOUDFLARE_WORKERS_MODULE_ID,
  environmentArgs,
  generatedReleaseScripts,
  NO_PROVISION_FLAG,
  type ReleaseCommands,
  recordedEnvironments,
  releaseScripts,
  syncReleaseScripts,
  type WorkerSettings,
  warnKept,
} from "../workers";
import {
  CF_TYPEGEN_SCRIPT,
  DEFAULT_DEPLOY_SCRIPTS,
  DEPLOY_SCRIPT,
} from "../workers/scripts";
import type { CloudflareWorkersAnswers } from "./answers";
import { clientTypegen, DEFAULT_CLIENT_TYPES_PATH } from "./types-path";

const PREVIEW = "opennextjs-cloudflare build && opennextjs-cloudflare preview";

// `preview` hands unrecognised flags to `wrangler dev`
// (@opennextjs/cloudflare dist/cli/commands/utils/utils.js getWranglerArgs).
function localScripts(ports: Ports, typesPath: string): Record<string, string> {
  return {
    preview: `${PREVIEW} --port ${ports.preview}`,
    [CF_TYPEGEN_SCRIPT]: clientTypegen(typesPath),
  };
}
// What module 0.2.0 generated, before the preview port was explicit.
const PORTLESS_LOCAL_SCRIPTS: Record<string, string> = {
  preview: PREVIEW,
  [CF_TYPEGEN_SCRIPT]: clientTypegen(DEFAULT_CLIENT_TYPES_PATH),
};
const OPENNEXT_CLI = "opennextjs-cloudflare";

function openNext(
  command: string,
  environment: string | undefined,
  ...wranglerFlags: readonly string[]
): string {
  return [
    OPENNEXT_CLI,
    command,
    ...environmentArgs(environment),
    ...wranglerFlags,
  ].join(" ");
}

// deploy and upload hand flags they do not know to wrangler
// (@opennextjs/cloudflare dist/cli/index.js "unknown-options-as-args",
// commands/utils/utils.js getWranglerArgs); build runs no wrangler deploy.
// Every command takes --env and reads that environment's wrangler config
// (commands/utils/utils.js withWranglerOptions, readWranglerConfig), and
// deploy and upload pass it on to wrangler.
function buildThen(command: string, environment: string | undefined): string {
  return `${openNext("build", environment)} && ${openNext(command, environment, NO_PROVISION_FLAG)}`;
}

const DEPLOY_SCRIPTS: ReleaseCommands = {
  [DEPLOY_SCRIPT]: (environment) => buildThen("deploy", environment),
  upload: (environment) => buildThen("upload", environment),
};
// What module 0.3.0 generated, which let wrangler create missing resources.
const PROVISIONING_DEPLOY_SCRIPTS: Record<string, string> = {
  deploy: "opennextjs-cloudflare build && opennextjs-cloudflare deploy",
  upload: "opennextjs-cloudflare build && opennextjs-cloudflare upload",
};
// For projects whose Worker is owned by IaC: CI builds, something else uploads.
const BUILD_ONLY_SCRIPTS: ReleaseCommands = {
  "build:worker": (environment) => openNext("build", environment),
};
const RELEASE_SCRIPTS = [DEPLOY_SCRIPTS, BUILD_ONLY_SCRIPTS] as const;

function releaseScriptsFor(
  answers: CloudflareWorkersAnswers,
  settings: WorkerSettings,
): Record<string, string> {
  const deploy = answers.deployScripts ?? DEFAULT_DEPLOY_SCRIPTS;
  const release = deploy ? DEPLOY_SCRIPTS : BUILD_ONLY_SCRIPTS;
  return releaseScripts(
    release,
    settings.environments,
    settings.topLevelRelease,
  );
}

// 0.3.0's scripts and the bare commands count for every project: releases
// before environments existed generated them whatever the answers were.
function generatedScripts(environmentLists: readonly (readonly string[])[]) {
  const isRelease = generatedReleaseScripts(RELEASE_SCRIPTS, [
    [],
    ...environmentLists,
  ]);
  return (name: string, current: string): boolean =>
    current === PROVISIONING_DEPLOY_SCRIPTS[name] || isRelease(name, current);
}

// A cf-typegen still as generated for the recorded path follows a new one.
function followTypesPath(
  scripts: Record<string, string>,
  recordedTypes: string | undefined,
  typesPath: string,
): void {
  if (recordedTypes === undefined || recordedTypes === typesPath) return;
  if (scripts[CF_TYPEGEN_SCRIPT] !== clientTypegen(recordedTypes)) return;
  scripts[CF_TYPEGEN_SCRIPT] = clientTypegen(typesPath);
}

export interface ClientScriptsInput {
  readonly answers: CloudflareWorkersAnswers;
  readonly settings: WorkerSettings;
  readonly typesPath: string;
  readonly recordedTypes: string | undefined;
}

/** Adds the local scripts and keeps the release scripts in step with the answers. */
export async function syncClientScripts(
  ctx: Ctx,
  input: ClientScriptsInput,
): Promise<void> {
  const { answers, settings, typesPath, recordedTypes } = input;
  const local = localScripts(projectPorts(ctx), typesPath);
  const release = releaseScriptsFor(answers, settings);
  await ctx.patchPkg(CLIENT_DIR, (pkg) => {
    pkg.scripts ??= {};
    followTypesPath(pkg.scripts, recordedTypes, typesPath);
    for (const [name, command] of Object.entries(local)) {
      pkg.scripts[name] ??= command;
    }
    const generated = generatedScripts([
      recordedEnvironments(ctx, CLOUDFLARE_WORKERS_MODULE_ID),
      settings.environments,
    ]);
    syncReleaseScripts(pkg.scripts, release, generated, (name, command) =>
      warnKept(ctx, CLIENT_DIR, name, command),
    );
  });
}

/** Deletes every script still as this module generated it. */
export async function removeClientScripts(
  ctx: Ctx,
  answers: CloudflareWorkersAnswers,
  typesPath: string,
): Promise<void> {
  const local = [
    localScripts(projectPorts(ctx), typesPath),
    PORTLESS_LOCAL_SCRIPTS,
  ];
  const isGenerated = generatedScripts([answeredEnvironments(answers)]);
  await ctx.patchPkg(CLIENT_DIR, (pkg) => {
    if (!pkg.scripts) return;
    for (const [name, command] of Object.entries(pkg.scripts)) {
      const generated =
        local.some((scripts) => scripts[name] === command) ||
        isGenerated(name, command);
      if (generated) delete pkg.scripts[name];
    }
  });
}
