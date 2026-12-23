import type { Answers } from "@anbase/scaffold";
import { AnswerError } from "../../answers";
import {
  checkTerraformAnswers,
  DATABASE_PROVIDERS,
  EDGE_PROVIDERS,
  parseProviderSourcesAnswer,
  parseRegionAnswer,
  parseTokensAnswer,
  resolveTerraformContract,
  STATE_BACKENDS,
  type SyncedRootOutput,
  syncedRootOutputs,
  TERRAFORM_OUTPUTS,
  type TerraformContract,
  type TerraformSiblingAnswers,
} from "../terraform/contract";
import { GITHUB_ACTIONS_MODULE_ID, type TerraformAccess } from "./constants";
import { anchored, RELATIVE_PATH } from "./patterns";
import { TERRAFORM_ID } from "./siblings";
import {
  accountId,
  DATABASE_PROVIDER,
  DEPLOY_JOB,
  databaseCredentials,
  EDGE_PROVIDER,
  edgeCredentials,
  issuedKey,
  PLAN_JOB,
  projectTokenCredentials,
  registryCredentials,
  registryHosts,
  STATE_BACKEND,
  stateCredentials,
  type TerraformCredential,
} from "./terraform-credentials";

export {
  ACCOUNT_ID_KEY,
  DEPLOY_TOKEN_KEY,
  NEON_KEY,
  NEON_PLAN_SECRET,
  registryTokenSecret,
  type TerraformCredential,
} from "./terraform-credentials";

// The only place github-actions reads terraform: its recorded answers,
// checked by terraform's own rules, and the seam contract.ts exports.

export const MIGRATION_URL_OUTPUT = TERRAFORM_OUTPUTS.ownerDatabaseUrl;

/** The CLIs the workflows can install, each with its own setup action. */
export const TERRAFORM_BINARIES = ["terraform", "tofu"] as const;
export type TerraformBinary = (typeof TERRAFORM_BINARIES)[number];

export interface TerraformCi {
  /** Paths, keys dir, key variables and environments, as terraform resolves them. */
  readonly contract: TerraformContract;
  /** Why CI cannot run Terraform for this project, or undefined when it can. */
  readonly unusable: string | undefined;
  readonly binary: TerraformBinary;
  /** The recorded required_version constraint the installed CLI must meet. */
  readonly versionConstraint: string;
  /** Per environment, what its plan and apply jobs need. */
  credentials(
    access: TerraformAccess,
    environment: string,
  ): readonly TerraformCredential[];
  /** The key file the plan token is written to, which tokenFileVariable points at. */
  planTokenKey(environment: string): string | undefined;
  /** The keys-dir name of the deploy token an environment's deploy uses, undefined when terraform issues none. */
  deployTokenKey(environment: string): string | undefined;
  /** The output holding the owner's database URL, with a Neon database. */
  readonly migrationUrlOutput: string | undefined;
  /** Provider registry hosts other than the public ones, which need a token. */
  readonly registryHosts: readonly string[];
  /** The outputs of a root that other modules' answers record. */
  syncedOutputs(environment: string): readonly SyncedRootOutput[];
}

function label(key: string): string {
  return `${GITHUB_ACTIONS_MODULE_ID}: ${TERRAFORM_ID}.${key}`;
}

function refuse(key: string, reason: string): never {
  throw new AnswerError(`${label(key)} ${reason}`);
}

/** A value the workflows read: recorded, since a missing one would fall back to a default nothing wrote. */
function recorded(answers: Answers, key: string): string {
  const value = answers[key];
  if (typeof value !== "string") {
    refuse(
      key,
      `is not recorded in .anbase/manifest.json; run anbase upgrade ${TERRAFORM_ID} --apply first.`,
    );
  }
  return value;
}

function choiceOf<T extends string>(
  answers: Answers,
  key: string,
  values: readonly T[],
): T {
  const value = recorded(answers, key);
  const found = values.find((candidate) => candidate === value);
  if (found === undefined) refuse(key, `is "${value}".`);
  return found;
}

function isBinary(value: string): value is TerraformBinary {
  return TERRAFORM_BINARIES.some((binary) => binary === value);
}

const SAFE_PATH = anchored(RELATIVE_PATH);

/** The paths rendered into run steps and setup-ci, checked again before they reach a shell. */
function checkPaths(contract: TerraformContract): void {
  const paths = [
    contract.dir,
    ...contract.environments.map((environment) =>
      contract.rootPath(environment),
    ),
  ];
  for (const path of paths) {
    if (!SAFE_PATH.test(path)) refuse("dir", `gives the path "${path}".`);
  }
}

function unusableBinary(binary: string): string | undefined {
  if (isBinary(binary)) return undefined;
  return `${label("terraformBinary")} is ${binary}, which a runner does not have; the workflows install ${TERRAFORM_BINARIES.join(" or ")}, so set terraform.terraformBinary to one of them for tf-plan and tf-apply.`;
}

export function terraformCi(
  appName: string,
  answers: Answers,
  siblings: TerraformSiblingAnswers,
): TerraformCi {
  checkTerraformAnswers(answers);
  const state = choiceOf(answers, "stateBackend", STATE_BACKENDS);
  const database = choiceOf(answers, "database", DATABASE_PROVIDERS);
  const edge = choiceOf(answers, "edge", EDGE_PROVIDERS);
  const contract = resolveTerraformContract(appName, answers);
  checkPaths(contract);
  const environments = contract.environments;
  const recordedBinary = recorded(answers, "terraformBinary");
  const binary = isBinary(recordedBinary) ? recordedBinary : "terraform";
  const tokens = parseTokensAnswer(recorded(answers, "tokens"), environments);
  const region = parseRegionAnswer(
    recorded(answers, "region"),
    environments,
    state,
  ).state;
  const hosts = registryHosts(
    parseProviderSourcesAnswer(recorded(answers, "providerSources")),
  );
  const localState =
    state === STATE_BACKEND.local
      ? `${label("stateBackend")} is local, which CI cannot reach, so no tf-plan or tf-apply workflow is generated; set it to r2 or s3 for them.`
      : undefined;
  const cloudflare = edge === EDGE_PROVIDER.cloudflare;
  return {
    contract,
    unusable: localState ?? unusableBinary(recordedBinary),
    binary,
    versionConstraint: recorded(answers, "terraformVersion"),
    credentials: (access, environment) => [
      ...accountId(state, edge),
      ...stateCredentials(
        state,
        access,
        region,
        contract.stateKeys(environment),
      ),
      ...databaseCredentials(database, access),
      ...edgeCredentials(edge, tokens, access, environment),
      ...projectTokenCredentials(contract.extraTokens, access, environment),
      ...registryCredentials(hosts),
    ],
    planTokenKey: (environment) =>
      cloudflare ? issuedKey(tokens, PLAN_JOB, environment) : undefined,
    deployTokenKey: (environment) =>
      cloudflare ? issuedKey(tokens, DEPLOY_JOB, environment) : undefined,
    migrationUrlOutput:
      database === DATABASE_PROVIDER.neon ? MIGRATION_URL_OUTPUT : undefined,
    registryHosts: hosts,
    syncedOutputs: (environment) =>
      syncedRootOutputs(appName, answers, siblings).filter(
        (output) => output.environment === environment,
      ),
  };
}
