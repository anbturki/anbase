import {
  ACCESS,
  CREDENTIAL_DELIVERY,
  JOB,
  type TerraformAccess,
  WORKFLOW,
} from "../../constants";
import type {
  CiCredential,
  CiPlan,
  CiTerraform,
  CiTerraformEnvironment,
} from "../../plan";
import { DRIFT_PATH, driftStep } from "./drift-steps";
import {
  loadPlanSteps,
  PLAN_RUN_INPUT,
  SAVED_PLAN_PERMISSIONS,
  savedPlanStep,
  savePlanSteps,
} from "./saved-plan-steps";
import {
  checkout,
  environmentJobId,
  expression,
  INPUT_KEY,
  job,
  NO_PERMISSIONS,
  PLAN_FILE,
  projectFilter,
  READ_CONTENTS,
  reference,
  setupTerraformCli,
  workflowDefaults,
  workflowPath,
} from "./steps";
import { map, type YamlMap, yamlDocument } from "./yaml";

const ROOT_ENV = "TF_ROOT";
const KEYS_DIR = "keys";

// Terraform and OpenTofu read these to run without prompts
// (developer.hashicorp.com/terraform/cli/config/environment-variables).
const AUTOMATION_ENV = map({ TF_IN_AUTOMATION: "true", TF_INPUT: "false" });

function tf(terraform: CiTerraform, args: string): string {
  const script = terraform.facts.contract.scriptPath("tf");
  return `bash ${script} -chdir="$${ROOT_ENV}" ${args}`;
}

function withDelivery(
  credentials: readonly CiCredential[],
  delivery: CiCredential["delivery"],
): readonly CiCredential[] {
  return credentials.filter((credential) => credential.delivery === delivery);
}

function credentialEnv(credentials: readonly CiCredential[]): YamlMap {
  const env: Record<string, string> = {};
  for (const credential of credentials) {
    env[credential.name] = reference(credential.ref);
  }
  return map(env);
}

function names(credentials: readonly CiCredential[]): string {
  return credentials.map((credential) => credential.name).join(" ");
}

function planTokenLines(
  terraform: CiTerraform,
  environment: CiTerraformEnvironment,
): string {
  const key = environment.planTokenKey;
  if (key === undefined) return "";
  const { contract } = terraform.facts;
  const file = `$${contract.keysDirVariable}/.${contract.keysPrefix}${key}`;
  return `if [[ -r "${file}" ]]; then
  echo "${contract.tokenFileVariable}=${file}" >>"$GITHUB_ENV"
fi
`;
}

// The runner context is not available in a job's env, so the step exports
// the keys dir for itself and for the steps after it.
function keysDirLines(terraform: CiTerraform): string {
  const variable = terraform.facts.contract.keysDirVariable;
  return `${variable}="$RUNNER_TEMP/${KEYS_DIR}"
export ${variable}
echo "${variable}=$${variable}" >>"$GITHUB_ENV"
`;
}

const CREDENTIAL_STEP_NAMES: Readonly<Record<TerraformAccess, string>> = {
  plan: "Write read-only credentials",
  apply: "Write credentials",
};

/** Writes the key-file credentials through bin/ci-keys: required ones fail when empty, optional ones are written only when set. */
function credentialsStep(
  terraform: CiTerraform,
  environment: CiTerraformEnvironment,
  access: TerraformAccess,
): YamlMap | undefined {
  const keys = withDelivery(
    environment.credentials[access],
    CREDENTIAL_DELIVERY.key,
  );
  if (!keys.length) return undefined;
  const required = keys.filter((credential) => credential.required);
  const optional = keys.filter((credential) => !credential.required);
  const tokenFile =
    access === ACCESS.plan ? planTokenLines(terraform, environment) : "";
  const ciKeys = terraform.facts.contract.scriptPath("ciKeys");
  return map(
    {
      name: CREDENTIAL_STEP_NAMES[access],
      env: credentialEnv(keys),
      run: `${keysDirLines(terraform)}required=(${names(required)})
optional=()
for name in ${names(optional)}; do
  if [[ -n "\${!name:-}" ]]; then
    optional+=("$name")
  fi
done
bash ${ciKeys} "\${required[@]}" "\${optional[@]}"
${tokenFile}`,
    },
    {
      lead: "bin/ci-keys writes each value where bin/tf reads it; a token a root declares that no secret holds makes bin/tf name its file.",
    },
  );
}

function deliveredEnv(
  environment: CiTerraformEnvironment,
  access: TerraformAccess,
): YamlMap | undefined {
  const env = withDelivery(
    environment.credentials[access],
    CREDENTIAL_DELIVERY.env,
  );
  return env.length ? credentialEnv(env) : undefined;
}

function tfStep(
  environment: CiTerraformEnvironment,
  access: TerraformAccess,
  fields: Readonly<Record<string, string>>,
  lead?: string,
): YamlMap {
  return map({ ...fields, env: deliveredEnv(environment, access) }, { lead });
}

function summaryStep(
  terraform: CiTerraform,
  environment: CiTerraformEnvironment,
  access: TerraformAccess,
): YamlMap {
  return tfStep(environment, access, {
    name: "Summarize",
    run: `shown="$(${tf(terraform, `show -no-color ${PLAN_FILE}`)})"
{
  echo "### $${ROOT_ENV}: $(grep -E '^(Plan:|No changes\\.)' <<<"$shown" || echo 'see the log')"
  echo '\`\`\`'
  printf '%s\\n' "$shown"
  echo '\`\`\`'
} >>"$GITHUB_STEP_SUMMARY"
`,
  });
}

function terraformSteps(
  terraform: CiTerraform,
  environment: CiTerraformEnvironment,
  access: TerraformAccess,
  rest: readonly YamlMap[],
  afterSetup: readonly YamlMap[] = [],
): YamlMap[] {
  const steps = [
    checkout(),
    setupTerraformCli(terraform.binary, terraform.version),
    ...afterSetup,
  ];
  const credentials = credentialsStep(terraform, environment, access);
  if (credentials !== undefined) steps.push(credentials);
  steps.push(
    tfStep(environment, access, { run: tf(terraform, "init -no-color") }),
    ...rest,
  );
  return steps;
}

function fmtJob(plan: CiPlan, terraform: CiTerraform): YamlMap {
  return job(
    plan.jobs.fmt,
    {},
    {
      steps: [
        checkout(),
        setupTerraformCli(terraform.binary, terraform.version),
        map({
          run: `${terraform.binary} fmt -check -recursive -diff ${terraform.facts.contract.dir}`,
        }),
      ],
    },
  );
}

function detailedPlan(terraform: CiTerraform): string {
  return `set +e
${tf(terraform, PLAN_COMMAND)}
code=$?
set -e
case "$code" in
  0 | 2) ;;
  *) exit "$code" ;;
esac
`;
}

const PLAN_COMMAND = `plan -lock=false -detailed-exitcode -no-color -out=${PLAN_FILE}`;

function planSteps(
  terraform: CiTerraform,
  environment: CiTerraformEnvironment,
): YamlMap[] {
  const saved = terraform.savedPlan;
  const drift = driftStep(terraform, environment, ROOT_ENV);
  const checks = drift === undefined ? [] : [drift];
  if (saved === undefined) {
    return [
      tfStep(
        environment,
        ACCESS.plan,
        { name: "Plan", run: detailedPlan(terraform) },
        "The read-only state keys cannot write the lock, so the plan runs without it.",
      ),
      summaryStep(terraform, environment, ACCESS.plan),
      ...checks,
    ];
  }
  return [
    savedPlanStep(
      tf(terraform, PLAN_COMMAND),
      deliveredEnv(environment, ACCESS.plan),
    ),
    summaryStep(terraform, environment, ACCESS.plan),
    ...savePlanSteps(terraform, saved, environment, ROOT_ENV),
    ...checks,
  ];
}

/** One plan job per environment, each with that environment's own read-only credentials. */
function planJob(
  plan: CiPlan,
  terraform: CiTerraform,
  environment: CiTerraformEnvironment,
): YamlMap {
  return job(
    plan.jobs.plan,
    { name: `${JOB.plan} ${environment.name}`, needs: JOB.fmt },
    {
      env: map({ [ROOT_ENV]: environment.root }),
      steps: terraformSteps(terraform, environment, ACCESS.plan, [
        tfStep(environment, ACCESS.plan, {
          run: tf(terraform, "validate -no-color"),
        }),
        ...planSteps(terraform, environment),
      ]),
    },
  );
}

// The workflow files sit at the repository root, where GitHub reads them;
// every other filter names a path inside the project.
function planPaths(plan: CiPlan, terraform: CiTerraform): string[] {
  const inProject = (path: string) =>
    projectFilter(plan.settings.projectPath, path);
  const paths = [
    inProject(`${terraform.facts.contract.dir}/**`),
    workflowPath(plan, WORKFLOW.tfPlan),
  ];
  if (plan.workflows.includes(WORKFLOW.tfApply)) {
    paths.push(workflowPath(plan, WORKFLOW.tfApply));
  }
  const checksDrift = terraform.environments.some(
    (environment) => environment.synced.length > 0,
  );
  if (checksDrift) paths.push(inProject(DRIFT_PATH));
  paths.push(...plan.settings.planPaths.map(inProject));
  return paths;
}

export function tfPlanWorkflow(plan: CiPlan, terraform: CiTerraform): string {
  const name = plan.settings.fileNames[WORKFLOW.tfPlan];
  const paths = planPaths(plan, terraform);
  const jobs: Record<string, YamlMap> = { [JOB.fmt]: fmtJob(plan, terraform) };
  for (const environment of terraform.environments) {
    jobs[environmentJobId(JOB.plan, environment.name)] = planJob(
      plan,
      terraform,
      environment,
    );
  }
  return yamlDocument(
    map(
      {
        name,
        on: map({
          pull_request: map({ paths }),
          push: map({ branches: [terraform.branch], paths }),
          workflow_dispatch: null,
        }),
        permissions: NO_PERMISSIONS,
        concurrency: map({
          group: `${name}-${expression("github.ref")}`,
          "cancel-in-progress": true,
        }),
        env: AUTOMATION_ENV,
        defaults: workflowDefaults(plan),
        jobs: map(jobs, { spaced: true }),
      },
      { spaced: true },
    ),
  );
}

function applyStep(
  environment: CiTerraformEnvironment,
  terraform: CiTerraform,
) {
  return tfStep(environment, ACCESS.apply, {
    name: "Apply",
    run: tf(terraform, `apply -no-color ${PLAN_FILE}`),
  });
}

function replanSteps(
  terraform: CiTerraform,
  environment: CiTerraformEnvironment,
): YamlMap[] {
  return terraformSteps(terraform, environment, ACCESS.apply, [
    tfStep(environment, ACCESS.apply, {
      name: "Plan",
      run: tf(terraform, `plan -no-color -out=${PLAN_FILE}`),
    }),
    summaryStep(terraform, environment, ACCESS.apply),
    applyStep(environment, terraform),
  ]);
}

// Terraform refuses a saved plan whose state changed since it was made
// ("Saved plan is stale"), so an apply never runs on top of another.
function savedSteps(
  plan: CiPlan,
  terraform: CiTerraform,
  environment: CiTerraformEnvironment,
  saved: NonNullable<CiTerraform["savedPlan"]>,
): YamlMap[] {
  const { check, load } = loadPlanSteps({
    plan,
    terraform,
    environment,
    saved,
    rootEnv: ROOT_ENV,
  });
  const steps = terraformSteps(
    terraform,
    environment,
    ACCESS.apply,
    [
      summaryStep(terraform, environment, ACCESS.apply),
      applyStep(environment, terraform),
    ],
    load,
  );
  return [check, ...steps];
}

/** One job per environment, so each waits on its own protected environment. */
function applyJob(
  plan: CiPlan,
  terraform: CiTerraform,
  environment: CiTerraformEnvironment,
): YamlMap {
  const saved = terraform.savedPlan;
  return job(
    plan.jobs.apply,
    {
      if: `github.ref == 'refs/heads/${terraform.branch}' && inputs.${INPUT_KEY} == '${environment.name}'`,
      environment: environment.apply.name,
    },
    {
      permissions: saved === undefined ? READ_CONTENTS : SAVED_PLAN_PERMISSIONS,
      env: map({ [ROOT_ENV]: environment.root }),
      steps:
        saved === undefined
          ? replanSteps(terraform, environment)
          : savedSteps(plan, terraform, environment, saved),
    },
  );
}

function planRunInput(terraform: CiTerraform): YamlMap | undefined {
  if (terraform.savedPlan === undefined) return undefined;
  return map({
    description: `${WORKFLOW.tfPlan} run on ${terraform.branch} whose saved plan to apply`,
    type: "string",
    required: true,
  });
}

function runName(name: string, terraform: CiTerraform): string {
  const base = `${name} ${expression(`inputs.${INPUT_KEY}`)}`;
  if (terraform.savedPlan === undefined) return base;
  return `${base} from run ${expression(`inputs.${PLAN_RUN_INPUT}`)}`;
}

export function tfApplyWorkflow(plan: CiPlan, terraform: CiTerraform): string {
  const name = plan.settings.fileNames[WORKFLOW.tfApply];
  const jobs: Record<string, YamlMap> = {};
  for (const environment of terraform.environments) {
    jobs[environmentJobId(JOB.apply, environment.name)] = applyJob(
      plan,
      terraform,
      environment,
    );
  }
  return yamlDocument(
    map(
      {
        name,
        "run-name": runName(name, terraform),
        on: map({
          workflow_dispatch: map({
            inputs: map({
              [INPUT_KEY]: map({
                description: "Terraform root to apply",
                type: "choice",
                options: terraform.environments.map(
                  (environment) => environment.name,
                ),
                required: true,
              }),
              [PLAN_RUN_INPUT]: planRunInput(terraform),
            }),
          }),
        }),
        permissions: NO_PERMISSIONS,
        concurrency: map({
          group: `${name}-${expression(`inputs.${INPUT_KEY}`)}`,
          "cancel-in-progress": false,
        }),
        env: AUTOMATION_ENV,
        defaults: workflowDefaults(plan),
        jobs: map(jobs, { spaced: true }),
      },
      { spaced: true },
    ),
  );
}
