import {
  STATE_SCOPE,
  STATE_SCOPES,
  type StateBackend,
  type StateScope,
  TERRAFORM_MODULE_ID,
} from "./constants";
import {
  type PerEnvironment,
  parsePerEnvironment,
  valueIn,
} from "./per-environment";

const LABEL = `${TERRAFORM_MODULE_ID}: stateScope`;

function scopeValue(value: string): StateScope {
  const found = STATE_SCOPES.find((scope) => scope === value);
  if (found === undefined) {
    throw new Error(
      `${LABEL} must be ${STATE_SCOPES.join(" or ")}, not ${value}.`,
    );
  }
  return found;
}

/** The environments whose state has a bucket of its own. */
export function isolatedStateEnvironments(settings: {
  readonly environments: readonly string[];
  readonly stateScope: PerEnvironment<StateScope>;
}): string[] {
  return settings.environments.filter(
    (environment) =>
      valueIn(settings.stateScope, environment) === STATE_SCOPE.environment,
  );
}

// R2 scopes a token to a whole bucket, never to a key prefix
// (developers.cloudflare.com/r2/api/tokens/), so a root's own keys need a
// bucket of its own, which only the r2 backend creates.
export function parseStateScope(
  entries: readonly string[],
  environments: readonly string[],
  backend: { readonly name: StateBackend; readonly ownBuckets: boolean },
  fallback: string,
): PerEnvironment<StateScope> {
  const stateScope = parsePerEnvironment(
    LABEL,
    entries,
    scopeValue(fallback),
    environments,
    scopeValue,
  );
  const isolated = isolatedStateEnvironments({ environments, stateScope });
  if (isolated.length && !backend.ownBuckets) {
    throw new Error(
      `${LABEL} gives ${isolated.join(", ")} a state bucket of its own, which stateBackend ${backend.name} cannot create; limit each environment's credentials to its own state key instead (${TERRAFORM_MODULE_ID}.stateKeyPrefix), or use a backend that creates buckets.`,
    );
  }
  return stateScope;
}

/** An environment's own state bucket name. */
export function ownStateBucket(stateBucket: string, environment: string) {
  return `${stateBucket}-${environment}`;
}
