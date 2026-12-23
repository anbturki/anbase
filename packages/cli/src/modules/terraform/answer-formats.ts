import {
  IDENTIFIER_FORMAT,
  IDENTIFIER as IDENTIFIER_PATTERN,
  OPTIONAL_IDENTIFIER,
} from "../db/app-role-answers";
import { R2_JURISDICTIONS } from "../workers/bindings";
import { ENVIRONMENT_PATTERN } from "../workers/name";
import { PART_INSTANCE_SEPARATOR } from "./adapter";
import type { TextAnswer } from "./answers";
import {
  ALL_PARTS,
  PROVIDER_NAMES,
  REGION_TARGET_NAMES,
  REGION_TARGETS,
} from "./catalog";
import {
  R2_CORS_MAX_AGE_MAX,
  R2_CORS_METHODS,
  R2_CORS_ORIGIN_SOURCE,
  R2_DAYS_DIGITS,
  R2_LOCATIONS,
  RULE_ENTRY_SEPARATOR,
  STATE_SCOPES,
} from "./constants";

export const POSTGRES_VERSION_RANGE = { min: 14, max: 18 } as const;

const SEGMENT = "(?!\\.{1,2}(?:/|$))[A-Za-z0-9._-]+";
const PATH = `${SEGMENT}(?:/${SEGMENT})*`;
const RELATIVE_PATH = new RegExp(`^${PATH}$`);
const OPTIONAL_RELATIVE_PATH = new RegExp(`^(?:${PATH})?$`);
const RELATIVE_PATH_FORMAT =
  "a relative path: letters, digits, . _ - separated by /, with no . or .. segment";

// Rendered into bash inside double quotes, so only characters with no shell meaning.
const LOCAL_PATH = new RegExp(`^~?(?:/${SEGMENT})+$`);
const LOCAL_PATH_FORMAT =
  "an absolute path or one under ~/: letters, digits, . _ - separated by /, with no . or .. segment";
const COMMAND = new RegExp(`^(?:~?/)?${PATH}$`);
const COMMAND_FORMAT =
  "a command on PATH (e.g. tofu) or an absolute or ~/ path to one: letters, digits, . _ - separated by /";

const ENVIRONMENT = ENVIRONMENT_PATTERN.source.slice(1, -1);
const ENVIRONMENT_LIST = new RegExp(`^${ENVIRONMENT}(?:,${ENVIRONMENT})*$`);
const ENVIRONMENT_LIST_FORMAT =
  "a comma-separated list of at least one lowercase name (letters, digits, inner dashes)";
const OPTIONAL_ENVIRONMENT = new RegExp(`^(?:${ENVIRONMENT})?$`);

const NAME = "[a-z0-9]+(?:-[a-z0-9]+)*";
const NAME_PATTERN = new RegExp(`^${NAME}$`);
const OPTIONAL_NAME = new RegExp(`^(?:${NAME})?$`);
export const NAME_FORMAT = "lowercase letters, digits and inner dashes";

// R2's bucket name rule (developers.cloudflare.com/r2/buckets/create-buckets/),
// which S3's allows too.
export const BUCKET_NAME_MAX = 63;
const BUCKET = `[a-z0-9][a-z0-9-]{1,${BUCKET_NAME_MAX - 2}}[a-z0-9]`;
export const BUCKET_PATTERN = new RegExp(`^${BUCKET}$`);
export const BUCKET_FORMAT = `lowercase letters, digits and hyphens, 3-${BUCKET_NAME_MAX} characters, no hyphen at either end`;
const OPTIONAL_BUCKET = new RegExp(`^(?:${BUCKET})?$`);

const KEYS_PREFIX = /^(?:[A-Z][A-Z0-9_]*)?$/;

const CONSTRAINT = "(?:(?:~>|>=|<=|!=|=|>|<) ?)?[0-9]+(?:\\.[0-9]+){0,2}";
const TERRAFORM_VERSION = new RegExp(`^${CONSTRAINT}(?:, ?${CONSTRAINT})*$`);
const VERSION_FORMAT =
  "a Terraform version constraint, e.g. >= 1.11 or ~> 5.25, several joined by ', '";

const PROVIDER = `(?:${PROVIDER_NAMES.join("|")})`;
const SOURCE = "(?:[a-z0-9.-]+/)?[a-z0-9-]+/[a-z0-9-]+";

function list(entry: string): RegExp {
  return new RegExp(`^(?:${entry}(?:,${entry})*)?$`);
}

const REGION_VALUE = "[a-z0-9]+(?:-[a-z0-9]+)*";
const REGION_ENTRY = `(?:${REGION_TARGET_NAMES.join("|")}):(?:${ENVIRONMENT}:)?${REGION_VALUE}`;

function regionValuesNote(): string {
  const notes: string[] = [];
  for (const [target, values] of Object.entries(REGION_TARGETS)) {
    if (values !== undefined)
      notes.push(`${target} takes ${values.join(", ")}`);
  }
  return notes.map((note) => `; ${note}`).join("");
}

const PER_ENVIRONMENT_NOTE =
  "a bare value for every environment, plus <env>:<value> to override one";

function perEnvironment(value: string): RegExp {
  return list(`(?:${ENVIRONMENT}:)?${value}`);
}

const BOOLEAN = "(?:true|false)";
const STATE_SCOPE_VALUE = `(?:${STATE_SCOPES.join("|")})`;

const PART = `(?:${ALL_PARTS.join("|")})(?:${PART_INSTANCE_SEPARATOR}[a-z0-9]+(?:-[a-z0-9]+)*)?`;

/** A job a token answer can name: lowercase letters, digits and _, since it names a keys-dir file and a variable. */
export const TOKEN_JOB = "[a-z][a-z0-9_]*";
/** A DNS zone name, e.g. example.com. */
export const ZONE =
  "[a-z0-9](?:[a-z0-9-]*[a-z0-9])?(?:\\.[a-z0-9](?:[a-z0-9-]*[a-z0-9])?)+";
/** A Cloudflare permission group name, e.g. Workers Routes Write. */
const PERMISSION_GROUP = "[A-Za-z0-9][A-Za-z0-9 ._()/&-]*";
/** An import id a provider takes: letters, digits, . _ -. */
export const IMPORT_ID = "[A-Za-z0-9._-]+";

const IDENTIFIER = IDENTIFIER_PATTERN.source.slice(1, -1);
const NEON_BRANCH = "[A-Za-z0-9_-]+";
// A Neon project name sits in a comma-separated answer and an HCL string.
const NEON_PROJECT = "[A-Za-z0-9][A-Za-z0-9 ._-]*";

/** A bucket a token policy scopes to: `<bucket>`, or `<jurisdiction>/<bucket>` for one in a jurisdiction. */
const BUCKET_SCOPE = `bucket:(?:(?:${R2_JURISDICTIONS.join("|")})/)?${BUCKET}`;
const HEADERS_FORMAT =
  "headers comma-separated header names (letters, digits, -) or *";

const CORS_METHOD = `(?:${R2_CORS_METHODS.join("|")})`;
const CORS_ORIGIN = R2_CORS_ORIGIN_SOURCE;
const CORS_HEADER = "(?:\\*|[A-Za-z0-9-]+)";
// Characters S3 calls safe in an object key, so no separator of the answer.
const OBJECT_PREFIX = "[A-Za-z0-9!_.*'()/-]*";
const DAYS = `[1-9][0-9]{0,${R2_DAYS_DIGITS - 1}}`;
const DAYS_MAX = 10 ** R2_DAYS_DIGITS - 1;
const SECONDS = "[0-9]{1,6}";
const JURISDICTION = `(?:${R2_JURISDICTIONS.join("|")})`;

function ruleList(entry: string): RegExp {
  return new RegExp(`^(?:${entry}(?:${RULE_ENTRY_SEPARATOR}${entry})*)?$`);
}

const BUCKET_FIELDS = `${ENVIRONMENT}:${BUCKET}`;

const PART_ENTRIES = {
  pattern: list(
    `${ENVIRONMENT}:(?:${ALL_PARTS.join("|")})(?:${PART_INSTANCE_SEPARATOR}[a-z0-9]+(?:-[a-z0-9]+)*)?`,
  ),
  format: `empty or a comma-separated list of <env>:<part> or <env>:<part>${PART_INSTANCE_SEPARATOR}<instance>, part one of ${ALL_PARTS.join(", ")}`,
};

/** The pattern and message of each text answer, which both --answer and a recorded answer are checked against. */
export const TEXT_RULES = {
  dir: { pattern: RELATIVE_PATH, format: RELATIVE_PATH_FORMAT },
  envsDir: { pattern: RELATIVE_PATH, format: RELATIVE_PATH_FORMAT },
  environments: { pattern: ENVIRONMENT_LIST, format: ENVIRONMENT_LIST_FORMAT },
  topLevelEnvironment: {
    pattern: OPTIONAL_ENVIRONMENT,
    format: "empty or one of terraform.environments",
  },
  stateBucket: {
    pattern: OPTIONAL_BUCKET,
    format: `empty or ${BUCKET_FORMAT}`,
  },
  stateKeyPrefix: {
    pattern: OPTIONAL_RELATIVE_PATH,
    format: `empty or ${RELATIVE_PATH_FORMAT}`,
  },
  stateScope: {
    pattern: perEnvironment(STATE_SCOPE_VALUE),
    format: `${PER_ENVIRONMENT_NOTE}, each ${STATE_SCOPES.join(" or ")} (e.g. shared,prd:environment)`,
  },
  retainedState: {
    pattern: list(ENVIRONMENT),
    format: "empty or a comma-separated list of environment names",
  },
  region: {
    pattern: list(REGION_ENTRY),
    format: `a comma-separated list of <target>:<region> or <target>:<env>:<region>, target one of ${REGION_TARGET_NAMES.join(", ")}${regionValuesNote()}`,
  },
  namePrefix: { pattern: OPTIONAL_NAME, format: `empty or ${NAME_FORMAT}` },
  tokens: {
    pattern: list(`[a-z][a-z0-9-]*(?::${ENVIRONMENT})?`),
    format:
      "empty (derived from the resources) or a comma-separated list of <job> or <job>:<env>",
  },
  keysDir: { pattern: LOCAL_PATH, format: LOCAL_PATH_FORMAT },
  keysPrefix: {
    pattern: KEYS_PREFIX,
    format:
      "empty or uppercase letters, digits and underscores, starting with a letter",
  },
  rootTokenFile: { pattern: LOCAL_PATH, format: LOCAL_PATH_FORMAT },
  terraformBinary: { pattern: COMMAND, format: COMMAND_FORMAT },
  appRole: {
    pattern: OPTIONAL_IDENTIFIER,
    format: `empty or ${IDENTIFIER_FORMAT}`,
  },
  terraformVersion: { pattern: TERRAFORM_VERSION, format: VERSION_FORMAT },
  providerVersions: {
    pattern: list(`${PROVIDER}:${CONSTRAINT}`),
    format: `a comma-separated list of <provider>:<constraint>, provider one of ${PROVIDER_NAMES.join(", ")}, each a single constraint such as ~> 5.26`,
  },
  providerSources: {
    pattern: list(`${PROVIDER}:${SOURCE}`),
    format: `a comma-separated list of <provider>:<source>, provider one of ${PROVIDER_NAMES.join(", ")}, each source [<host>/]<namespace>/<type>`,
  },
  postgresVersion: {
    pattern: perEnvironment("[0-9]{2}"),
    format: `${PER_ENVIRONMENT_NOTE}, each a Postgres major version from ${POSTGRES_VERSION_RANGE.min} to ${POSTGRES_VERSION_RANGE.max} (e.g. 17,prd:16)`,
  },
  neonOrgId: {
    pattern: /^(?:[A-Za-z0-9-]+)?$/,
    format: "empty or a Neon organization id (letters, digits, dashes)",
  },
  neonBranchName: {
    pattern: perEnvironment(NEON_BRANCH),
    format: `empty, or ${PER_ENVIRONMENT_NOTE}, each letters, digits, _ and - (e.g. main,prd:production)`,
  },
  neonProjectName: {
    pattern: list(`${ENVIRONMENT}:${NEON_PROJECT}`),
    format:
      "empty or a comma-separated list of <env>:<name>, name letters, digits, spaces, . _ and -, starting with a letter or digit",
  },
  neonOwnerRole: {
    pattern: OPTIONAL_IDENTIFIER,
    format: `empty or ${IDENTIFIER_FORMAT}`,
  },
  neonComputeUnits: {
    pattern: perEnvironment("[0-9]+(?:\\.[0-9]+)?-[0-9]+(?:\\.[0-9]+)?"),
    format: `${PER_ENVIRONMENT_NOTE}, each <min>-<max> compute units (e.g. 0.25-1,prd:1-4), or empty for Neon's default`,
  },
  neonHistoryRetentionSeconds: {
    pattern: perEnvironment("[0-9]+"),
    format: `${PER_ENVIRONMENT_NOTE}, each a number of seconds (e.g. 86400,prd:604800), or empty for Neon's default`,
  },
  preventDestroy: {
    pattern: perEnvironment(BOOLEAN),
    format: `${PER_ENVIRONMENT_NOTE}, each true or false (e.g. true,dev:false)`,
  },
  hyperdriveCaching: {
    pattern: perEnvironment(BOOLEAN),
    format: `${PER_ENVIRONMENT_NOTE}, each true or false (e.g. false,prd:true)`,
  },
  r2BucketSuffix: { pattern: NAME_PATTERN, format: NAME_FORMAT },
  retained: PART_ENTRIES,
  release: PART_ENTRIES,
  imports: {
    pattern: list(`${ENVIRONMENT}:${PART}(?:=${IMPORT_ID})?`),
    format: `empty or a comma-separated list of <env>:<part> or <env>:<part>=<import id>, part one of ${ALL_PARTS.join(", ")} (a Worker is workers/<worker name>)`,
  },
  bootstrapImports: {
    pattern: list(
      `(?:state(?:/${ENVIRONMENT})?|(?:token|state-token)/${TOKEN_JOB})(?:=${IMPORT_ID})?`,
    ),
    format:
      "empty or a comma-separated list of state, state/<env>, token/<key>=<token id> or state-token/<key>=<token id>",
  },
  extraRoots: {
    pattern: list(`${ENVIRONMENT}:${PATH}`),
    format: `empty or a comma-separated list of <name>:<path under dir>, name lowercase letters, digits and inner dashes, path ${RELATIVE_PATH_FORMAT}`,
  },
  extraTokens: {
    pattern: list(`${TOKEN_JOB}(?::${ENVIRONMENT})?`),
    format:
      "empty or a comma-separated list of <job> or <job>:<env>, job lowercase letters, digits and _",
  },
  tokenPolicies: {
    pattern: list(
      `${TOKEN_JOB}:(?:account|zone:${ZONE}|${BUCKET_SCOPE}):${PERMISSION_GROUP}`,
    ),
    format: `empty or a comma-separated list of <job>:account:<group>, <job>:zone:<zone name>:<group> or <job>:bucket:[<jurisdiction>/]<bucket>:<group>, group a Cloudflare permission group name such as DNS Write, jurisdiction one of ${R2_JURISDICTIONS.join(", ")}`,
  },
  neonDatabaseName: {
    pattern: perEnvironment(IDENTIFIER),
    format: `empty, or ${PER_ENVIRONMENT_NOTE}, each ${IDENTIFIER_FORMAT} (e.g. app,dev:legacy_app)`,
  },
  r2Buckets: {
    pattern: list(
      `${BUCKET_FIELDS}(?::(?:${R2_LOCATIONS.join("|")})?(?::${JURISDICTION})?)?`,
    ),
    format: `empty or a comma-separated list of <env>:<bucket>[:<location>[:<jurisdiction>]], bucket ${BUCKET_FORMAT}, location one of ${R2_LOCATIONS.join(", ")} or empty, jurisdiction one of ${R2_JURISDICTIONS.join(", ")}`,
  },
  r2Cors: {
    pattern: ruleList(
      `${BUCKET_FIELDS}:${CORS_METHOD}(?:,${CORS_METHOD})*:${CORS_ORIGIN}(?:,${CORS_ORIGIN})*`,
    ),
    format: `empty or a ${RULE_ENTRY_SEPARATOR}-separated list of <env>:<bucket>:<methods>:<origins>, methods comma-separated from ${R2_CORS_METHODS.join(", ")}, origins comma-separated http(s) origins with no path, or *`,
  },
  r2CorsHeaders: {
    pattern: ruleList(`${BUCKET_FIELDS}:${CORS_HEADER}(?:,${CORS_HEADER})*`),
    format: `empty or a ${RULE_ENTRY_SEPARATOR}-separated list of <env>:<bucket>:<headers>, ${HEADERS_FORMAT}`,
  },
  r2CorsExposeHeaders: {
    pattern: ruleList(`${BUCKET_FIELDS}:${CORS_HEADER}(?:,${CORS_HEADER})*`),
    format: `empty or a ${RULE_ENTRY_SEPARATOR}-separated list of <env>:<bucket>:<headers>, ${HEADERS_FORMAT}`,
  },
  r2CorsMaxAge: {
    pattern: list(`${BUCKET_FIELDS}:${SECONDS}`),
    format: `empty or a comma-separated list of <env>:<bucket>:<seconds>, seconds 0-${R2_CORS_MAX_AGE_MAX}`,
  },
  r2MultipartAbortDays: {
    pattern: list(`(?:${BUCKET_FIELDS}:)?${DAYS}`),
    format: `a bare number of days for every bucket with lifecycle rules, plus <env>:<bucket>:<days> for one, days 1-${DAYS_MAX}`,
  },
  r2Lifecycle: {
    pattern: list(`${BUCKET_FIELDS}:${OBJECT_PREFIX}:${DAYS}`),
    format: `empty or a comma-separated list of <env>:<bucket>:<prefix>:<days>, prefix empty (every object) or letters, digits and ! _ . * ' ( ) / -, days 1-${DAYS_MAX}`,
  },
} as const satisfies Readonly<
  Record<TextAnswer, { readonly pattern: RegExp; readonly format: string }>
>;
