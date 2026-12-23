import type { TokenPolicy } from "../adoption";
import {
  type AccountToken,
  R2_BUCKET_PERMISSION_GROUPS,
  tokenKey,
} from "../cloudflare-account";
import { TERRAFORM_MODULE_ID } from "../constants";
import type { TerraformSettings, TokenEntry } from "../settings";

/** A token policy's zone scope: `zone:<zone name>`. */
export const ZONE_SCOPE_PREFIX = "zone:";

/** A token policy's bucket scope: `bucket:<bucket>` or `bucket:<jurisdiction>/<bucket>`. */
export const BUCKET_SCOPE_PREFIX = "bucket:";

const JURISDICTION_SEPARATOR = "/";

/** The bucket a scope names, with its jurisdiction (undefined: none). */
export interface BucketScope {
  readonly scope: string;
  readonly name: string;
  readonly jurisdiction: string | undefined;
}

const BUCKET_GROUPS: readonly string[] = Object.values(
  R2_BUCKET_PERMISSION_GROUPS,
);

function label(key: string): string {
  return `${TERRAFORM_MODULE_ID}: ${key}`;
}

/** A token's name on the account: `<namePrefix>-<job>[-<env>]`, a job's `_` written `-`. */
export function tokenName(
  settings: TerraformSettings,
  job: string,
  environment: string | undefined,
): string {
  const base = `${settings.namePrefix}-${job.replaceAll("_", "-")}`;
  return environment === undefined ? base : `${base}-${environment}`;
}

// A job named <builtIn>_<env> would share its keys-dir file with that
// environment's own built-in token, which bin/tf reads before the shared one.
function shadowsBuiltIn(
  job: string,
  builtIn: readonly string[],
  environments: readonly string[],
): boolean {
  return builtIn.some((builtInJob) =>
    environments.some(
      (environment) => tokenKey(builtInJob, environment) === job,
    ),
  );
}

function checkExtraJobs(
  extra: readonly TokenEntry[],
  builtIn: readonly string[],
  environments: readonly string[],
): void {
  const taken = extra.find((entry) => builtIn.includes(entry.job));
  if (taken !== undefined) {
    throw new Error(
      `${label("extraTokens")} names ${taken.job}, which the edge adapter issues itself; list it in terraform.tokens, and give it more groups with terraform.tokenPolicies.`,
    );
  }
  const shadowing = extra.find((entry) =>
    shadowsBuiltIn(entry.job, builtIn, environments),
  );
  if (shadowing !== undefined) {
    throw new Error(
      `${label("extraTokens")} names ${shadowing.job}, the key of a built-in job's token for one environment; pick a job name that is not <job>_<env>.`,
    );
  }
}

// Only R2's bucket item groups can be granted on a bucket.
function checkBucketGroups(policies: readonly TokenPolicy[]): void {
  const wrong = policies.find(
    (policy) =>
      policy.scope.startsWith(BUCKET_SCOPE_PREFIX) &&
      !BUCKET_GROUPS.includes(policy.group),
  );
  if (wrong === undefined) return;
  throw new Error(
    `${label("tokenPolicies")} grants ${wrong.group} on ${wrong.scope}; a bucket scope takes ${BUCKET_GROUPS.join(" or ")}.`,
  );
}

function checkPolicies(
  policies: readonly TokenPolicy[],
  issued: readonly string[],
  extra: readonly TokenEntry[],
): void {
  checkBucketGroups(policies);
  const unissued = policies.find((policy) => !issued.includes(policy.job));
  if (unissued !== undefined) {
    throw new Error(
      `${label("tokenPolicies")} names ${unissued.job}, which bootstrap issues no token for; add it to terraform.extraTokens (or terraform.tokens for ${issued.length ? issued.join(", ") : "an adapter job"}).`,
    );
  }
  const bare = extra.find(
    (entry) => !policies.some((policy) => policy.job === entry.job),
  );
  if (bare !== undefined) {
    throw new Error(
      `${label("extraTokens")} names ${bare.job}, which terraform.tokenPolicies gives no permission group; add <job>:account:<group> or <job>:zone:<zone>:<group> entries for it.`,
    );
  }
}

function withGroups(
  base: Readonly<Record<string, readonly string[]>>,
  policies: readonly TokenPolicy[],
): Record<string, readonly string[]> {
  const out: Record<string, string[]> = {};
  for (const [scope, groups] of Object.entries(base)) {
    if (groups.length) out[scope] = [...groups];
  }
  for (const policy of policies) {
    const groups = out[policy.scope] ?? [];
    if (!groups.includes(policy.group)) groups.push(policy.group);
    out[policy.scope] = groups;
  }
  return out;
}

/** The adapter's tokens with the answers' groups added, then the project's own tokens. */
export function withProjectTokens(
  settings: TerraformSettings,
  builtIn: readonly (AccountToken & { readonly job: string })[],
  builtInJobs: readonly string[],
): AccountToken[] {
  const extra = settings.extraTokens;
  checkExtraJobs(extra, builtInJobs, settings.environments);
  const issued = [
    ...new Set([
      ...builtIn.map((token) => token.job),
      ...extra.map((entry) => entry.job),
    ]),
  ];
  checkPolicies(settings.tokenPolicies, issued, extra);
  const policiesOf = (job: string) =>
    settings.tokenPolicies.filter((policy) => policy.job === job);
  const tokens: AccountToken[] = [
    ...builtIn.map((token) => ({
      key: token.key,
      name: token.name,
      policies: withGroups(token.policies, policiesOf(token.job)),
    })),
    ...extra.map((entry) => ({
      key: tokenKey(entry.job, entry.environment),
      name: tokenName(settings, entry.job, entry.environment),
      policies: withGroups({}, policiesOf(entry.job)),
    })),
  ];
  const repeated = tokens.find(
    (token, index) =>
      tokens.findIndex((other) => other.key === token.key) !== index,
  );
  if (repeated !== undefined) {
    throw new Error(
      `${label("extraTokens")} gives two tokens the key ${repeated.key}; rename one job.`,
    );
  }
  return tokens;
}

function bucketScope(scope: string): BucketScope {
  const target = scope.slice(BUCKET_SCOPE_PREFIX.length);
  const separator = target.indexOf(JURISDICTION_SEPARATOR);
  if (separator === -1) {
    return { scope, name: target, jurisdiction: undefined };
  }
  return {
    scope,
    name: target.slice(separator + 1),
    jurisdiction: target.slice(0, separator),
  };
}

/** The buckets any token is scoped to, in the order they first appear. */
export function tokenBuckets(tokens: readonly AccountToken[]): BucketScope[] {
  const scopes = tokens.flatMap((token) =>
    Object.keys(token.policies).filter((scope) =>
      scope.startsWith(BUCKET_SCOPE_PREFIX),
    ),
  );
  return [...new Set(scopes)].map(bucketScope);
}

/** The tokens with a bucket scope: R2 S3 credentials derive from each. */
export function bucketTokenKeys(tokens: readonly AccountToken[]): string[] {
  return tokens
    .filter((token) =>
      Object.keys(token.policies).some((scope) =>
        scope.startsWith(BUCKET_SCOPE_PREFIX),
      ),
    )
    .map((token) => token.key);
}

/** The zones any token names, in the order they first appear. */
export function tokenZones(tokens: readonly AccountToken[]): string[] {
  const zones = tokens.flatMap((token) =>
    Object.keys(token.policies)
      .filter((scope) => scope.startsWith(ZONE_SCOPE_PREFIX))
      .map((scope) => scope.slice(ZONE_SCOPE_PREFIX.length)),
  );
  return [...new Set(zones)];
}
