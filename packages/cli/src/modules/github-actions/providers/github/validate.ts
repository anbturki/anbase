import { AnswerError } from "../../../../answers";
import { TEAM_PREFIX } from "../../answers";
import { GITHUB_ACTIONS_MODULE_ID, SCOPE_SEPARATOR } from "../../constants";
import { anchored, NAME, SEGMENT } from "../../patterns";
import type { CiPlan, CiProtectedEnvironment, CiRef } from "../../plan";
import { WORKFLOWS_DIR, workflowPath } from "./steps";

// GitHub: secret and variable names are letters, digits and underscores, do
// not start with a digit, and must not start with GITHUB_
// (docs.github.com/en/actions/reference/secrets-reference).
const RESERVED_PREFIX = "GITHUB_";
const SECRET_NAME = anchored(NAME);

// An environment takes at most six required reviewers (REST: create or
// update an environment, `reviewers`).
export const MAX_REVIEWERS = 6;

// GitHub logins: letters, digits and single inner hyphens, at most 39.
const LOGIN = /^[A-Za-z0-9](?:[A-Za-z0-9]|-(?=[A-Za-z0-9])){0,38}$/;
const TEAM_SLUG = /^[a-z0-9][a-z0-9_-]*$/;
const ENVIRONMENT_NAME = anchored(SEGMENT);
const ENVIRONMENT_NAME_MAX = 255;

/** The setup script's path when setupScript is empty. */
export const DEFAULT_SETUP_SCRIPT = ".github/bin/setup-ci";

export function setupScriptPath(plan: CiPlan): string {
  return plan.settings.setupScript ?? DEFAULT_SETUP_SCRIPT;
}

function refuse(reason: string): never {
  throw new AnswerError(`${GITHUB_ACTIONS_MODULE_ID}: ${reason}`);
}

function refs(plan: CiPlan): CiRef[] {
  const out: CiRef[] = [];
  if (plan.terraform?.savedPlan !== undefined) {
    out.push(plan.terraform.savedPlan.passphrase);
  }
  for (const environment of plan.terraform?.environments ?? []) {
    for (const credential of [
      ...environment.credentials.plan,
      ...environment.credentials.apply,
    ]) {
      out.push(credential.ref);
    }
  }
  for (const environment of plan.deploy?.environments ?? []) {
    out.push(environment.token, environment.accountId);
    if (environment.migration !== undefined) {
      out.push(environment.migration.secret);
    }
    if (environment.gate !== undefined) out.push(environment.gate);
    for (const target of environment.targets) {
      out.push(...target.variables, ...target.secrets);
      for (const variable of target.workerVars) {
        if (typeof variable.value !== "string") out.push(variable.value);
      }
      out.push(...target.workerSecrets.map((secret) => secret.ref));
    }
  }
  return out;
}

function protectedEnvironments(plan: CiPlan): CiProtectedEnvironment[] {
  return [
    ...(plan.terraform?.environments ?? []).map(
      (environment) => environment.apply,
    ),
    ...(plan.deploy?.environments ?? []).map(
      (environment) => environment.environment,
    ),
  ];
}

function checkReviewer(reviewer: string, environment: string): void {
  const teamPrefix = `${TEAM_PREFIX}${SCOPE_SEPARATOR}`;
  const isTeam = reviewer.startsWith(teamPrefix);
  const valid = isTeam
    ? TEAM_SLUG.test(reviewer.slice(teamPrefix.length))
    : LOGIN.test(reviewer);
  if (!valid) {
    refuse(
      `${reviewer} is not a GitHub login or ${teamPrefix}<slug>, for the ${environment} environment.`,
    );
  }
}

function checkEnvironment(environment: CiProtectedEnvironment): void {
  const { name, reviewers } = environment;
  const valid =
    ENVIRONMENT_NAME.test(name) && name.length <= ENVIRONMENT_NAME_MAX;
  if (!valid) {
    refuse(
      `the GitHub environment name ${name} is not letters, digits, . _ - (not . or ..), at most ${ENVIRONMENT_NAME_MAX} characters.`,
    );
  }
  if (reviewers.length > MAX_REVIEWERS) {
    refuse(
      `the ${name} environment gets ${reviewers.length} reviewers; GitHub takes at most ${MAX_REVIEWERS}.`,
    );
  }
  for (const reviewer of reviewers) checkReviewer(reviewer, name);
}

function checkSetupScript(plan: CiPlan): void {
  const script = setupScriptPath(plan);
  const inWorkflows = script.startsWith(`${WORKFLOWS_DIR}/`);
  const taken = plan.workflows.some(
    (kind) => workflowPath(plan, kind) === script,
  );
  if (!inWorkflows && !taken) return;
  const clash = inWorkflows ? "sit among the workflows" : "replace a workflow";
  refuse(
    `setupScript ${script} would ${clash}; pick a path outside ${WORKFLOWS_DIR}.`,
  );
}

/** Refuses what GitHub would: reserved or malformed names, bad environments and reviewers, a setup script among the workflows. */
export function validate(plan: CiPlan): void {
  for (const ref of refs(plan)) {
    const valid =
      SECRET_NAME.test(ref.name) && !ref.name.startsWith(RESERVED_PREFIX);
    if (!valid) {
      refuse(
        `the ${ref.source} ${ref.name} is a name GitHub refuses: letters, digits and underscores, not starting with a digit or ${RESERVED_PREFIX}.`,
      );
    }
  }
  for (const environment of protectedEnvironments(plan)) {
    checkEnvironment(environment);
  }
  checkSetupScript(plan);
}
