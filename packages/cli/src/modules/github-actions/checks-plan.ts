import type { Answers } from "@anbase/scaffold";
import { AnswerError } from "../../answers";
import { LOCAL_REGISTRY, VERDACCIO_HOST } from "../anbase";
import { LINT_SCRIPT } from "../biome";
import { POSTGRES_IMAGE, postgresImage, resolveCredentials } from "../db";
import {
  resolveAppRole,
  resolveAppRolePassword,
  resolveAppRolePasswordEnv,
  resolveMigrationUrlEnv,
} from "../db/app-role-answers";
import { DATABASE_URL_ENV, DB_DIR } from "../paths";
import { CONTAINER_PORTS, LOCALHOST } from "../ports";
import { parsePostgresVersionAnswer } from "../terraform/contract";
import { ROOT_SCRIPTS } from "../turborepo";
import { ciEnv } from "./ci-env";
import {
  CHECK_SCRIPTS,
  type CheckScript,
  CREDENTIAL_SOURCE,
  DATABASE_CHECKS,
} from "./constants";
import { ACTIONLINT_PIN } from "./pins";
import type { CiChecks, CiDatabase } from "./plan-types";
import { label } from "./refs";
import type { ActionsSettings } from "./settings";
import { type SiblingAnswers, TERRAFORM_ID } from "./siblings";
import type { TerraformCi } from "./terraform-facts";

/** The local registry host a lockfile must not hold, when the project installs from it. */
export function localRegistry(
  siblings: SiblingAnswers,
  warnings: string[],
): string | undefined {
  if (siblings.anbase?.registry !== LOCAL_REGISTRY) return undefined;
  warnings.push(
    `${label("registry")} @anbase/* installs from the local Verdaccio, which a runner cannot reach, so CI stops at the registry check; switch with anbase upgrade anbase --answer anbase.registry=npm --apply and reinstall to rewrite bun.lock.`,
  );
  return VERDACCIO_HOST;
}

function availableChecks(siblings: SiblingAnswers): Set<string> {
  const available = new Set<string>();
  if (siblings.biome !== undefined) available.add(LINT_SCRIPT);
  if (siblings.turborepo !== undefined) {
    for (const script of Object.keys(ROOT_SCRIPTS)) available.add(script);
  }
  return available;
}

function checkScripts(
  settings: ActionsSettings,
  siblings: SiblingAnswers,
): CheckScript[] {
  const available = availableChecks(siblings);
  const wanted = settings.checks;
  if (wanted === undefined) {
    return CHECK_SCRIPTS.filter((script) => available.has(script));
  }
  const missing = wanted.filter((script) => !available.has(script));
  if (missing.length) {
    throw new AnswerError(
      `${label("checks")} lists ${missing.join(", ")}, which no applied module adds as a root script; apply biome (lint) or turborepo (typecheck, test, build), or drop them.`,
    );
  }
  return CHECK_SCRIPTS.filter((script) => wanted.includes(script));
}

/**
 * compose's image, at the Postgres major version terraform gives every
 * environment: CI runs one database, so it follows the bare value of
 * terraform.postgresVersion, not an <env>: override.
 */
function derivedImage(
  terraform: Answers | undefined,
  facts: TerraformCi | undefined,
): string {
  const recorded = terraform?.postgresVersion;
  if (recorded === undefined || facts === undefined) return POSTGRES_IMAGE;
  const versions = parsePostgresVersionAnswer(
    String(recorded),
    facts.contract.environments,
  );
  return postgresImage(versions.fallback);
}

function postgresUrl(user: string, password: string, database: string): string {
  return `postgres://${user}:${password}@${LOCALHOST}:${CONTAINER_PORTS.postgres}/${database}`;
}

function ciDatabase(
  settings: ActionsSettings,
  siblings: SiblingAnswers,
  facts: TerraformCi | undefined,
): CiDatabase | undefined {
  const db = siblings.db;
  if (db === undefined) return undefined;
  const credentials = resolveCredentials(db);
  const ownerUrl = postgresUrl(
    credentials.user,
    credentials.password,
    credentials.database,
  );
  const ownerUrlEnv = resolveMigrationUrlEnv(db, DATABASE_URL_ENV);
  const { role } = resolveAppRole(db, credentials.user);
  const env: Record<string, string> = { [ownerUrlEnv]: ownerUrl };
  let appRole: CiDatabase["appRole"];
  if (role !== "") {
    const passwordEnv = resolveAppRolePasswordEnv(db);
    const password = resolveAppRolePassword(db);
    env[passwordEnv] = password;
    env[DATABASE_URL_ENV] = postgresUrl(role, password, credentials.database);
    appRole = { role, passwordEnv };
  }
  return {
    image:
      settings.postgresImage ?? derivedImage(siblings[TERRAFORM_ID], facts),
    ...credentials,
    port: CONTAINER_PORTS.postgres,
    dir: DB_DIR,
    env,
    ownerUrlEnv,
    appRole,
  };
}

export function checks(
  settings: ActionsSettings,
  siblings: SiblingAnswers,
  facts: TerraformCi | undefined,
  warnings: string[],
): CiChecks {
  const scripts = checkScripts(settings, siblings);
  const database = ciDatabase(settings, siblings, facts);
  const runsLater = (script: CheckScript) =>
    database !== undefined && DATABASE_CHECKS.includes(script);
  const env = ciEnv(settings, siblings, database);
  warnings.push(...env.warnings);
  return {
    actionlint: settings.actionlint ? ACTIONLINT_PIN : undefined,
    before: scripts.filter((script) => !runsLater(script)),
    after: scripts.filter(runsLater),
    database,
    env: env.env,
  };
}
