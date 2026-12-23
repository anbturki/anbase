import { AnswerError } from "../../answers";
import type { DeployTarget } from "./constants";
import type { CiRef } from "./plan-types";
import { label, secretRef, variableRef } from "./refs";
import type { ActionsSettings } from "./settings";
import type { TerraformCi } from "./terraform-facts";
import { WORKER_VALUE_SOURCE, type WorkerValue } from "./worker-values";

/** Where setup-ci reads a value from when the environment has none: a keys-dir file, or a root's output. */
export interface SetupSource {
  readonly key: string;
  readonly root: string;
  readonly output: string;
}

const NO_SOURCE: SetupSource = { key: "", root: "", output: "" };

/** A Worker variable a deploy passes with --var. */
export interface CiWorkerVar {
  readonly name: string;
  /** A GitHub variable, or a string written into the workflow as it is. */
  readonly value: CiRef | string;
  readonly setup: SetupSource;
}

/** A Worker secret a deploy uploads with --secrets-file, from a GitHub secret. */
export interface CiWorkerSecret {
  readonly name: string;
  readonly ref: CiRef;
  readonly setup: SetupSource;
}

function applies(
  value: WorkerValue,
  environment: string,
  target: DeployTarget,
): boolean {
  const environmentMatches =
    value.environment === undefined || value.environment === environment;
  return (
    environmentMatches &&
    (value.target === undefined || value.target === target)
  );
}

function outputSource(
  key: string,
  value: WorkerValue,
  environment: string,
  terraform: TerraformCi | undefined,
): SetupSource {
  const contract = terraform?.contract;
  if (contract === undefined || !contract.environments.includes(environment)) {
    throw new AnswerError(
      `${label(key)} reads ${value.name} from the Terraform output ${value.from ?? ""}, but ${environment} has no Terraform root to read it from; set it from the environment instead.`,
    );
  }
  return {
    ...NO_SOURCE,
    root: contract.rootPath(environment),
    output: value.from ?? "",
  };
}

function setupSource(
  key: string,
  value: WorkerValue,
  environment: string,
  terraform: TerraformCi | undefined,
): SetupSource {
  switch (value.source) {
    case WORKER_VALUE_SOURCE.output:
      return outputSource(key, value, environment, terraform);
    case WORKER_VALUE_SOURCE.key:
      return { ...NO_SOURCE, key: value.from ?? "" };
    default:
      return NO_SOURCE;
  }
}

export function workerVars(
  settings: ActionsSettings,
  terraform: TerraformCi | undefined,
  environment: string,
  target: DeployTarget,
): CiWorkerVar[] {
  const key = "deployWorkerVars";
  return settings.deployWorkerVars
    .filter((value) => applies(value, environment, target))
    .map((value) => {
      if (value.source === WORKER_VALUE_SOURCE.value) {
        return { name: value.name, value: value.from ?? "", setup: NO_SOURCE };
      }
      const read =
        value.source === WORKER_VALUE_SOURCE.var
          ? (value.from ?? "")
          : value.name;
      return {
        name: value.name,
        value: variableRef(settings, read, environment),
        setup: setupSource(key, value, environment, terraform),
      };
    });
}

export function workerSecrets(
  settings: ActionsSettings,
  terraform: TerraformCi | undefined,
  environment: string,
  target: DeployTarget,
): CiWorkerSecret[] {
  return settings.deployWorkerSecrets
    .filter((value) => applies(value, environment, target))
    .map((value) => ({
      name: value.name,
      ref: secretRef(settings, value.name, environment),
      setup: setupSource("deployWorkerSecrets", value, environment, terraform),
    }));
}
