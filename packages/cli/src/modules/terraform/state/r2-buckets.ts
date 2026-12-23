import { STATE_BUCKET_SUFFIX } from "../naming";
import { valueIn } from "../per-environment";
import type { TerraformSettings } from "../settings";
import { isolatedStateEnvironments, ownStateBucket } from "../state-scope";
import type { StateKeyNames, StateKeyPair } from "./state-backend-port";

/** A state bucket bootstrap creates: the shared one, or an environment's own. */
export interface StateBucket {
  /** The resource label and the token scope that names it. */
  readonly label: string;
  readonly name: string;
  /** undefined: the shared bucket. */
  readonly environment: string | undefined;
  readonly guarded: boolean;
}

export const STATE_TOKEN_ACCESS = ["ro", "rw"] as const;
export type StateTokenAccess = (typeof STATE_TOKEN_ACCESS)[number];

const SHARED_KEY_PREFIXES = {
  ro: "R2_STATE_RO",
  rw: "R2_STATE",
} as const satisfies Record<StateTokenAccess, string>;

const ACCESS_KEY_ID_SUFFIX = "_ACCESS_KEY_ID";
const SECRET_ACCESS_KEY_SUFFIX = "_SECRET_ACCESS_KEY";

function snake(environment: string): string {
  return environment.replaceAll("-", "_");
}

export function bucketLabel(environment?: string): string {
  if (environment === undefined) return STATE_BUCKET_SUFFIX;
  return `${STATE_BUCKET_SUFFIX}_${snake(environment)}`;
}

/** A state token's key in bootstrap's outputs: `ro`/`rw` for the shared bucket, `ro_<env>`/`rw_<env>` for an environment's. */
export function stateTokenKey(
  access: StateTokenAccess,
  environment?: string,
): string {
  if (environment === undefined) return access;
  return `${access}_${snake(environment)}`;
}

/**
 * The keys-dir name prefix of a state key: R2_STATE and R2_STATE_RO for the
 * shared bucket, R2_STATE_<ENV>_RW and R2_STATE_<ENV>_RO for an
 * environment's, which a fixed suffix keeps apart from the shared names.
 */
export function stateKeyPrefix(
  access: StateTokenAccess,
  environment?: string,
): string {
  if (environment === undefined) return SHARED_KEY_PREFIXES[access];
  const env = snake(environment).toUpperCase();
  return `${SHARED_KEY_PREFIXES.rw}_${env}_${access.toUpperCase()}`;
}

function keyNames(prefix: string): StateKeyNames {
  return {
    accessKeyId: `${prefix}${ACCESS_KEY_ID_SUFFIX}`,
    secretAccessKey: `${prefix}${SECRET_ACCESS_KEY_SUFFIX}`,
  };
}

/** Both keys-dir names of each state key a root uses; bin/tf reads the rw names, which CI may fill with the ro values. */
export function stateKeys(environment?: string): StateKeyPair {
  return {
    ro: keyNames(stateKeyPrefix("ro", environment)),
    rw: keyNames(stateKeyPrefix("rw", environment)),
  };
}

export { ACCESS_KEY_ID_SUFFIX, SECRET_ACCESS_KEY_SUFFIX };

/** The shared bucket, then each environment's own. */
export function stateBuckets(settings: TerraformSettings): StateBucket[] {
  const shared: StateBucket = {
    label: bucketLabel(),
    name: settings.stateBucket,
    environment: undefined,
    guarded: settings.stateBucketGuarded,
  };
  const own = isolatedStateEnvironments(settings).map(
    (environment): StateBucket => ({
      label: bucketLabel(environment),
      name: ownStateBucket(settings.stateBucket, environment),
      environment,
      guarded: valueIn(settings.preventDestroy, environment),
    }),
  );
  return [shared, ...own];
}
