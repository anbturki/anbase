import type { Answers } from "@anbase/scaffold";
import { AnswerError } from "../../answers";
import { checks, localRegistry } from "./checks-plan";
import {
  ACCESS,
  CREDENTIAL_SOURCE,
  GITHUB_ACTIONS_MODULE_ID,
  JOB,
  JOB_KINDS,
  JOB_SCOPE_SEPARATOR,
  type JobKind,
  type TerraformAccess,
  WORKFLOW,
  WORKFLOW_KINDS,
  type WorkflowKind,
} from "./constants";
import { deploy, deployModules } from "./deploy-plan";
import type {
  CiCredential,
  CiDeploy,
  CiJob,
  CiPlan,
  CiTerraform,
} from "./plan-types";
import { checkScopes, environmentName, label, ref } from "./refs";
import { savedPlan } from "./saved-plan";
import {
  type ActionsSettings,
  jobValue,
  resolveActionsSettings,
  scopedValue,
} from "./settings";
import { type SiblingAnswers, TERRAFORM_ID } from "./siblings";
import {
  type TerraformBinary,
  type TerraformCi,
  type TerraformCredential,
  terraformCi,
} from "./terraform-facts";
import { satisfiesConstraint } from "./version-constraint";

export type * from "./plan-types";

/** What each workflow needs from the project, when it cannot be generated. */
const WORKFLOW_NEEDS: Readonly<Record<WorkflowKind, string>> = {
  ci: "nothing",
  [WORKFLOW.tfPlan]: "the terraform module with remote state",
  [WORKFLOW.tfApply]: "the terraform module with remote state",
  deploy: "backend-workers or cloudflare-workers with deploy scripts",
};

function terraformUsable(siblings: SiblingAnswers, appName: string) {
  const answers = siblings[TERRAFORM_ID];
  if (answers === undefined) return undefined;
  return terraformCi(appName, answers, siblings);
}

function selectWorkflows(
  settings: ActionsSettings,
  terraform: TerraformCi | undefined,
  deployable: boolean,
  warnings: string[],
): WorkflowKind[] {
  const remote = terraform !== undefined && terraform.unusable === undefined;
  if (terraform?.unusable !== undefined) warnings.push(terraform.unusable);
  const available: Record<WorkflowKind, boolean> = {
    ci: true,
    [WORKFLOW.tfPlan]: remote,
    [WORKFLOW.tfApply]: remote,
    deploy: deployable,
  };
  const wanted = settings.workflows;
  if (wanted === undefined) {
    return WORKFLOW_KINDS.filter((kind) => available[kind]);
  }
  for (const kind of wanted) {
    if (!available[kind]) {
      const needs = WORKFLOW_NEEDS[kind];
      throw new AnswerError(
        `${label("workflows")} lists ${kind}, which needs ${needs}.`,
      );
    }
  }
  return WORKFLOW_KINDS.filter((kind) => wanted.includes(kind));
}

const BINARY_VERSIONS: Readonly<
  Record<TerraformBinary, (settings: ActionsSettings) => string>
> = {
  terraform: (settings) => settings.terraformVersion,
  tofu: (settings) => settings.tofuVersion,
};

const VERSION_ANSWERS: Readonly<Record<TerraformBinary, string>> = {
  terraform: "terraformVersion",
  tofu: "tofuVersion",
};

/** The CLI version the workflows install, which must meet the roots' required_version. */
function cliVersion(settings: ActionsSettings, facts: TerraformCi): string {
  const version = BINARY_VERSIONS[facts.binary](settings);
  if (!satisfiesConstraint(version, facts.versionConstraint)) {
    const answer = VERSION_ANSWERS[facts.binary];
    throw new AnswerError(
      `${label(answer)} is ${version}, which terraform.terraformVersion (${facts.versionConstraint}) does not allow; set --answer ${GITHUB_ACTIONS_MODULE_ID}.${answer}=<version> to one it does.`,
    );
  }
  return version;
}

function resolveCredential(
  settings: ActionsSettings,
  credential: TerraformCredential,
  environment: string,
): CiCredential {
  const registrySecret =
    credential.host === undefined
      ? undefined
      : settings.registryTokenSecrets.get(credential.host);
  if (registrySecret !== undefined) {
    return {
      ...credential,
      ref: { name: registrySecret, source: CREDENTIAL_SOURCE.secret },
    };
  }
  return {
    ...credential,
    ref: ref(settings, credential.source, credential.secret, environment),
  };
}

function checkRegistryHosts(settings: ActionsSettings, facts: TerraformCi) {
  const named = [...settings.registryTokenSecrets.keys()];
  const unknown = named.filter((host) => !facts.registryHosts.includes(host));
  if (unknown.length) {
    throw new AnswerError(
      `${label("registryTokenSecrets")} names ${unknown.join(", ")}, which no terraform.providerSources entry uses (${facts.registryHosts.join(", ") || "none"}).`,
    );
  }
}

function terraform(
  settings: ActionsSettings,
  facts: TerraformCi,
  workflows: readonly WorkflowKind[],
): CiTerraform {
  const { contract } = facts;
  const roots = [
    ...contract.environments.map((name) => ({
      name,
      root: contract.rootPath(name),
    })),
    ...contract.extraRoots.map(({ name, path }) => ({ name, root: path })),
  ];
  const names = roots.map((root) => root.name);
  checkScopes("applyEnvironment", settings.applyEnvironment.own.keys(), names);
  checkScopes("applyReviewers", settings.applyReviewers.own.keys(), names);
  checkRegistryHosts(settings, facts);
  const credentials = (access: TerraformAccess, environment: string) =>
    facts
      .credentials(access, environment)
      .map((credential) =>
        resolveCredential(settings, credential, environment),
      );
  return {
    binary: facts.binary,
    version: cliVersion(settings, facts),
    facts,
    environments: roots.map(({ name: environment, root }) => ({
      name: environment,
      root,
      synced: settings.driftCheck ? facts.syncedOutputs(environment) : [],
      apply: {
        name: environmentName(settings.applyEnvironment, environment),
        reviewers: scopedValue(settings.applyReviewers, environment) ?? [],
      },
      credentials: {
        plan: credentials(ACCESS.plan, environment),
        apply: credentials(ACCESS.apply, environment),
      },
      planTokenKey: facts.planTokenKey(environment),
    })),
    branch: settings.applyBranch,
    savedPlan: savedPlan(settings, workflows),
    projectPath: settings.projectPath,
  };
}

function jobs(settings: ActionsSettings): Record<JobKind, CiJob> {
  const job = (kind: JobKind): CiJob => ({
    runner: jobValue(settings.runners, kind),
    timeout: jobValue(settings.timeouts, kind),
  });
  return {
    actionlint: job(JOB.actionlint),
    checks: job(JOB.checks),
    fmt: job(JOB.fmt),
    plan: job(JOB.plan),
    apply: job(JOB.apply),
    deploy: job(JOB.deploy),
  };
}

/** `deploy.<env>` job keys must name a deploy environment. */
function checkJobScopes(
  settings: ActionsSettings,
  deployPlan: CiDeploy | undefined,
): void {
  const prefix = `${JOB.deploy}${JOB_SCOPE_SEPARATOR}`;
  const known = deployPlan?.environments.map((environment) => environment.name);
  for (const [key, answers] of [
    ["jobRunners", settings.runners.byKey],
    ["jobTimeouts", settings.timeouts.byKey],
  ] as const) {
    const scoped = [...answers.keys()]
      .filter((name) => !JOB_KINDS.some((kind) => kind === name))
      .map((name) => name.slice(prefix.length));
    checkScopes(key, scoped, known ?? []);
  }
}

/** Pushes to the deploy branch already run ci through deploy. */
function ciPushBranches(
  settings: ActionsSettings,
  deployPlan: CiDeploy | undefined,
): readonly string[] {
  const deploysOnPush =
    deployPlan?.environments.some((environment) => environment.onPush) ?? false;
  if (!deploysOnPush) return settings.branches;
  return settings.branches.filter((branch) => branch !== deployPlan?.branch);
}

/** Every answer and sibling checked, before anything is written. Throws on an invalid one. */
export function ciPlan(
  appName: string,
  answers: Answers,
  siblings: SiblingAnswers,
): CiPlan {
  const settings = resolveActionsSettings(answers);
  const warnings: string[] = [];
  const terraformFacts = terraformUsable(siblings, appName);
  const modules = deployModules(appName, siblings, warnings);
  const workflows = selectWorkflows(
    settings,
    terraformFacts,
    modules.length > 0,
    warnings,
  );
  const usesTerraform =
    terraformFacts !== undefined &&
    (workflows.includes(WORKFLOW.tfPlan) ||
      workflows.includes(WORKFLOW.tfApply));
  const deployPlan = workflows.includes(WORKFLOW.deploy)
    ? deploy(settings, siblings, modules, terraformFacts, warnings)
    : undefined;
  checkJobScopes(settings, deployPlan);
  return {
    provider: settings.provider,
    settings,
    workflows,
    localRegistry: localRegistry(siblings, warnings),
    checks: checks(settings, siblings, terraformFacts, warnings),
    terraform: usesTerraform
      ? terraform(settings, terraformFacts, workflows)
      : undefined,
    deploy: deployPlan,
    jobs: jobs(settings),
    ciPushBranches: ciPushBranches(settings, deployPlan),
    warnings,
  };
}
