import { existsSync, realpathSync } from "node:fs";
import { join } from "node:path";
import { ExecError, type Manifest, type UpgradeExec } from "@anbase/scaffold";
import { CliError } from "../contract/cli-error";
import { CLI_ERROR_CODE } from "../contract/codes";
import { CLI_COMMAND } from "../contract/commands";
import { cliLine } from "../contract/spelling";
import { resolveMigrationUrlEnv } from "../modules/db/app-role-answers";
import { JOURNAL_PATH } from "../modules/db/migrations";
import { DB_MODULE_ID } from "../modules/db/worker";
import {
  DATABASE_URL_ENV,
  DB_DIR,
  DB_GENERATE_SCRIPT,
  DB_MIGRATE_SCRIPT,
} from "../modules/paths";
import { answeredHost, CONTAINER_PORTS, LOCALHOST } from "../modules/ports";
import type { EnvFile } from "./env-file";
import { portInUse } from "./ports";

const DOCKER = "docker";
const SERVICE = "postgres";
const WORKING_DIR_LABEL = "com.docker.compose.project.working_dir";
const SERVICE_LABEL = "com.docker.compose.service";
const LOOPBACK_HOSTS: readonly string[] = [LOCALHOST, "127.0.0.1", "[::1]"];
const DOCKER_INSTALL = "https://docs.docker.com/get-started/get-docker/";
const SETUP = cliLine(CLI_COMMAND.setup);

/** Where the project's own commands reach Postgres. */
export interface DatabaseTarget {
  readonly host: string;
  readonly port: number;
  /** On this machine, so setup may start it and migrate it. */
  readonly local: boolean;
}

function failure(message: string, hint: string): CliError {
  return new CliError({ code: CLI_ERROR_CODE.CHECK_FAILED, message, hint });
}

function target(url: string, name: string, ownHost: string): DatabaseTarget {
  if (!URL.canParse(url)) {
    throw failure(
      `${name} in .env is not a URL.`,
      `Fix it, then re-run ${SETUP}.`,
    );
  }
  const { hostname, port } = new URL(url);
  return {
    host: hostname,
    port: port === "" ? CONTAINER_PORTS.postgres : Number(port),
    local: hostname === ownHost || LOOPBACK_HOSTS.includes(hostname),
  };
}

/** The database migrations run against, read from .env; the first remote one wins, since setup must leave it alone. */
export function databaseTarget(
  manifest: Manifest,
  env: EnvFile,
): DatabaseTarget {
  const answers = manifest.modules[DB_MODULE_ID]?.answers ?? {};
  const names = [
    resolveMigrationUrlEnv(answers, DATABASE_URL_ENV),
    DATABASE_URL_ENV,
  ];
  const ownHost = answeredHost(manifest.modules.base?.answers ?? {});
  const targets = names.map((name) => target(env.get(name), name, ownHost));
  const remote = targets.find((found) => !found.local);
  const [migrated] = targets;
  if (remote !== undefined) return remote;
  if (migrated === undefined) throw new Error("no database URL to read");
  return migrated;
}

async function succeeds(
  exec: UpgradeExec,
  args: readonly string[],
): Promise<boolean> {
  try {
    await exec(DOCKER, args, { silent: true });
    return true;
  } catch {
    return false;
  }
}

async function checkDocker(exec: UpgradeExec): Promise<void> {
  if (!(await succeeds(exec, ["--version"]))) {
    throw failure(
      "Docker is not installed; it runs this project's Postgres.",
      `Install it from ${DOCKER_INSTALL}, then re-run ${SETUP}.`,
    );
  }
  if (!(await succeeds(exec, ["compose", "version"]))) {
    throw failure(
      "Docker has no compose command.",
      `Install Docker Compose from ${DOCKER_INSTALL}, then re-run ${SETUP}.`,
    );
  }
  if (!(await succeeds(exec, ["info"]))) {
    throw failure(
      "Docker is installed but not running.",
      `Start it, then re-run ${SETUP}.`,
    );
  }
}

function samePath(a: string, b: string): boolean {
  return existsSync(a) && realpathSync(a) === realpathSync(b);
}

/** Compose names a project after its directory, so the container's own directory is what tells two apart. */
async function ownPostgresAnswers(
  exec: UpgradeExec,
  cwd: string,
  port: number,
): Promise<boolean> {
  const { stdout } = await exec(
    DOCKER,
    [
      "ps",
      "--filter",
      `label=${SERVICE_LABEL}=${SERVICE}`,
      "--format",
      `{{.Ports}}\t{{.Label "${WORKING_DIR_LABEL}"}}`,
    ],
    { silent: true },
  );
  return stdout.split("\n").some((line) => {
    const [ports = "", workingDir = ""] = line.split("\t");
    return ports.includes(`:${port}->`) && samePath(workingDir.trim(), cwd);
  });
}

/** Docker answers, and the port is free or already answered by this project's own Postgres. */
export async function checkDatabase(
  exec: UpgradeExec,
  cwd: string,
  { port }: DatabaseTarget,
): Promise<void> {
  if (!existsSync(join(cwd, "node_modules"))) {
    throw failure(
      "The project's dependencies are not installed.",
      `Run bun install, then re-run ${SETUP}.`,
    );
  }
  await checkDocker(exec);
  if (!(await portInUse(port))) return;
  if (await ownPostgresAnswers(exec, cwd, port)) return;
  throw failure(
    `Port ${port}, which this project's Postgres uses, is taken.`,
    `Stop what uses it, or change the port in both compose.yaml and .env, then re-run ${SETUP}.`,
  );
}

async function step(what: string, run: () => Promise<unknown>): Promise<void> {
  try {
    await run();
  } catch (err) {
    if (!(err instanceof ExecError)) throw err;
    throw new CliError({
      code: CLI_ERROR_CODE.COMMAND_FAILED,
      message: `${what} failed: ${err.message}`,
      hint: `Fix what it reports above, then re-run ${SETUP}; what is done already is kept.`,
      cause: err,
    });
  }
}

/** Starts Postgres, writes the migrations the schema still needs and applies them. */
export async function prepareDatabase(
  exec: UpgradeExec,
  cwd: string,
  env: EnvFile,
): Promise<void> {
  // A variable already in the environment wins over .env in bun and compose,
  // so a DATABASE_URL exported for another project would be migrated instead.
  const unset = env.names();
  await step("Starting Postgres", () =>
    exec(DOCKER, ["compose", "up", "-d", "--wait", SERVICE], {
      cwd,
      unset,
    }),
  );
  const options = { cwd: join(cwd, DB_DIR), unset };
  await step("Generating migrations", () =>
    exec("bun", ["run", DB_GENERATE_SCRIPT], options),
  );
  if (!existsSync(join(cwd, JOURNAL_PATH))) return;
  await step("Running migrations", () =>
    exec("bun", ["run", DB_MIGRATE_SCRIPT], options),
  );
}
