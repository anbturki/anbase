import { AnswerError } from "../../answers";
import {
  CREDENTIAL_SOURCE,
  type CredentialSource,
  ENV_PLACEHOLDER,
  GITHUB_ACTIONS_MODULE_ID,
} from "./constants";
import type { CiRef } from "./plan-types";
import { type ActionsSettings, renamed, type Scoped } from "./settings";

export function label(key: string): string {
  return `${GITHUB_ACTIONS_MODULE_ID}: ${key}`;
}

/** A secret's name: the answer's for this environment's jobs, then for every job, then the prefixed default. */
export function secretRef(
  settings: ActionsSettings,
  name: string,
  environment?: string,
): CiRef {
  const own = renamed(settings.secretNames, name, environment);
  return {
    name: own ?? `${settings.secretPrefix}${name}`,
    source: CREDENTIAL_SOURCE.secret,
  };
}

export function variableRef(
  settings: ActionsSettings,
  name: string,
  environment?: string,
): CiRef {
  return {
    name: renamed(settings.variableNames, name, environment) ?? name,
    source: CREDENTIAL_SOURCE.variable,
  };
}

export function ref(
  settings: ActionsSettings,
  source: CredentialSource,
  name: string,
  environment?: string,
): CiRef {
  if (source === CREDENTIAL_SOURCE.secret) {
    return secretRef(settings, name, environment);
  }
  return variableRef(settings, name, environment);
}

/** An environment's own name from the answer, else the bare template with `{env}` filled in. */
export function environmentName(
  names: Scoped<string>,
  environment: string,
): string {
  const own = names.own.get(environment);
  if (own !== undefined) return own;
  return (names.fallback ?? ENV_PLACEHOLDER).replaceAll(
    ENV_PLACEHOLDER,
    environment,
  );
}

/** Refuses `<env>:` entries naming an environment the workflows do not have. */
export function checkScopes(
  key: string,
  named: Iterable<string>,
  known: readonly string[],
): void {
  for (const environment of named) {
    if (!known.includes(environment)) {
      throw new AnswerError(
        `${label(key)} names ${environment}, which is not one of the environments (${known.join(", ")}).`,
      );
    }
  }
}
