import { ENVIRONMENTS_FORMAT, ENVIRONMENTS_PATTERN } from "../workers/name";
import {
  CHECK_SCRIPTS,
  DEPLOY_TARGETS,
  ENV_PLACEHOLDER,
  ENV_UPPER_PLACEHOLDER,
  JOB,
  JOB_KINDS,
  NONE,
  WORKFLOW_KINDS,
} from "./constants";
import {
  anchored,
  BRANCH,
  ENVIRONMENT,
  JOB_KEY,
  list,
  NAME,
  NAME_FORMAT,
  optionalList,
  RELATIVE_PATH,
  RELATIVE_PATH_FORMAT,
  RUNNER,
  TARGET,
} from "./patterns";

const FILE_STEM = "[a-z0-9][a-z0-9._-]*";
/** A value written into a workflow as it is: no quote, space, comma, $ or brace, so it can reach no expression or shell. */
export const PLAIN_VALUE = "[A-Za-z0-9._~:/@%+=?&#-]*";
/** A Terraform output name. */
const OUTPUT_NAME = "[a-z_][a-z0-9_]*";
/** Where setup-ci reads a Worker variable or secret from, or the value itself. */
export const WORKER_VALUE_SOURCES = ["output", "var", "key", "value"] as const;
export type WorkerValueSource = (typeof WORKER_VALUE_SOURCES)[number];
const PATH_GLOB = "!?[A-Za-z0-9._*/-]+";
/** A reviewer the CI provider resolves: a user login or a team slug. */
const REVIEWER = "[A-Za-z0-9][A-Za-z0-9_.-]*";
export const TEAM_PREFIX = "team";
const REGISTRY_HOST = "[a-z0-9]+(?:[.-][a-z0-9]+)*";
const WORKFLOW = `(?:${WORKFLOW_KINDS.join("|")})`;
const CHECK = `(?:${CHECK_SCRIPTS.join("|")})`;
// Not "." or "..", which GitHub reads as a path segment.
const GITHUB_ENVIRONMENT = "(?!\\.{1,2}(?:,|$))[A-Za-z0-9._-]+";
const GITHUB_ENVIRONMENT_PART = "[A-Za-z0-9._-]*";
const escapeBraces = (text: string) => text.replace(/[{}]/g, "\\$&");
const ENV_TEMPLATE = `${GITHUB_ENVIRONMENT_PART}${escapeBraces(ENV_PLACEHOLDER)}${GITHUB_ENVIRONMENT_PART}`;
const GATE_TEMPLATE = `[A-Z_]?[A-Z0-9_]*${escapeBraces(ENV_UPPER_PLACEHOLDER)}[A-Z0-9_]*`;
const SCOPE = `(?:${ENVIRONMENT}(?:\\.${TARGET})?)`;
const SCOPED_NAME = `(?:${SCOPE}:)?${NAME}`;
const PER_ENVIRONMENT_NOTE =
  "a bare value for every environment, plus <env>:<value> for one";
const SCOPE_NOTE = `each NAME, <env>:NAME, <target>:NAME or <env>.<target>:NAME, target one of ${DEPLOY_TARGETS.join(", ")}`;
const IMAGE =
  "[a-z0-9][a-z0-9._/-]*(?::[A-Za-z0-9._-]+)?(?:@sha256:[0-9a-f]{64})?";
const ENVIRONMENT_NAME_RULE = {
  pattern: anchored(
    list(`(?:${ENV_TEMPLATE}|${ENVIRONMENT}:${GITHUB_ENVIRONMENT})`),
  ),
  format: `${PER_ENVIRONMENT_NOTE}: the bare value a GitHub environment name holding ${ENV_PLACEHOLDER}, each <env>:<name> (letters, digits, . _ -)`,
} as const;
const REVIEWERS_RULE = {
  pattern: optionalList(`(?:${ENVIRONMENT}:)?(?:${TEAM_PREFIX}:)?${REVIEWER}`),
  format: `empty or a comma-separated list of reviewers, each a login or ${TEAM_PREFIX}:<slug>, bare (every environment) or <env>:<reviewer>`,
} as const;
const BOOLEAN = "(?:true|false)";
const BRANCH_RULE = {
  pattern: new RegExp(`^(?:${BRANCH})?$`),
  format: "empty (the first of branches) or a branch name",
} as const;
const RENAMES_RULE = {
  pattern: optionalList(`(?:${ENVIRONMENT}:)?${NAME}:${NAME}`),
  format: `empty or a comma-separated list of <default name>:<name>, or <env>:<default name>:<name> for one environment, each ${NAME_FORMAT}`,
} as const;

/** The pattern and message of each text answer, which both --answer and a recorded answer are checked against. */
export const TEXT_RULES = {
  workflows: {
    pattern: optionalList(WORKFLOW),
    format: `empty (the workflows the project's modules need) or a comma-separated list of ${WORKFLOW_KINDS.join(", ")}`,
  },
  workflowPrefix: {
    pattern: new RegExp(`^(?:${FILE_STEM})?$`),
    format:
      "empty or lowercase letters, digits, . _ - starting with a letter or digit",
  },
  workflowNames: {
    pattern: optionalList(`${WORKFLOW}:${FILE_STEM}`),
    format: `empty or a comma-separated list of <workflow>:<file name>, workflow one of ${WORKFLOW_KINDS.join(", ")}`,
  },
  branches: {
    pattern: anchored(list(BRANCH)),
    format:
      "a comma-separated list of at least one branch name (letters, digits, . _ - /)",
  },
  deployBranch: BRANCH_RULE,
  applyBranch: BRANCH_RULE,
  runner: {
    pattern: anchored(RUNNER),
    format: "a runner label: letters, digits, . _ -",
  },
  jobRunners: {
    pattern: optionalList(`${JOB_KEY}:${RUNNER}`),
    format: `empty or a comma-separated list of <job>:<label> or ${JOB.deploy}.<env>:<label>, job one of ${JOB_KINDS.join(", ")}`,
  },
  bunVersion: {
    pattern: /^(?:\d+\.\d+\.\d+)?$/,
    format:
      "empty (the packageManager in package.json) or a version such as 1.4.2",
  },
  terraformVersion: {
    pattern: /^\d+\.\d+\.\d+$/,
    format: "an exact Terraform version such as 1.16.4",
  },
  tofuVersion: {
    pattern: /^\d+\.\d+\.\d+$/,
    format: "an exact OpenTofu version such as 1.12.6",
  },
  checks: {
    pattern: new RegExp(`^(?:${NONE}|${list(CHECK)})?$`),
    format: `empty (the root scripts the project's modules add), ${NONE}, or a comma-separated list of ${CHECK_SCRIPTS.join(", ")}`,
  },
  jobTimeouts: {
    pattern: optionalList(`${JOB_KEY}:[0-9]{1,3}`),
    format: `empty or a comma-separated list of <job>:<minutes> or ${JOB.deploy}.<env>:<minutes>, job one of ${JOB_KINDS.join(", ")}`,
  },
  postgresImage: {
    pattern: new RegExp(`^(?:${IMAGE})?$`),
    format:
      "empty (compose's image, at terraform.postgresVersion when terraform is applied) or a container image reference such as postgres:17-alpine",
  },
  deployEnvironments: {
    pattern: ENVIRONMENTS_PATTERN,
    format: `empty (the Workers modules' environments) or ${ENVIRONMENTS_FORMAT}`,
  },
  deployOnPush: {
    pattern: new RegExp(`^(?:${NONE}|${list(ENVIRONMENT)})?$`),
    format: `empty (the first deploy environment), ${NONE}, or a comma-separated list of deploy environments`,
  },
  deployGateVariable: {
    pattern: optionalList(
      `(?:${GATE_TEMPLATE}|${ENVIRONMENT}:(?:${NONE}|${NAME}))`,
    ),
    format: `empty (no gate) or ${PER_ENVIRONMENT_NOTE}: the bare value a variable name holding ${ENV_UPPER_PLACEHOLDER}, e.g. DEPLOY_${ENV_UPPER_PLACEHOLDER}_ENABLED, each <env>:<NAME> or <env>:${NONE}`,
  },
  deployEnvironment: ENVIRONMENT_NAME_RULE,
  applyEnvironment: ENVIRONMENT_NAME_RULE,
  deployReviewers: REVIEWERS_RULE,
  applyReviewers: REVIEWERS_RULE,
  deployVariables: {
    pattern: new RegExp(`^(?:${NONE}|${list(SCOPED_NAME)})?$`),
    format: `empty (derived), ${NONE}, or a comma-separated list, ${SCOPE_NOTE}; NAME is ${NAME_FORMAT}`,
  },
  deploySecrets: {
    pattern: optionalList(SCOPED_NAME),
    format: `empty or a comma-separated list, ${SCOPE_NOTE}; NAME is ${NAME_FORMAT}`,
  },
  secretPrefix: {
    pattern: new RegExp(`^(?:${NAME})?$`),
    format: `empty or ${NAME_FORMAT}`,
  },
  secretNames: RENAMES_RULE,
  variableNames: RENAMES_RULE,
  registryTokenSecrets: {
    pattern: optionalList(`${REGISTRY_HOST}:${NAME}`),
    format: `empty or a comma-separated list of <registry host>:<secret name>, each name ${NAME_FORMAT}`,
  },
  ciEnv: {
    pattern: optionalList(`${NAME}:${PLAIN_VALUE}`),
    format: `empty or a comma-separated list of <NAME>:<value>, NAME ${NAME_FORMAT}, value letters, digits and . _ ~ : / @ % + = ? & # -`,
  },
  deployWorkerVars: {
    pattern: optionalList(
      `${SCOPED_NAME}(?:=(?:output:${OUTPUT_NAME}|var:${NAME}|key:${NAME}|value:${PLAIN_VALUE}))?`,
    ),
    format: `empty or a comma-separated list, ${SCOPE_NOTE}, each optionally =output:<terraform output>, =var:<VARIABLE>, =key:<KEY> or =value:<value>`,
  },
  deployWorkerSecrets: {
    pattern: optionalList(
      `${SCOPED_NAME}(?:=(?:output:${OUTPUT_NAME}|key:${NAME}))?`,
    ),
    format: `empty or a comma-separated list, ${SCOPE_NOTE}, each optionally =output:<terraform output> or =key:<KEY>`,
  },
  planPaths: {
    pattern: optionalList(PATH_GLOB),
    format:
      "empty or a comma-separated list of path filters (letters, digits, . _ * / -, ! to exclude)",
  },
  projectPath: {
    pattern: new RegExp(`^(?:${RELATIVE_PATH})?$`),
    format: `empty (the project is the repository root) or ${RELATIVE_PATH_FORMAT}`,
  },
  setupScript: {
    pattern: new RegExp(`^(?:${RELATIVE_PATH})?$`),
    format: `empty (the CI provider's own) or ${RELATIVE_PATH_FORMAT}`,
  },
  migrate: {
    pattern: new RegExp(`^${list(`(?:${ENVIRONMENT}:)?${BOOLEAN}`)}$`),
    format: "true or false, plus <env>:true or <env>:false for one environment",
  },
} as const satisfies Readonly<
  Record<string, { readonly pattern: RegExp; readonly format: string }>
>;

export type TextAnswer = keyof typeof TEXT_RULES;
