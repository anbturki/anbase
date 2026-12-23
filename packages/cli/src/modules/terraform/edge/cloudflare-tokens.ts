import {
  ACCOUNT_SCOPE,
  type AccountToken,
  tokenKey,
} from "../cloudflare-account";
import { TERRAFORM_MODULE_ID } from "../constants";
import { CI_TOKEN_JOBS, type CiTokenJob } from "../root-environment";
import type { TerraformSettings, TokenEntry } from "../settings";
import { tokenName, withProjectTokens } from "./cloudflare-extra-tokens";

export { tokenKey };

/** The parts an environment root renders, each managed through its own token and provider alias. */
export const CLOUDFLARE_PARTS = ["workers", "hyperdrive", "r2"] as const;
export type CloudflarePart = (typeof CLOUDFLARE_PARTS)[number];

export const CLOUDFLARE_PART = {
  workers: "workers",
  hyperdrive: "hyperdrive",
  r2: "r2",
} as const satisfies Record<CloudflarePart, CloudflarePart>;

const CI_JOB = { plan: "plan", deploy: "deploy" } as const satisfies Record<
  CiTokenJob,
  CiTokenJob
>;

export const CLOUDFLARE_TOKEN_JOBS = [
  ...CLOUDFLARE_PARTS,
  ...CI_TOKEN_JOBS,
] as const;
export type TokenJob = (typeof CLOUDFLARE_TOKEN_JOBS)[number];

// Account-scoped permission group names
// (developers.cloudflare.com/fundamentals/api/reference/permissions/).
const PERMISSION_GROUPS: Readonly<
  Record<CloudflarePart, { readonly read: string; readonly write: string }>
> = {
  workers: { read: "Workers Scripts Read", write: "Workers Scripts Write" },
  hyperdrive: { read: "Hyperdrive Read", write: "Hyperdrive Write" },
  r2: { read: "Workers R2 Storage Read", write: "Workers R2 Storage Write" },
};

export function isCloudflarePart(value: string): value is CloudflarePart {
  return CLOUDFLARE_PARTS.some((part) => part === value);
}

function isTokenJob(value: string): value is TokenJob {
  return CLOUDFLARE_TOKEN_JOBS.some((job) => job === value);
}

interface Job {
  readonly job: TokenJob;
  readonly environment: string | undefined;
}

function checked(entry: TokenEntry): Job {
  const { job, environment } = entry;
  if (!isTokenJob(job)) {
    throw new Error(
      `${TERRAFORM_MODULE_ID}: tokens names ${job}, which is not one of ${CLOUDFLARE_TOKEN_JOBS.join(", ")}.`,
    );
  }
  return { job, environment };
}

// A root reads its own <job>:<env> token, else the job's shared one, so a
// job a root uses needs a shared token or one per environment.
function uncovered(
  jobs: readonly Job[],
  part: CloudflarePart,
  environments: readonly string[],
): string[] {
  const listed = jobs.filter((entry) => entry.job === part);
  if (listed.some((entry) => entry.environment === undefined)) return [];
  if (!listed.length) return [part];
  return environments
    .filter(
      (environment) =>
        !listed.some((entry) => entry.environment === environment),
    )
    .map((environment) => `${part}:${environment}`);
}

function defaultJobs(used: readonly CloudflarePart[]): Job[] {
  if (!used.length) return [];
  const jobs: TokenJob[] = [...used, CI_JOB.plan];
  if (used.includes(CLOUDFLARE_PART.workers)) jobs.push(CI_JOB.deploy);
  return jobs.map((job) => ({ job, environment: undefined }));
}

function answeredJobs(
  settings: TerraformSettings,
  entries: readonly TokenEntry[],
  used: readonly CloudflarePart[],
): Job[] {
  const environments = settings.environments;
  const jobs = entries.map(checked);
  const missing = used.flatMap((part) => uncovered(jobs, part, environments));
  if (missing.length) {
    throw new Error(
      `${TERRAFORM_MODULE_ID}: tokens leaves out ${missing.join(", ")}, which the generated environment roots use; add them (a job once for every root, or <job>:<env> for each environment) or leave terraform.tokens empty.`,
    );
  }
  const planGroups = settings.tokenPolicies.some(
    (policy) => policy.job === CI_JOB.plan,
  );
  const planWithoutReads =
    jobs.some((entry) => entry.job === CI_JOB.plan) &&
    !used.length &&
    !planGroups;
  if (planWithoutReads) {
    throw new Error(
      `${TERRAFORM_MODULE_ID}: tokens lists plan, but the environment roots use no Cloudflare resource for it to read; drop plan from terraform.tokens.`,
    );
  }
  return jobs;
}

function permissions(job: TokenJob, used: readonly CloudflarePart[]): string[] {
  if (isCloudflarePart(job)) {
    const groups = PERMISSION_GROUPS[job];
    return [groups.read, groups.write];
  }
  switch (job) {
    case CI_JOB.plan:
      return used.map((part) => PERMISSION_GROUPS[part].read);
    case CI_JOB.deploy:
      return [PERMISSION_GROUPS.workers.write];
  }
}

/** The tokens bootstrap issues: the answer's jobs, else the used parts plus a CI plan and deploy token; then the project's own. */
export function issuedTokens(
  settings: TerraformSettings,
  used: readonly CloudflarePart[],
): AccountToken[] {
  const jobs =
    settings.tokens === undefined
      ? defaultJobs(used)
      : answeredJobs(settings, settings.tokens, used);
  const builtIn = jobs.map((job) => ({
    job: job.job,
    key: tokenKey(job.job, job.environment),
    name: tokenName(settings, job.job, job.environment),
    policies: { [ACCOUNT_SCOPE]: permissions(job.job, used) },
  }));
  return withProjectTokens(settings, builtIn, CLOUDFLARE_TOKEN_JOBS);
}
