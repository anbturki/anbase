import {
  type DatabaseProvider,
  type EdgeProvider,
  type StateBackend,
  type StateKeyPair,
  TERRAFORM_KEYS,
  TOKEN_JOBS,
  type TokenEntry,
  type TokenJob,
  tokenKey,
  tokenKeyName,
} from "../terraform/contract";
import {
  ACCESS,
  CREDENTIAL_DELIVERY,
  CREDENTIAL_SOURCE,
  type CredentialDelivery,
  type CredentialSource,
  type TerraformAccess,
} from "./constants";

// The credentials each plan and apply job hands bin/tf, by state backend,
// database and edge, named as the terraform module's scripts read them.

/** Terraform's closed sets by value, checked against its types. */
export const STATE_BACKEND = {
  r2: "r2",
  s3: "s3",
  local: "local",
} as const satisfies { readonly [K in StateBackend]: K };
export const DATABASE_PROVIDER = {
  neon: "neon",
  none: "none",
} as const satisfies { readonly [K in DatabaseProvider]: K };
export const EDGE_PROVIDER = {
  cloudflare: "cloudflare",
  none: "none",
} as const satisfies { readonly [K in EdgeProvider]: K };

// Both public registries serve unhosted sources and need no token, whichever
// CLI reads them (developer.hashicorp.com/terraform/language/providers/requirements,
// opentofu.org/docs/cli/config/config-file).
const PUBLIC_REGISTRY_HOSTS: readonly string[] = [
  "registry.terraform.io",
  "registry.opentofu.org",
];

// Checked against terraform's token jobs, so a renamed job fails to compile.
export const PLAN_JOB = "plan" satisfies TokenJob;
export const DEPLOY_JOB = "deploy" satisfies TokenJob;
const RESOURCE_TOKEN_JOBS: readonly TokenJob[] = TOKEN_JOBS.filter(
  (job) => job !== PLAN_JOB && job !== DEPLOY_JOB,
);

export interface TerraformCredential {
  /** The key file `bin/ci-keys` writes, or the environment variable `bin/tf` passes on. */
  readonly name: string;
  /** The default name of the secret or variable holding it. */
  readonly secret: string;
  readonly source: CredentialSource;
  readonly delivery: CredentialDelivery;
  /** Required ones fail the run when empty; optional ones are written only when set, and bin/tf names any it misses. */
  readonly required: boolean;
  /** For a registry token: the host it is for, which the registryTokenSecrets answer names. */
  readonly host?: string;
}

function secret(
  name: string,
  secretName: string,
  required: boolean,
  delivery: CredentialDelivery = CREDENTIAL_DELIVERY.key,
): TerraformCredential {
  return {
    name,
    secret: secretName,
    source: CREDENTIAL_SOURCE.secret,
    delivery,
    required,
  };
}

// Terraform's S3 backend reads the standard AWS variables
// (developer.hashicorp.com/terraform/language/backend/s3).
const AWS_ENV = {
  accessKeyId: "AWS_ACCESS_KEY_ID",
  secretAccessKey: "AWS_SECRET_ACCESS_KEY",
  region: "AWS_REGION",
} as const;
const AWS_PLAN_SECRETS = {
  accessKeyId: "AWS_PLAN_ACCESS_KEY_ID",
  secretAccessKey: "AWS_PLAN_SECRET_ACCESS_KEY",
} as const;

export const NEON_KEY = TERRAFORM_KEYS.neonApiKey;
export const NEON_PLAN_SECRET = "NEON_PLAN_API_KEY";
export const ACCOUNT_ID_KEY = TERRAFORM_KEYS.cloudflareAccountId;

/** A token's keys-dir name, as bin/write-token-keys writes it. */
function tokenFile(job: string, environment?: string): string {
  return tokenKeyName(tokenKey(job, environment));
}

/** The S3 region, from the recorded `state:` region: none means the job must supply AWS_REGION. */
function awsRegion(stateRegion: string | undefined): TerraformCredential[] {
  if (stateRegion !== undefined) return [];
  return [
    {
      name: AWS_ENV.region,
      secret: AWS_ENV.region,
      source: CREDENTIAL_SOURCE.variable,
      delivery: CREDENTIAL_DELIVERY.env,
      required: false,
    },
  ];
}

// The read-only state keys cannot take the lock, so plans run with -lock=false.
export function stateCredentials(
  backend: StateBackend,
  access: TerraformAccess,
  stateRegion: string | undefined,
  keys: StateKeyPair | undefined,
): TerraformCredential[] {
  const plan = access === ACCESS.plan;
  switch (backend) {
    case STATE_BACKEND.r2: {
      // bin/tf reads the read-write names; a plan writes the read-only keys under them.
      const { rw, ro } = keys ?? TERRAFORM_KEYS.r2State;
      const source = plan ? ro : rw;
      return [
        secret(rw.accessKeyId, source.accessKeyId, true),
        secret(rw.secretAccessKey, source.secretAccessKey, true),
      ];
    }
    case STATE_BACKEND.s3:
      return [
        secret(
          AWS_ENV.accessKeyId,
          plan ? AWS_PLAN_SECRETS.accessKeyId : AWS_ENV.accessKeyId,
          true,
          CREDENTIAL_DELIVERY.env,
        ),
        secret(
          AWS_ENV.secretAccessKey,
          plan ? AWS_PLAN_SECRETS.secretAccessKey : AWS_ENV.secretAccessKey,
          true,
          CREDENTIAL_DELIVERY.env,
        ),
        ...awsRegion(stateRegion),
      ];
    case STATE_BACKEND.local:
      return [];
  }
}

export function databaseCredentials(
  database: DatabaseProvider,
  access: TerraformAccess,
): TerraformCredential[] {
  switch (database) {
    case DATABASE_PROVIDER.neon: {
      const name = access === ACCESS.plan ? NEON_PLAN_SECRET : NEON_KEY;
      return [secret(NEON_KEY, name, true)];
    }
    case DATABASE_PROVIDER.none:
      return [];
  }
}

/** The recorded token entries; undefined when terraform derives them. */
export type IssuedTokens = readonly TokenEntry[] | undefined;

/** The key of the token a job uses in an environment: its own, else the shared one, else none. */
export function issuedKey(
  tokens: IssuedTokens,
  job: string,
  environment: string,
): string | undefined {
  if (tokens === undefined) return tokenFile(job);
  const own = tokens.some(
    (entry) => entry.job === job && entry.environment === environment,
  );
  if (own) return tokenFile(job, environment);
  const shared = tokens.some(
    (entry) => entry.job === job && entry.environment === undefined,
  );
  return shared ? tokenFile(job) : undefined;
}

// Which jobs a root declares follows the modules present, so the resource
// tokens are written when their secret is set and bin/tf names any the root
// still needs.
export function edgeCredentials(
  edge: EdgeProvider,
  tokens: IssuedTokens,
  access: TerraformAccess,
  environment: string,
): TerraformCredential[] {
  switch (edge) {
    case EDGE_PROVIDER.cloudflare: {
      const jobs = access === ACCESS.plan ? [PLAN_JOB] : RESOURCE_TOKEN_JOBS;
      return jobs.flatMap((job) => {
        const key = issuedKey(tokens, job, environment);
        return key === undefined ? [] : [secret(key, key, false)];
      });
    }
    case EDGE_PROVIDER.none:
      return [];
  }
}

export function accountId(state: StateBackend, edge: EdgeProvider) {
  const needed =
    state === STATE_BACKEND.r2 || edge === EDGE_PROVIDER.cloudflare;
  if (!needed) return [];
  return [
    {
      name: ACCOUNT_ID_KEY,
      secret: ACCOUNT_ID_KEY,
      source: CREDENTIAL_SOURCE.variable,
      delivery: CREDENTIAL_DELIVERY.key,
      required: state === STATE_BACKEND.r2,
    } satisfies TerraformCredential,
  ];
}

// TF_TOKEN_<host>, periods as underscores and hyphens as double underscores
// (developer.hashicorp.com/terraform/cli/config/config-file#environment-variable-credentials).
function registryTokenEnv(host: string): string {
  return `TF_TOKEN_${host.replaceAll("-", "__").replaceAll(".", "_")}`;
}

/** The default secret a registry host's token is read from. */
export function registryTokenSecret(host: string): string {
  return registryTokenEnv(host).toUpperCase();
}

export function registryCredentials(
  hosts: readonly string[],
): TerraformCredential[] {
  return hosts.map((host) => ({
    ...secret(
      registryTokenEnv(host),
      registryTokenSecret(host),
      true,
      CREDENTIAL_DELIVERY.env,
    ),
    host,
  }));
}

const HOSTED_SOURCE_PARTS = 3;

/** Hosts of `[<host>/]<namespace>/<type>` sources other than the public registries. */
export function registryHosts(sources: ReadonlyMap<string, string>): string[] {
  const hosts = new Set<string>();
  for (const source of sources.values()) {
    const parts = source.split("/");
    const host = parts.length === HOSTED_SOURCE_PARTS ? parts[0] : undefined;
    if (host !== undefined && !PUBLIC_REGISTRY_HOSTS.includes(host)) {
      hosts.add(host);
    }
  }
  return [...hosts];
}

/** An apply hands a root the project's own tokens too: the root's own, else the job's shared one. */
export function projectTokenCredentials(
  tokens: readonly TokenEntry[],
  access: TerraformAccess,
  environment: string,
): TerraformCredential[] {
  if (access === ACCESS.plan) return [];
  const jobs = [...new Set(tokens.map((entry) => entry.job))];
  return jobs.flatMap((job) => {
    const key = issuedKey(tokens, job, environment);
    return key === undefined ? [] : [secret(key, key, false)];
  });
}

/** The deploy token's keys-dir name when terraform does not issue one: the shared job's. */
export const DEPLOY_TOKEN_KEY = tokenFile(DEPLOY_JOB);
