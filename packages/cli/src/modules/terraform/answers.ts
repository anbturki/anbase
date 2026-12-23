import type { Answers, Manifest } from "@anbase/scaffold";
import {
  type AnswerSpec,
  type AnswerSpecs,
  checkAnswerValues,
} from "../../answers";
import { POSTGRES_VERSION_RANGE, TEXT_RULES } from "./answer-formats";
import {
  ADAPTER_SUMMARIES,
  ALL_PARTS,
  PROVIDER_DEFAULTS,
  PROVIDER_NAMES,
  REGION_TARGET_NAMES,
  TOKEN_JOBS,
} from "./catalog";
import {
  DATABASE_PROVIDERS,
  EDGE_PROVIDERS,
  R2_BUCKET_PERMISSION_GROUPS,
  RULE_ENTRY_SEPARATOR,
  STATE_BACKENDS,
  STATE_REGION_TARGET,
  TERRAFORM_MODULE_ID,
} from "./constants";
import { STATE_BUCKET_SUFFIX, STATE_KEY_FILE } from "./naming";
import { R2_MULTIPART_ABORT_DAYS } from "./r2-rules";

/** Empty text means "derive it": from the app name, the modules present, or db's answers. */
export const DERIVED = "";

export const TERRAFORM_DEFAULTS = {
  dir: "infra/terraform",
  envsDir: "envs",
  environments: "dev,prd",
  topLevelEnvironment: DERIVED,
  stateBackend: "r2",
  stateBucket: DERIVED,
  stateKeyPrefix: "",
  stateScope: "shared",
  retainedState: "",
  edge: "cloudflare",
  database: "neon",
  region: "",
  namePrefix: DERIVED,
  tokens: DERIVED,
  extraTokens: "",
  tokenPolicies: "",
  keysDir: "~/.keys",
  keysPrefix: DERIVED,
  rootTokenFile: "~/.CLOUDFLARE_ROOT_API_TOKEN",
  terraformBinary: "terraform",
  appRole: DERIVED,
  // Ephemeral input variables need 1.10 and the S3 backend's use_lockfile 1.11.
  terraformVersion: ">= 1.11",
  providerVersions: "",
  providerSources: "",
  postgresVersion: "17",
  neonOrgId: "",
  neonProjectName: DERIVED,
  neonDatabaseName: DERIVED,
  neonBranchName: DERIVED,
  neonOwnerRole: DERIVED,
  neonComputeUnits: "",
  neonHistoryRetentionSeconds: "",
  preventDestroy: "true",
  hyperdriveCaching: "false",
  r2BucketSuffix: "files",
  r2Buckets: "",
  r2Cors: "",
  r2CorsHeaders: "",
  r2CorsExposeHeaders: "",
  r2CorsMaxAge: "",
  r2Lifecycle: "",
  r2MultipartAbortDays: String(R2_MULTIPART_ABORT_DAYS),
  retained: "",
  release: "",
  imports: "",
  bootstrapImports: "",
  extraRoots: "",
} as const;

export type TerraformAnswerKey = keyof typeof TERRAFORM_DEFAULTS;

export const CHOICE_ANSWERS = {
  stateBackend: STATE_BACKENDS,
  edge: EDGE_PROVIDERS,
  database: DATABASE_PROVIDERS,
} as const satisfies Partial<Record<TerraformAnswerKey, readonly string[]>>;

export type ChoiceAnswer = keyof typeof CHOICE_ANSWERS;
export type TextAnswer = Exclude<TerraformAnswerKey, ChoiceAnswer>;

export type TerraformAnswers = Answers &
  Partial<Record<TerraformAnswerKey, string>>;

const DESCRIPTIONS: Readonly<Record<TerraformAnswerKey, string>> = {
  dir: `Directory the Terraform tree is written to (default: ${TERRAFORM_DEFAULTS.dir}).`,
  envsDir: `Directory of the environment roots, under dir: <envsDir>/<env> (default: ${TERRAFORM_DEFAULTS.envsDir}).`,
  environments: `One Terraform root per environment, each with its own state (default: ${TERRAFORM_DEFAULTS.environments}). A Workers module environment of the same name gets its Worker shell there.`,
  topLevelEnvironment:
    "The environment root that also owns the top-level Workers (<workerName>, what a deploy without --env releases) and whose outputs feed the bare db.hyperdriveIds and storage.r2Buckets entries (default: none).",
  stateBackend: `Where each environment root keeps its state: ${ADAPTER_SUMMARIES.stateBackend} (default: ${TERRAFORM_DEFAULTS.stateBackend}).`,
  stateBucket: `The state bucket (default: <namePrefix>-${STATE_BUCKET_SUFFIX}).`,
  stateScope: `Which state bucket each environment uses, with <env>:<value> overrides: shared (the one bucket, reached with one read-only and one read-write key for every root) or environment (a bucket of its own, <stateBucket>-<env>, with its own keys, so one root's keys cannot read another's state); environment needs stateBackend r2 (default: ${TERRAFORM_DEFAULTS.stateScope}).`,
  retainedState:
    "Environments whose own state bucket left bootstrap's config (stateScope back to shared, the environment dropped, or stateBackend no longer r2): bootstrap keeps a removed block for it, so its next apply lets go of the bucket and the state in it instead of destroying them. anbase adds an entry when a bucket leaves and drops it when the bucket comes back; drop it yourself once that apply has run (default: none).",
  stateKeyPrefix: `Prefix of each root's state key, <prefix>/<env>/${STATE_KEY_FILE}, for a bucket several projects share (default: none).`,
  edge: `Where the Workers run: ${ADAPTER_SUMMARIES.edge} (default: ${TERRAFORM_DEFAULTS.edge}).`,
  database: `Where each environment's Postgres runs: ${ADAPTER_SUMMARIES.database} (default: ${TERRAFORM_DEFAULTS.database}).`,
  region: `Regions per target, for every environment (<target>:<region>) or one (<target>:<env>:<region>), target one of ${REGION_TARGET_NAMES.join(", ")}; ${STATE_REGION_TARGET} is the state bucket's (default: none, each provider's own; the S3 backend then reads AWS_REGION).`,
  namePrefix:
    "Prefix of every resource name: <prefix>-<env> for the Neon project and Hyperdrive, <prefix>-<env>-<r2BucketSuffix> for a bucket storage does not name, <prefix>-<job> for each token (default: the app name).",
  tokens: `The token jobs bootstrap issues, one of ${TOKEN_JOBS.join(", ")}; <job>:<env> issues one for that environment where the edge adapter allows it. A list must include every job the roots use (default: the jobs the roots use, plus the adapter's CI jobs).`,
  extraTokens: `Tokens bootstrap issues besides the adapter's own jobs, for resources the project manages in its own .tf files (DNS records, Worker routes, email sending): <job> for every environment or <job>:<env> for one, each job lowercase letters, digits and _, with its groups in tokenPolicies. The token is <namePrefix>-<job> and its keys-dir file CLOUDFLARE_<JOB>_API_TOKEN (default: none).`,
  tokenPolicies: `Permission groups added to a token, <job>:account:<group>, <job>:zone:<zone name>:<group> or <job>:bucket:[<jurisdiction>/]<bucket>:<group>, e.g. workers:zone:example.com:Workers Routes Write or media:bucket:app-media:${R2_BUCKET_PERMISSION_GROUPS.write}; job one of the issued jobs (tokens and extraTokens). A bucket scope takes ${R2_BUCKET_PERMISSION_GROUPS.read} or ${R2_BUCKET_PERMISSION_GROUPS.write}, and bin/write-token-keys then also writes the token's R2 S3 key pair, CLOUDFLARE_<JOB>_ACCESS_KEY_ID and CLOUDFLARE_<JOB>_SECRET_ACCESS_KEY. Group names are Cloudflare's (developers.cloudflare.com/fundamentals/api/reference/permissions/) (default: none).`,
  keysDir: `Directory the scripts read and write credentials in, one file each, mode 600; <keysPrefix>KEYS_DIR overrides it per run (default: ${TERRAFORM_DEFAULTS.keysDir}).`,
  keysPrefix:
    "Prefix of every credential file, .<keysPrefix><NAME> (default: the app name in capitals, then _).",
  rootTokenFile: `The file holding the owner's Cloudflare root token, which only bootstrap reads (default: ${TERRAFORM_DEFAULTS.rootTokenFile}).`,
  terraformBinary: `The command the scripts run, e.g. tofu (default: ${TERRAFORM_DEFAULTS.terraformBinary}).`,
  appRole:
    "The Postgres role Terraform creates with a login and a generated password, and that Hyperdrive connects as; grants come from the db module's migrations (default: db.appRole; with neither, Hyperdrive connects as the Neon owner).",
  terraformVersion: `required_version of every root (default: ${TERRAFORM_DEFAULTS.terraformVersion}).`,
  providerVersions: `Provider version constraints that replace the defaults (${PROVIDER_NAMES.map((name) => `${name} ${PROVIDER_DEFAULTS[name]?.version}`).join(", ")}).`,
  providerSources: `Provider sources that replace the defaults (${PROVIDER_NAMES.map((name) => `${name} ${PROVIDER_DEFAULTS[name]?.source}`).join(", ")}), for another publisher or a private mirror.`,
  postgresVersion: `Postgres major version of each Neon project, ${POSTGRES_VERSION_RANGE.min}-${POSTGRES_VERSION_RANGE.max}, with <env>:<version> overrides; changing it replaces the project (default: ${TERRAFORM_DEFAULTS.postgresVersion}).`,
  neonOrgId:
    "The Neon organization that owns the projects (default: none, the API key's own account).",
  neonProjectName:
    "Name of an environment's Neon project, <env>:<name> per environment, e.g. to keep an adopted project's own name (default: <namePrefix>-<env>).",
  neonDatabaseName:
    "The database each Neon project is created with, and that Hyperdrive and the owner URL connect to, a bare name for every environment plus <env>:<name> to override one; changing it replaces the project (default: db.database, else app).",
  neonBranchName:
    "Name of each Neon project's default branch, a bare name for every environment plus <env>:<name> to override one (default: the environment's name).",
  neonOwnerRole:
    "The role that owns the database, which migrations run as (default: <database>_owner).",
  neonComputeUnits:
    "Autoscaling limits of each Neon project and its primary compute, <min>-<max> compute units (default: Neon's).",
  neonHistoryRetentionSeconds:
    "Point-in-time restore window of each Neon project, in seconds (default: Neon's).",
  preventDestroy: `lifecycle.prevent_destroy on the Neon projects and the app buckets, with <env>:<value> overrides; a part that leaves a guarded environment's config is left in place and no longer managed, never destroyed, unless release names it. The state bucket is guarded while any environment is, or as ${STATE_REGION_TARGET}:<value> says (default: ${TERRAFORM_DEFAULTS.preventDestroy}).`,
  hyperdriveCaching: `Let Hyperdrive cache query results, with <env>:<value> overrides (default: ${TERRAFORM_DEFAULTS.hyperdriveCaching}).`,
  r2BucketSuffix: `Last part of a derived bucket name, <namePrefix>-<env>-<suffix>; a bucket storage.r2Buckets names keeps that name (default: ${TERRAFORM_DEFAULTS.r2BucketSuffix}).`,
  r2Buckets:
    "R2 buckets an environment root creates on its own, apart from storage's, for any backend (a Container, a Bun server): <env>:<bucket>[:<location>[:<jurisdiction>]], location defaulting to the root's r2 region; each is the part r2/<bucket>, and a name is unique on the account, so each environment needs its own (default: none).",
  r2Cors: `CORS rules of a bucket a root creates (one r2Buckets lists, or the root's storage bucket), ${RULE_ENTRY_SEPARATOR}-separated: <env>:<bucket>:<methods>:<origins>, e.g. prd:app-media:GET,HEAD:https://example.com, so a browser can read objects through signed URLs; one rule per entry, and listing any replaces the bucket's whole CORS policy (default: none).`,
  r2CorsHeaders: `Request headers every CORS rule of a bucket allows, ${RULE_ENTRY_SEPARATOR}-separated: <env>:<bucket>:<headers>, e.g. prd:app-media:content-type for browser uploads (default: none).`,
  r2CorsExposeHeaders: `Response headers every CORS rule of a bucket lets the page read, ${RULE_ENTRY_SEPARATOR}-separated: <env>:<bucket>:<headers>, e.g. prd:app-media:ETag, which a browser multipart upload through presigned URLs needs (default: none).`,
  r2CorsMaxAge:
    "How long a browser may cache a bucket's CORS preflight, <env>:<bucket>:<seconds> (default: none, the browser's own).",
  r2Lifecycle:
    "Delete objects of a bucket a root creates (one r2Buckets lists, or the root's storage bucket) after a number of days: <env>:<bucket>:<prefix>:<days>, e.g. prd:app-media:tmp/:1 (an empty prefix covers every object). A bucket with rules also gets a rule that aborts unfinished multipart uploads after r2MultipartAbortDays, since a lifecycle policy replaces R2's own (default: none).",
  r2MultipartAbortDays: `Days after which a bucket with lifecycle rules aborts an unfinished multipart upload: a bare value for every such bucket, plus <env>:<bucket>:<days> for one (default: ${R2_MULTIPART_ABORT_DAYS}, R2's own default rule).`,
  retained: `Parts that left an environment root's config while their resources may still be in state, <env>:<part>, part one of ${ALL_PARTS.join(", ")} (a Worker is workers/<worker name>): the root keeps their provider configuration and a removed block, so the next apply stops managing them without destroying them (or destroys them, per release). anbase adds an entry when a part leaves and drops it when the part comes back; drop it yourself once that apply has run (default: none).`,
  imports: `Resources that already exist and that a root adopts instead of creating: <env>:<part>, or <env>:<part>=<id> where the part's import id needs one (neon: the project id, hyperdrive: the config id); the root gets an import block, so its next plan lists each as "will be imported". Parts: ${ALL_PARTS.join(", ")} (a Worker is workers/<worker name>, whose id defaults to its name) (default: none).`,
  bootstrapImports: `Resources bootstrap adopts instead of creating: state (the shared state bucket), state/<env> (an environment's own), token/<key> or state-token/<key> with =<token id> (default: none).`,
  extraRoots: `Terraform roots the project keeps by hand next to the generated ones, <name>:<path under dir>, e.g. dns:envs/dns; CI plans and applies them like the environment roots (default: none).`,
  release: `Kept parts to destroy instead of leaving in place, <env>:<part>, each also listed in retained: their removed block says destroy = true. A guarded environment's parts are never destroyed otherwise (default: none).`,
};

function textSpec(key: TextAnswer): AnswerSpec {
  return {
    kind: "text",
    ...TEXT_RULES[key],
    description: DESCRIPTIONS[key],
    default: TERRAFORM_DEFAULTS[key],
  };
}

function choiceSpec(key: ChoiceAnswer): AnswerSpec {
  return {
    kind: "choice",
    values: CHOICE_ANSWERS[key],
    description: DESCRIPTIONS[key],
    default: TERRAFORM_DEFAULTS[key],
  };
}

function isChoice(key: TerraformAnswerKey): key is ChoiceAnswer {
  return key in CHOICE_ANSWERS;
}

function isAnswerKey(key: string): key is TerraformAnswerKey {
  return key in TERRAFORM_DEFAULTS;
}

function buildSpecs(): AnswerSpecs {
  const specs: Record<string, AnswerSpec> = {};
  for (const key of Object.keys(TERRAFORM_DEFAULTS)) {
    if (!isAnswerKey(key)) continue;
    specs[key] = isChoice(key) ? choiceSpec(key) : textSpec(key);
  }
  return specs;
}

export const terraformAnswerSpecs: AnswerSpecs = buildSpecs();

/**
 * Checks recorded terraform answers with the rules every recorded answer is
 * checked by (`checkAnswerValues`), so a module reading them refuses exactly
 * what `anbase add` and `anbase remove` refuse before writing anything.
 */
export function checkTerraformAnswers(
  answers: Answers,
  manifest?: Manifest,
): void {
  checkAnswerValues(
    { id: TERRAFORM_MODULE_ID, answerSpecs: terraformAnswerSpecs },
    answers,
    manifest,
  );
}
