import { existsSync } from "node:fs";
import { join } from "node:path";
import {
  type Manifest,
  prompts,
  readManifest,
  type UpgradeExec,
} from "@anbase/scaffold";
import { colors } from "../colors";
import type { CliNextStep } from "../contract/cli-error";
import type { CommandIo, CommandOutcome } from "../contract/command-outcome";
import { CLI_COMMAND } from "../contract/commands";
import { nextStepIn } from "../contract/next-step";
import { cliLine } from "../contract/spelling";
import { BACKEND_MODULE_ID } from "../modules/backend/module-id";
import { DB_MODULE_ID } from "../modules/db/worker";
import { answeredHost, resolvePorts } from "../modules/ports";
import { TURBOREPO_MODULE_ID } from "../modules/turborepo";
import { execFor, notAProjectFailure } from "../results/json-io";
import {
  DATABASE_STATUS,
  type DatabaseStatus,
  type SetupAddress,
  type SetupData,
} from "../results/setup";
import type { HttpFetch } from "../setup/credentials";
import {
  checkDatabase,
  type DatabaseTarget,
  databaseTarget,
  prepareDatabase,
} from "../setup/database";
import { ENV_EXAMPLE_FILE, ENV_FILE, EnvFile } from "../setup/env-file";
import { committableEnv } from "../setup/ignored";
import { isApplied } from "../setup/inputs";
import { portInUse } from "../setup/ports";
import { shellEnvironment } from "../setup/shell-env";
import {
  collectValues,
  GROUP_STATUS,
  type GroupResult,
  parseSet,
} from "../setup/values";

const CLIENT_MODULE_ID = "client";
const COMPOSE_MODULE_ID = "compose";
const START = "bun run dev";

export interface SetupOptions {
  cwd: string;
  /** Raw `--set NAME=value` pairs. */
  set: readonly string[];
  skipChecks: boolean;
  /** Test seam: runs docker and the project's scripts. */
  exec?: UpgradeExec;
  /** Test seam: reaches the credentials' providers. */
  http?: HttpFetch;
  /** Test seam: the variables values and secrets are read from. */
  environment?: Readonly<Record<string, string | undefined>>;
}

interface LocalApp extends SetupAddress {
  readonly port: number;
}

function localApps(manifest: Manifest): LocalApp[] {
  const answers = manifest.modules.base?.answers ?? {};
  const host = answeredHost(answers);
  const ports = resolvePorts(answers);
  const app = (name: string, port: number): LocalApp => {
    return { name, port, url: `http://${host}:${port}` };
  };
  const apps: LocalApp[] = [];
  if (isApplied(manifest, CLIENT_MODULE_ID)) {
    apps.push(app("Web app", ports.web));
  }
  if (isApplied(manifest, BACKEND_MODULE_ID)) apps.push(app("API", ports.api));
  return apps;
}

async function takenPorts(apps: readonly LocalApp[]): Promise<string[]> {
  const warnings: string[] = [];
  for (const { name, port } of apps) {
    if (!(await portInUse(port))) continue;
    warnings.push(
      `Port ${port}, for the ${name}, is in use: if that is not this project already running, stop it before ${START}.`,
    );
  }
  return warnings;
}

/** Null when the project runs no Postgres of its own. */
function ownDatabase(manifest: Manifest, env: EnvFile): DatabaseTarget | null {
  const runs =
    isApplied(manifest, DB_MODULE_ID) && isApplied(manifest, COMPOSE_MODULE_ID);
  return runs ? databaseTarget(manifest, env) : null;
}

function hasEnv(cwd: string): boolean {
  return [ENV_EXAMPLE_FILE, ENV_FILE].some((file) =>
    existsSync(join(cwd, file)),
  );
}

function nextSteps(manifest: Manifest, cwd: string): CliNextStep[] {
  if (!isApplied(manifest, TURBOREPO_MODULE_ID)) return [];
  return [nextStepIn(cwd, { command: START, when: "to start the project" })];
}

const GROUP_LINES: Readonly<
  Record<GroupResult["status"], (group: GroupResult) => string>
> = {
  [GROUP_STATUS.set]: ({ title, checked }) =>
    `${title}: set${checked ? " and checked" : ", not checked"}`,
  [GROUP_STATUS.kept]: ({ title }) => `${title}: already in ${ENV_FILE}`,
  [GROUP_STATUS.skipped]: ({ title }) => `${title}: skipped`,
};

function envLine(env: NonNullable<SetupData["env"]>): string {
  if (env.created) return `${ENV_FILE}: created`;
  const names = [...new Set([...env.added, ...env.filled])];
  if (!names.length) return `${ENV_FILE}: nothing was missing`;
  return `${ENV_FILE}: filled in ${names.join(", ")}`;
}

function printDone(data: SetupData): void {
  const lines = data.env === undefined ? [] : [envLine(data.env)];
  lines.push(...data.optional.map((group) => GROUP_LINES[group.status](group)));
  if (data.database === DATABASE_STATUS.ready) {
    lines.push("Postgres: running, migrations applied");
  }
  // drizzle-kit leaves its last line open.
  if (data.database === DATABASE_STATUS.ready) console.log();
  for (const line of lines) console.log(`${colors.green("ok")}  ${line}`);
  for (const warning of data.warnings) {
    console.log(`${colors.yellow("warn")} ${warning}`);
  }
  const [next] = data.next;
  if (next === undefined) {
    prompts.outro(colors.green("Done."));
    return;
  }
  const addresses = data.addresses.map(({ name, url }) => `  ${name}: ${url}`);
  prompts.outro(
    [
      `${colors.green("Done.")} Start it with ${colors.cyan(next.command)}, then open:`,
      ...addresses,
    ].join("\n"),
  );
}

export async function runSetup(
  opts: SetupOptions,
  io: CommandIo,
): Promise<CommandOutcome<Partial<SetupData>>> {
  const flags = parseSet(opts.set);
  const { cwd } = opts;
  const manifest = await readManifest(cwd);
  if (!manifest) throw notAProjectFailure(io, cwd);
  if (!io.json) prompts.intro(cliLine(CLI_COMMAND.setup));

  const exec = execFor(io, opts.exec);
  const env = hasEnv(cwd) ? new EnvFile(cwd) : undefined;
  const database = env === undefined ? null : ownDatabase(manifest, env);
  if (database?.local) await checkDatabase(exec, cwd, database);
  const apps = localApps(manifest);
  const warnings = await takenPorts(apps);

  let optional: readonly GroupResult[] = [];
  if (env !== undefined) {
    const collected = await collectValues(
      manifest,
      env,
      {
        flags,
        environment: shellEnvironment(opts.environment ?? process.env, [
          cwd,
          process.cwd(),
        ]),
        skipChecks: opts.skipChecks,
        http: opts.http ?? fetch,
      },
      cwd,
    );
    optional = collected.groups;
    warnings.push(...collected.warnings);
    env.save();
    warnings.push(...(await committableEnv(exec, cwd)));
  }

  let status: DatabaseStatus | undefined;
  if (database?.local && env !== undefined) {
    await prepareDatabase(exec, cwd, env);
    status = DATABASE_STATUS.ready;
  } else if (database) {
    status = DATABASE_STATUS.leftAlone;
    warnings.push(
      `${ENV_FILE} points at a database on ${database.host}, not on this machine, so it was not migrated.`,
    );
  }

  const data: SetupData = {
    app: manifest.appName,
    env: env && {
      path: ENV_FILE,
      created: env.created,
      added: env.created ? [] : env.added,
      filled: env.filled,
    },
    optional,
    database: status,
    warnings,
    addresses: apps.map(({ name, url }) => ({ name, url })),
    next: nextSteps(manifest, cwd),
  };
  if (!io.json) printDone(data);
  return { data };
}
