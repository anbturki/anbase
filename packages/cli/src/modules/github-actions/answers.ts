import type { AnswerSpecs } from "../../answers";
import { ACCOUNT_ID_KEY } from "../terraform/contract";
import { TEXT_RULES, type TextAnswer } from "./answer-rules";
import {
  APPLY_MODE,
  APPLY_MODES,
  type ApplyMode,
  CI_PROVIDERS,
  type CiProvider,
  DEPLOY_TARGETS,
  ENV_PLACEHOLDER,
  ENV_UPPER_PLACEHOLDER,
  JOB,
  JOB_KINDS,
  NONE,
} from "./constants";
import { OPENTOFU_RELEASE, TERRAFORM_RELEASE } from "./pins";

export interface GithubActionsAnswers extends Record<string, unknown> {
  provider?: CiProvider;
  workflows?: string;
  workflowPrefix?: string;
  workflowNames?: string;
  branches?: string;
  deployBranch?: string;
  applyBranch?: string;
  runner?: string;
  jobRunners?: string;
  bunVersion?: string;
  terraformVersion?: string;
  tofuVersion?: string;
  actionlint?: boolean;
  checks?: string;
  timeoutMinutes?: number;
  jobTimeouts?: string;
  applyMode?: ApplyMode;
  planRetentionDays?: number;
  postgresImage?: string;
  deployEnvironments?: string;
  deployOnPush?: string;
  deployGateVariable?: string;
  deployEnvironment?: string;
  applyEnvironment?: string;
  deployReviewers?: string;
  applyReviewers?: string;
  deployVariables?: string;
  deploySecrets?: string;
  migrate?: string | boolean;
  secretPrefix?: string;
  secretNames?: string;
  variableNames?: string;
  registryTokenSecrets?: string;
  setupScript?: string;
  ciEnv?: string;
  deployWorkerVars?: string;
  deployWorkerSecrets?: string;
  driftCheck?: boolean;
  planPaths?: string;
  projectPath?: string;
}

/** Empty text means "derive it" from the modules the project has. */
export const DERIVED = "";

/** The deploy environment of Workers that list no environments: it releases the top-level Workers. */
export const TOP_LEVEL_DEPLOY_ENVIRONMENT = "dev";

export const TIMEOUT_RANGE = { min: 1, max: 360 } as const;

// upload-artifact's retention-days: at least 1, at most 90 unless the
// repository raises it (actions/upload-artifact v7.0.1 action.yml).
export const RETENTION_RANGE = { min: 1, max: 90 } as const;

const DEFAULT_PROVIDER: CiProvider = "github";

export const GITHUB_ACTIONS_DEFAULTS = {
  provider: DEFAULT_PROVIDER,
  workflows: DERIVED,
  workflowPrefix: "",
  workflowNames: "",
  branches: "main",
  deployBranch: DERIVED,
  applyBranch: DERIVED,
  runner: "ubuntu-24.04",
  jobRunners: "",
  bunVersion: DERIVED,
  terraformVersion: TERRAFORM_RELEASE,
  tofuVersion: OPENTOFU_RELEASE,
  actionlint: true,
  checks: DERIVED,
  timeoutMinutes: 20,
  jobTimeouts: "",
  applyMode: APPLY_MODE.replan,
  planRetentionDays: 3,
  postgresImage: DERIVED,
  deployEnvironments: DERIVED,
  deployOnPush: DERIVED,
  deployGateVariable: `DEPLOY_${ENV_UPPER_PLACEHOLDER}_ENABLED`,
  deployEnvironment: ENV_PLACEHOLDER,
  applyEnvironment: `terraform-${ENV_PLACEHOLDER}`,
  deployReviewers: "",
  applyReviewers: "",
  deployVariables: DERIVED,
  deploySecrets: "",
  migrate: "true",
  secretPrefix: "",
  secretNames: "",
  variableNames: "",
  registryTokenSecrets: "",
  setupScript: DERIVED,
  ciEnv: "",
  deployWorkerVars: "",
  deployWorkerSecrets: "",
  driftCheck: false,
  planPaths: "",
  projectPath: "",
} as const satisfies Required<GithubActionsAnswers>;

export {
  PLAIN_VALUE,
  TEAM_PREFIX,
  TEXT_RULES,
  type TextAnswer,
  WORKER_VALUE_SOURCES,
  type WorkerValueSource,
} from "./answer-rules";

function text(key: TextAnswer, description: string) {
  return {
    kind: "text" as const,
    ...TEXT_RULES[key],
    description,
    default: GITHUB_ACTIONS_DEFAULTS[key],
  };
}

const D = GITHUB_ACTIONS_DEFAULTS;

export const githubActionsAnswerSpecs: AnswerSpecs = {
  provider: {
    kind: "choice",
    values: CI_PROVIDERS,
    description: `The CI provider the workflows are written for (default: ${D.provider}).`,
    default: D.provider,
  },
  workflows: text(
    "workflows",
    "The workflows to generate: ci (checks on every pull request), tf-plan (a read-only Terraform plan per environment), tf-apply (a manual apply behind a GitHub environment), deploy (the Workers deploy scripts per environment) (default: ci, plus tf-plan and tf-apply with terraform on remote state, plus deploy with a Workers module that has deploy scripts).",
  ),
  workflowPrefix: text(
    "workflowPrefix",
    "Prefix of every workflow's file and name, <prefix><workflow>.yml (default: none).",
  ),
  workflowNames: text(
    "workflowNames",
    "A file name and workflow name per workflow, overriding <prefix><workflow>, e.g. ci:checks,deploy:release (default: none).",
  ),
  branches: text(
    "branches",
    `Branches whose pushes run CI (default: ${D.branches}).`,
  ),
  deployBranch: text(
    "deployBranch",
    "The branch pushes deploy from, and the only one deploy jobs and environments accept (default: the first of branches).",
  ),
  applyBranch: text(
    "applyBranch",
    "The only branch Terraform applies from, and the one apply environments accept (default: the first of branches).",
  ),
  runner: text(
    "runner",
    `The runs-on label of every job (default: ${D.runner}).`,
  ),
  jobRunners: text(
    "jobRunners",
    `runs-on per job, overriding runner, e.g. apply:self-hosted,${JOB.deploy}.prd:ubuntu-24.04-arm (default: none).`,
  ),
  bunVersion: text(
    "bunVersion",
    "The Bun version CI installs (default: the packageManager in package.json, which base pins).",
  ),
  terraformVersion: text(
    "terraformVersion",
    `The Terraform version tf-plan and tf-apply install when terraform.terraformBinary is terraform; it must meet terraform.terraformVersion (default: ${D.terraformVersion}).`,
  ),
  tofuVersion: text(
    "tofuVersion",
    `The OpenTofu version tf-plan and tf-apply install when terraform.terraformBinary is tofu; it must meet terraform.terraformVersion (default: ${D.tofuVersion}).`,
  ),
  actionlint: {
    kind: "boolean",
    description: `Add a job that lints the workflows with actionlint, checksum-verified (default: ${D.actionlint}).`,
    default: D.actionlint,
  },
  checks: text(
    "checks",
    "The root scripts the ci workflow runs, in the order lint, typecheck, test, build; each must exist (default: lint with biome, typecheck, test and build with turborepo).",
  ),
  applyMode: {
    kind: "choice",
    values: APPLY_MODES,
    description: `How tf-apply applies: ${APPLY_MODE.replan} (it plans and applies in one job once the apply environment is approved) or ${APPLY_MODE.saved} (it applies the encrypted plan a tf-plan run on applyBranch saved for that commit, so what reviewers read is what runs) (default: ${D.applyMode}).`,
    default: D.applyMode,
  },
  planRetentionDays: {
    kind: "integer",
    min: RETENTION_RANGE.min,
    max: RETENTION_RANGE.max,
    description: `With applyMode ${APPLY_MODE.saved}, how many days a saved plan stays downloadable (default: ${D.planRetentionDays}).`,
    default: D.planRetentionDays,
  },
  timeoutMinutes: {
    kind: "integer",
    min: TIMEOUT_RANGE.min,
    max: TIMEOUT_RANGE.max,
    description: `timeout-minutes of every job (default: ${D.timeoutMinutes}).`,
    default: D.timeoutMinutes,
  },
  jobTimeouts: text(
    "jobTimeouts",
    `timeout-minutes per job, overriding timeoutMinutes, e.g. actionlint:5,${JOB.deploy}:30,${JOB.deploy}.prd:45; jobs ${JOB_KINDS.join(", ")} (default: none).`,
  ),
  postgresImage: text(
    "postgresImage",
    "The Postgres service image ci migrates and tests against, with db (default: what compose runs, at terraform.postgresVersion when terraform is applied).",
  ),
  deployEnvironments: text(
    "deployEnvironments",
    `The environments the deploy workflow releases, one job each (default: the backend-workers and cloudflare-workers environments, else ${TOP_LEVEL_DEPLOY_ENVIRONMENT} releasing the top-level Workers).`,
  ),
  deployOnPush: text(
    "deployOnPush",
    `The deploy environments a push to deployBranch releases; the rest deploy from workflow_dispatch only (default: the first deploy environment; ${NONE} for none).`,
  ),
  deployGateVariable: text(
    "deployGateVariable",
    `A repository variable that must be true before an environment deploys, ${ENV_UPPER_PLACEHOLDER} being the environment in capitals; <env>:<NAME> or <env>:${NONE} overrides one environment (default: ${D.deployGateVariable}; empty for no gate).`,
  ),
  deployEnvironment: text(
    "deployEnvironment",
    `The GitHub environment each deploy job runs in; <env>:<name> overrides one (default: ${D.deployEnvironment}).`,
  ),
  applyEnvironment: text(
    "applyEnvironment",
    `The GitHub environment each tf-apply run waits on; <env>:<name> overrides one (default: ${D.applyEnvironment}).`,
  ),
  deployReviewers: text(
    "deployReviewers",
    "Reviewers (a login or team:<slug>) the setup script makes required reviewers of every deploy environment, <env>:<reviewer> for one; GitHub takes at most 6, and a private repository needs GitHub Enterprise for them (default: none).",
  ),
  applyReviewers: text(
    "applyReviewers",
    "Reviewers (a login or team:<slug>) the setup script makes required reviewers of every apply environment, <env>:<reviewer> for one; GitHub takes at most 6, and a private repository needs GitHub Enterprise for them (default: none).",
  ),
  deployVariables: text(
    "deployVariables",
    `Variables the deploy steps read from their GitHub environment, scoped to an environment, an app (${DEPLOY_TARGETS.join(", ")}) or both (default: client:NEXT_PUBLIC_API_URL with cloudflare-workers).`,
  ),
  deploySecrets: text(
    "deploySecrets",
    "Secrets the deploy steps read from their GitHub environment, scoped like deployVariables (default: none).",
  ),
  migrate: text(
    "migrate",
    `With db, migrate each environment's database before it deploys, as the owner, from the environment's migration URL secret; <env>:false skips one (default: ${D.migrate}).`,
  ),
  secretPrefix: text(
    "secretPrefix",
    "Prefix of every other secret's name, for a repository several projects share (default: none).",
  ),
  secretNames: text(
    "secretNames",
    "A name per secret, overriding <secretPrefix><default name>, e.g. NEON_API_KEY:NEON_TOKEN, or <env>:<default>:<name> for one environment's jobs (default: none).",
  ),
  registryTokenSecrets: text(
    "registryTokenSecrets",
    "The secret holding the token for a provider registry terraform.providerSources points at, e.g. registry.example.com:REGISTRY_TOKEN (default: TF_TOKEN_<host> in capitals, periods as _ and hyphens as __).",
  ),
  variableNames: text(
    "variableNames",
    `A name per variable the workflows read, e.g. ${ACCOUNT_ID_KEY}:CF_ACCOUNT, or <env>:<default>:<name> for one environment, which setup-ci then sets in that environment (default: none).`,
  ),
  ciEnv: text(
    "ciEnv",
    "Environment variables ci's checks job sets, <NAME>:<value>, e.g. PAGE_CURSOR_KEY:<test key> for a variable the project's tests read; values are written into the workflow, so give test values, never secrets. audit's cursor key gets a fixed test key unless named here (default: none).",
  ),
  deployWorkerVars: text(
    "deployWorkerVars",
    "Worker variables each deploy sets with wrangler's --var, since a deploy deletes the vars wrangler.jsonc does not hold: NAME reads the GitHub variable NAME; =output:<output> has setup-ci copy that Terraform output of the environment's root into it; =var:<VARIABLE> reads another variable; =key:<KEY> has setup-ci read the keys-dir file; =value:<value> writes the value into the workflow. Scoped like deployVariables (default: none).",
  ),
  deployWorkerSecrets: text(
    "deployWorkerSecrets",
    "Worker secrets each deploy uploads with wrangler's --secrets-file, from the deploy environment's GitHub secret of that name; =output:<output> or =key:<KEY> tells setup-ci where its value is. Scoped like deploySecrets (default: none).",
  ),
  driftCheck: {
    kind: "boolean",
    description: `Each tf-plan job also checks that the Hyperdrive ids and bucket names its root outputs are the ones db and storage record, failing until bin/sync-answers has recorded them (default: ${D.driftCheck}).`,
    default: D.driftCheck,
  },
  planPaths: text(
    "planPaths",
    "More path filters that run tf-plan, e.g. apps/*/wrangler.jsonc for a root that reads it (default: none).",
  ),
  projectPath: text(
    "projectPath",
    "The project's directory from its git repository's root, e.g. app, when the project is not the repository root: every step runs from it and every path filter starts with it, and the workflows written here are copied to the repository root's .github/workflows (where GitHub runs them) by a sync-workflows script next to the setup script, which ci runs with --check (default: none, the project is the repository root).",
  ),
  setupScript: text(
    "setupScript",
    "The script that creates the CI environments and sets the secrets and variables (default: the provider's own, .github/bin/setup-ci for github).",
  ),
};
