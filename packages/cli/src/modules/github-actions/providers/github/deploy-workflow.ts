import { DB_MIGRATE_SCRIPT } from "../../../db";
import { JOB, WORKFLOW } from "../../constants";
import type {
  CiDeploy,
  CiDeployEnvironment,
  CiDeployTarget,
  CiMigration,
  CiPlan,
  CiRef,
} from "../../plan";
import {
  environmentJobId,
  INPUT_KEY,
  installSteps,
  job,
  NO_PERMISSIONS,
  READ_CONTENTS,
  reference,
  repositoryPath,
  workflowDefaults,
  workflowPath,
} from "./steps";
import { deployRun, workerEnv } from "./worker-runtime-steps";
import { map, type YamlMap, yamlDocument } from "./yaml";

// The job that calls the ci workflow is named after it.
const CI_JOB = WORKFLOW.ci;

function refEnv(
  entries: readonly (readonly [string, CiRef])[],
): Record<string, string> {
  const env: Record<string, string> = {};
  for (const [name, ref] of entries) env[name] = reference(ref);
  return env;
}

function migrateStep(
  plan: CiPlan,
  environment: CiDeployEnvironment,
  migration: CiMigration,
): YamlMap {
  return map(
    {
      name: `Migrate the ${environment.name} database`,
      "working-directory": repositoryPath(
        plan.settings.projectPath,
        migration.dir,
      ),
      env: map({ [migration.env]: reference(migration.secret) }),
      run: `if [[ -z "\${${migration.env}:-}" ]]; then
  echo "::error::${migration.secret.name} is not set in the ${environment.environment.name} environment"
  exit 1
fi
bun run ${DB_MIGRATE_SCRIPT}
`,
    },
    { lead: "As the owner, before the Workers that need the new schema." },
  );
}

function named(refs: readonly CiRef[]): (readonly [string, CiRef])[] {
  return refs.map((ref) => [ref.name, ref]);
}

function deployStep(
  plan: CiPlan,
  deploy: CiDeploy,
  environment: CiDeployEnvironment,
  target: CiDeployTarget,
): YamlMap {
  return map({
    name: `Deploy ${target.dir}`,
    "working-directory": repositoryPath(plan.settings.projectPath, target.dir),
    env: map({
      ...refEnv([
        [deploy.tokenEnv, environment.token],
        [deploy.accountIdEnv, environment.accountId],
        ...named(target.variables),
        ...named(target.secrets),
      ]),
      ...workerEnv(target),
    }),
    run: deployRun(target),
  });
}

// A job naming an environment GitHub does not have creates it with no
// rules, so the branch is checked here too, not only by the environment.
function condition(deploy: CiDeploy, environment: CiDeployEnvironment): string {
  const branch = `github.ref == 'refs/heads/${deploy.branch}'`;
  const dispatched = `(github.event_name == 'workflow_dispatch' && inputs.${INPUT_KEY} == '${environment.name}')`;
  const triggers = environment.onPush
    ? `(github.event_name == 'push' || ${dispatched})`
    : dispatched;
  const conditions = [branch, triggers];
  if (environment.gate !== undefined) {
    conditions.unshift(`vars.${environment.gate.name} == 'true'`);
  }
  return conditions.join(" && ");
}

function deployJob(
  plan: CiPlan,
  deploy: CiDeploy,
  environment: CiDeployEnvironment,
): YamlMap {
  const steps = installSteps(plan);
  if (environment.migration !== undefined) {
    steps.push(migrateStep(plan, environment, environment.migration));
  }
  for (const target of environment.targets) {
    steps.push(deployStep(plan, deploy, environment, target));
  }
  const name = plan.settings.fileNames.deploy;
  return job(
    environment.job,
    {
      needs: plan.workflows.includes(WORKFLOW.ci) ? CI_JOB : undefined,
      if: condition(deploy, environment),
    },
    {
      environment: environment.environment.name,
      concurrency: map({
        group: `${name}-${environment.name}`,
        "cancel-in-progress": false,
      }),
      steps,
    },
  );
}

function ciJob(plan: CiPlan): YamlMap | undefined {
  if (!plan.workflows.includes(WORKFLOW.ci)) return undefined;
  return map({
    uses: `./${workflowPath(plan, WORKFLOW.ci)}`,
    permissions: READ_CONTENTS,
  });
}

export function deployWorkflow(plan: CiPlan, deploy: CiDeploy): string {
  const name = plan.settings.fileNames.deploy;
  const names = deploy.environments.map((environment) => environment.name);
  const pushes = deploy.environments.some((environment) => environment.onPush);
  const push = pushes ? map({ branches: [deploy.branch] }) : undefined;
  const jobs: Record<string, YamlMap | undefined> = { [CI_JOB]: ciJob(plan) };
  for (const environment of deploy.environments) {
    const id = environmentJobId(JOB.deploy, environment.name);
    jobs[id] = deployJob(plan, deploy, environment);
  }
  return yamlDocument(
    map(
      {
        name,
        on: map({
          push,
          workflow_dispatch: map({
            inputs: map({
              [INPUT_KEY]: map({
                description: "Environment to deploy",
                type: "choice",
                options: names,
                required: true,
              }),
            }),
          }),
        }),
        permissions: NO_PERMISSIONS,
        defaults: workflowDefaults(plan),
        jobs: map(jobs, { spaced: true }),
      },
      { spaced: true },
    ),
  );
}
