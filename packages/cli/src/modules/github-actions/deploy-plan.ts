import type { Answers } from "@anbase/scaffold";
import { AnswerError } from "../../answers";
import { resolveMigrationUrlEnv } from "../db/app-role-answers";
import {
  API_URL_ENV,
  BACKEND_DIR,
  CLIENT_DIR,
  DATABASE_URL_ENV,
  DB_DIR,
} from "../paths";
import { optionalBoolean, resolveWorkerSettings } from "../workers/answers";
import {
  BACKEND_WORKERS_MODULE_ID,
  CLOUDFLARE_WORKERS_MODULE_ID,
} from "../workers/module-id";
import {
  DEFAULT_DEPLOY_SCRIPTS,
  DEPLOY_SCRIPT,
  environmentScriptName,
} from "../workers/scripts";
import {
  BACKEND_WORKERS_TARGET,
  CLOUDFLARE_WORKERS_TARGET,
} from "../workers/targets";
import { TOP_LEVEL_DEPLOY_ENVIRONMENT } from "./answers";
import {
  DEPLOY_TARGET,
  DEPLOY_TARGETS,
  type DeployTarget,
  ENV_UPPER_PLACEHOLDER,
  JOB,
} from "./constants";
import type {
  CiDeploy,
  CiDeployEnvironment,
  CiDeployTarget,
  CiMigration,
  CiRef,
} from "./plan-types";
import {
  checkScopes,
  environmentName,
  label,
  secretRef,
  variableRef,
} from "./refs";
import {
  type ActionsSettings,
  jobValue,
  type ScopedName,
  scopedValue,
} from "./settings";
import type { SiblingAnswers } from "./siblings";
import {
  ACCOUNT_ID_KEY,
  DEPLOY_TOKEN_KEY,
  type TerraformCi,
} from "./terraform-facts";
import { workerSecrets, workerVars } from "./worker-runtime";

// wrangler reads these (developers.cloudflare.com/workers/wrangler/system-environment-variables/).
const WRANGLER_TOKEN_ENV = "CLOUDFLARE_API_TOKEN";
const WRANGLER_ACCOUNT_ENV = "CLOUDFLARE_ACCOUNT_ID";

/** The Workers app each deploy target is, and the module that owns it. */
const DEPLOY_APPS = {
  backend: {
    moduleId: BACKEND_WORKERS_MODULE_ID,
    workers: BACKEND_WORKERS_TARGET,
    dir: BACKEND_DIR,
  },
  client: {
    moduleId: CLOUDFLARE_WORKERS_MODULE_ID,
    workers: CLOUDFLARE_WORKERS_TARGET,
    dir: CLIENT_DIR,
  },
} as const satisfies Readonly<Record<DeployTarget, unknown>>;

/** next build inlines this, so the client's deploy needs it by default. */
const DERIVED_VARIABLES: readonly ScopedName[] = [
  { environment: undefined, target: DEPLOY_TARGET.client, name: API_URL_ENV },
];

export interface DeployModule {
  readonly target: DeployTarget;
  readonly dir: string;
  readonly moduleId: string;
  readonly environments: readonly string[];
  readonly topLevelRelease: boolean;
}

function deployScripts(moduleId: string, answers: Answers): boolean {
  return (
    optionalBoolean(`${moduleId}: deployScripts`, answers.deployScripts) ??
    DEFAULT_DEPLOY_SCRIPTS
  );
}

export function deployModules(
  appName: string,
  siblings: SiblingAnswers,
  warnings: string[],
): DeployModule[] {
  const modules: DeployModule[] = [];
  for (const target of DEPLOY_TARGETS) {
    const app = DEPLOY_APPS[target];
    const answers = siblings[app.moduleId];
    if (answers === undefined) continue;
    if (!deployScripts(app.moduleId, answers)) {
      warnings.push(
        `${label("deploy")} ${app.moduleId}.deployScripts is false, so its Worker is left to whatever deploys it outside these workflows.`,
      );
      continue;
    }
    const worker = resolveWorkerSettings(app.workers, appName, answers);
    modules.push({
      target,
      dir: app.dir,
      moduleId: app.moduleId,
      environments: worker.environments,
      topLevelRelease: worker.topLevelRelease,
    });
  }
  return modules;
}

function gate(
  settings: ActionsSettings,
  environment: string,
): CiRef | undefined {
  const template = scopedValue(settings.deployGate, environment);
  if (template === undefined || template === null) return undefined;
  const upper = environment.toUpperCase().replaceAll("-", "_");
  return variableRef(
    settings,
    template.replaceAll(ENV_UPPER_PLACEHOLDER, upper),
  );
}

function deployScript(module: DeployModule, environment: string): string {
  if (module.environments.includes(environment)) {
    return environmentScriptName(DEPLOY_SCRIPT, environment);
  }
  const releasesTopLevel =
    !module.environments.length || module.topLevelRelease;
  if (!releasesTopLevel) {
    throw new AnswerError(
      `${label("deployEnvironments")} lists ${environment}, which is not one of ${module.moduleId}.environments (${module.environments.join(", ")}); add it there, or deploy only those.`,
    );
  }
  return DEPLOY_SCRIPT;
}

function deployEnvironmentNames(
  settings: ActionsSettings,
  modules: readonly DeployModule[],
): readonly string[] {
  if (settings.deployEnvironments !== undefined) {
    return settings.deployEnvironments;
  }
  const listed = [...new Set(modules.flatMap((module) => module.environments))];
  return listed.length ? listed : [TOP_LEVEL_DEPLOY_ENVIRONMENT];
}

// A derived environment releases only the Workers modules that list it, so
// modules with different environments never make the default refuse. A
// module with no environments has one Worker, released by the first job.
function releasedIn(
  settings: ActionsSettings,
  modules: readonly DeployModule[],
  names: readonly string[],
  environment: string,
): readonly DeployModule[] {
  if (settings.deployEnvironments !== undefined) return modules;
  return modules.filter((module) => {
    if (module.environments.length) {
      return module.environments.includes(environment);
    }
    return environment === names[0];
  });
}

function checkOneTopLevel(environments: readonly CiDeployEnvironment[]): void {
  const dirs = new Set(
    environments.flatMap((environment) =>
      environment.targets.map((target) => target.dir),
    ),
  );
  for (const dir of dirs) {
    const topLevel = environments.filter((environment) =>
      environment.targets.some(
        (target) => target.dir === dir && target.script === DEPLOY_SCRIPT,
      ),
    );
    if (topLevel.length > 1) {
      throw new AnswerError(
        `${label("deployEnvironments")} ${topLevel.map((environment) => environment.name).join(" and ")} would all deploy ${dir}'s top-level Worker; give that Workers module environments, or deploy one of them.`,
      );
    }
  }
}

function onPushEnvironments(
  settings: ActionsSettings,
  names: readonly string[],
): readonly string[] {
  const onPush = settings.deployOnPush ?? names.slice(0, 1);
  checkScopes("deployOnPush", onPush, names);
  return onPush;
}

function migration(
  settings: ActionsSettings,
  db: Answers | undefined,
  environment: string,
): CiMigration | undefined {
  const migrate = scopedValue(settings.migrate, environment) ?? true;
  if (!migrate || db === undefined) return undefined;
  const env = resolveMigrationUrlEnv(db, DATABASE_URL_ENV);
  return { dir: DB_DIR, secret: secretRef(settings, env, environment), env };
}

function applies(
  scoped: ScopedName,
  environment: string,
  target: DeployTarget,
): boolean {
  const environmentMatches =
    scoped.environment === undefined || scoped.environment === environment;
  const targetMatches = scoped.target === undefined || scoped.target === target;
  return environmentMatches && targetMatches;
}

function namesFor(
  names: readonly ScopedName[],
  environment: string,
  target: DeployTarget,
): string[] {
  return names
    .filter((scoped) => applies(scoped, environment, target))
    .map((scoped) => scoped.name);
}

function checkNameScopes(
  key: string,
  names: readonly ScopedName[],
  environments: readonly string[],
): void {
  const named = names.flatMap((scoped) =>
    scoped.environment === undefined ? [] : [scoped.environment],
  );
  checkScopes(key, named, environments);
}

function deployTarget(
  settings: ActionsSettings,
  terraform: TerraformCi | undefined,
  variables: readonly ScopedName[],
  module: DeployModule,
  environment: string,
): CiDeployTarget {
  return {
    workerVars: workerVars(settings, terraform, environment, module.target),
    workerSecrets: workerSecrets(
      settings,
      terraform,
      environment,
      module.target,
    ),
    target: module.target,
    dir: module.dir,
    script: deployScript(module, environment),
    variables: namesFor(variables, environment, module.target).map((name) =>
      variableRef(settings, name, environment),
    ),
    secrets: namesFor(settings.deploySecrets, environment, module.target).map(
      (name) => secretRef(settings, name, environment),
    ),
  };
}

function checkEnvironmentScopes(
  settings: ActionsSettings,
  variables: readonly ScopedName[],
  names: readonly string[],
): void {
  checkScopes("deployGateVariable", settings.deployGate.own.keys(), names);
  checkScopes(
    "deployEnvironment",
    settings.deployEnvironment.own.keys(),
    names,
  );
  checkScopes("deployReviewers", settings.deployReviewers.own.keys(), names);
  checkScopes("migrate", settings.migrate.own.keys(), names);
  checkNameScopes("deployVariables", variables, names);
  checkNameScopes("deploySecrets", settings.deploySecrets, names);
  checkNameScopes("deployWorkerVars", settings.deployWorkerVars, names);
  checkNameScopes("deployWorkerSecrets", settings.deployWorkerSecrets, names);
}

/**
 * The token an environment deploys with: terraform's `deploy:<env>` token,
 * else its shared one. With terraform recording tokens that include no deploy
 * token, the shared name stays and the owner sets that secret by hand.
 */
function deployToken(
  settings: ActionsSettings,
  terraform: TerraformCi | undefined,
  environment: string,
  warnings: string[],
) {
  const issued = terraform?.deployTokenKey(environment);
  if (terraform !== undefined && issued === undefined) {
    warnings.push(
      `${label("deploy")} terraform issues no deploy token for ${environment} (terraform.tokens), so ${DEPLOY_TOKEN_KEY} is not in the keys dir; set that secret yourself, or add deploy or deploy:${environment} to terraform.tokens.`,
    );
  }
  const key = issued ?? DEPLOY_TOKEN_KEY;
  return { token: secretRef(settings, key, environment), tokenKey: key };
}

export function deploy(
  settings: ActionsSettings,
  siblings: SiblingAnswers,
  modules: readonly DeployModule[],
  terraform: TerraformCi | undefined,
  warnings: string[],
): CiDeploy {
  const names = deployEnvironmentNames(settings, modules);
  const onPush = onPushEnvironments(settings, names);
  const variables = settings.deployVariables ?? DERIVED_VARIABLES;
  checkEnvironmentScopes(settings, variables, names);
  const environments = names.map((name) => ({
    name,
    ...deployToken(settings, terraform, name, warnings),
    environment: {
      name: environmentName(settings.deployEnvironment, name),
      reviewers: scopedValue(settings.deployReviewers, name) ?? [],
    },
    gate: gate(settings, name),
    accountId: variableRef(settings, ACCOUNT_ID_KEY, name),
    migration: migration(settings, siblings.db, name),
    onPush: onPush.includes(name),
    job: {
      runner: jobValue(settings.runners, JOB.deploy, name),
      timeout: jobValue(settings.timeouts, JOB.deploy, name),
    },
    targets: releasedIn(settings, modules, names, name).map((module) =>
      deployTarget(settings, terraform, variables, module, name),
    ),
  }));
  checkOneTopLevel(environments);
  return {
    environments,
    branch: settings.deployBranch,
    tokenEnv: WRANGLER_TOKEN_ENV,
    accountIdEnv: WRANGLER_ACCOUNT_ENV,
  };
}
