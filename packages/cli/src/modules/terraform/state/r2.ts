import type { BootstrapContribution } from "../adapter";
import {
  ACCOUNT_ID,
  ACCOUNT_ID_KEY,
  ACCOUNT_ID_VARIABLE,
  type AccountToken,
  accountScopedId,
  bucketImportId,
  CLOUDFLARE_BOOTSTRAP_BASE,
  CLOUDFLARE_PROVIDER,
  CLOUDFLARE_PROVIDERS,
  cloudflareCredentials,
  R2_BUCKET_PERMISSION_GROUPS,
  R2_LOCATIONS,
  tokenBlocks,
  tokenResource,
} from "../cloudflare-account";
import {
  attr,
  block,
  comment,
  expr,
  type HclBlock,
  type HclItem,
  sections,
} from "../hcl";
import {
  IMPORT_ANSWERS,
  type ImportTarget,
  noId,
  requiredId,
} from "../imports";
import { stateKey } from "../naming";
import { mergeParts, NO_PARTS, output, type RootParts } from "../parts";
import type { TerraformSettings } from "../settings";
import { isolatedStateEnvironments, ownStateBucket } from "../state-scope";
import {
  ACCESS_KEY_ID_SUFFIX,
  bucketLabel,
  SECRET_ACCESS_KEY_SUFFIX,
  STATE_TOKEN_ACCESS,
  type StateBucket,
  type StateTokenAccess,
  stateBuckets,
  stateKeyPrefix,
  stateKeys,
  stateTokenKey,
} from "./r2-buckets";
import type { StateBackendAdapter } from "./state-backend-port";

const TOKEN_GROUP = "state";
const CREDENTIALS_OUTPUT = `${TOKEN_GROUP}_credentials`;

const STATE_PERMISSION_GROUPS = {
  ro: R2_BUCKET_PERMISSION_GROUPS.read,
  rw: R2_BUCKET_PERMISSION_GROUPS.write,
} as const satisfies Record<StateTokenAccess, string>;

/** The shared bucket's keys-dir name prefixes. */
export const R2_STATE_KEY_PREFIXES = {
  ro: stateKeyPrefix("ro"),
  rw: stateKeyPrefix("rw"),
} as const;

/** The shared bucket's keys-dir names; bin/tf reads the rw names, which CI may fill with the ro values. */
export const R2_STATE_KEYS = stateKeys();

// Terraform's S3 backend against R2
// (developers.cloudflare.com/terraform/advanced-topics/remote-backend/); the
// endpoint is account-specific, so bin/tf sets it as AWS_ENDPOINT_URL_S3.
const R2_BACKEND_REGION = "auto";

function bucketFor(settings: TerraformSettings, environment: string): string {
  const own = isolatedStateEnvironments(settings).includes(environment);
  return own
    ? ownStateBucket(settings.stateBucket, environment)
    : settings.stateBucket;
}

function backendBlock(
  settings: TerraformSettings,
  environment: string,
): HclBlock {
  return block(
    "backend",
    ["s3"],
    [
      attr("bucket", bucketFor(settings, environment)),
      attr("key", stateKey(settings, environment)),
      attr("region", R2_BACKEND_REGION),
      attr("use_lockfile", true),
      attr("use_path_style", true),
      attr("skip_credentials_validation", true),
      attr("skip_metadata_api_check", true),
      attr("skip_region_validation", true),
      attr("skip_requesting_account_id", true),
      attr("skip_s3_checksum", true),
    ],
  );
}

function bucketResource(label: string): string {
  return `cloudflare_r2_bucket.${label}`;
}

function bucketBlock(settings: TerraformSettings, bucket: StateBucket) {
  return block(
    "resource",
    ["cloudflare_r2_bucket", bucket.label],
    sections(
      [
        attr("account_id", ACCOUNT_ID),
        attr("name", bucket.name),
        attr("location", settings.stateRegion),
      ],
      bucket.guarded
        ? [block("lifecycle", [], [attr("prevent_destroy", true)])]
        : [],
    ),
  );
}

function bucketScope(bucket: StateBucket): string {
  const resource = bucketResource(bucket.label);
  return `jsonencode({ "com.cloudflare.edge.r2.bucket.\${var.${ACCOUNT_ID_VARIABLE}}_\${${resource}.jurisdiction}_\${${resource}.name}" = "*" })`;
}

function stateTokens(
  settings: TerraformSettings,
  bucket: StateBucket,
): AccountToken[] {
  return STATE_TOKEN_ACCESS.map((access) => {
    const key = stateTokenKey(access, bucket.environment);
    return {
      key,
      name: `${settings.namePrefix}-${bucket.label.replaceAll("_", "-")}-${access}`,
      policies: { [bucket.label]: [STATE_PERMISSION_GROUPS[access]] },
    };
  });
}

// R2 S3 credentials derive from a token: key id = token id, secret =
// sha256(token value) (developers.cloudflare.com/r2/api/tokens/).
const STATE_CREDENTIALS = `{
    for key, token in ${tokenResource(TOKEN_GROUP)} : key => {
      access_key_id     = token.id
      secret_access_key = token.value == null ? null : sha256(token.value)
    }
  }`;

const WRITE_STATE_KEY = `write_state_key() {
  local access="$1" prefix="$2"
  if ! jq -e ".${CREDENTIALS_OUTPUT}.value.$access.secret_access_key != null" <<<"$outputs" >/dev/null; then
    echo "skipped $keys_dir/.$(key_name "$prefix")_* (no value in state, e.g. an imported token)"
    return
  fi
  write_key "\${prefix}${ACCESS_KEY_ID_SUFFIX}" ".${CREDENTIALS_OUTPUT}.value.$access.access_key_id"
  write_key "\${prefix}${SECRET_ACCESS_KEY_SUFFIX}" ".${CREDENTIALS_OUTPUT}.value.$access.secret_access_key"
}`;

function keyScript(buckets: readonly StateBucket[]): string {
  const lines = buckets.flatMap((bucket) =>
    STATE_TOKEN_ACCESS.map(
      (access) =>
        `write_state_key ${stateTokenKey(access, bucket.environment)} ${stateKeyPrefix(access, bucket.environment)}`,
    ),
  );
  return [WRITE_STATE_KEY, "", ...lines].join("\n");
}

const STATE_IMPORT = "state";
const STATE_TOKEN_IMPORT_PREFIX = "state-token/";

function bucketImportItem(bucket: StateBucket): string {
  return bucket.environment === undefined
    ? STATE_IMPORT
    : `${STATE_IMPORT}/${bucket.environment}`;
}

/** `bootstrapImports` entries for the state buckets and their tokens. */
function stateImports(
  settings: TerraformSettings,
  buckets: readonly StateBucket[],
): Map<string, ImportTarget> {
  const out = new Map<string, ImportTarget>();
  const tokenKeys = buckets.flatMap((bucket) =>
    STATE_TOKEN_ACCESS.map((access) =>
      stateTokenKey(access, bucket.environment),
    ),
  );
  for (const { item, id } of settings.bootstrapImports) {
    const bucket = buckets.find((entry) => bucketImportItem(entry) === item);
    if (bucket !== undefined) {
      noId(IMPORT_ANSWERS.bootstrap, item, id);
      out.set(item, {
        to: bucketResource(bucket.label),
        id: bucketImportId(bucket.name, undefined),
      });
      continue;
    }
    const key = item.slice(STATE_TOKEN_IMPORT_PREFIX.length);
    const isStateToken =
      item.startsWith(STATE_TOKEN_IMPORT_PREFIX) && tokenKeys.includes(key);
    if (!isStateToken) continue;
    const tokenId = requiredId(IMPORT_ANSWERS.bootstrap, item, id, "token id");
    out.set(item, {
      to: `${tokenResource(TOKEN_GROUP)}["${key}"]`,
      id: accountScopedId(tokenId),
    });
  }
  return out;
}

function bootstrap(settings: TerraformSettings): BootstrapContribution {
  const buckets = stateBuckets(settings);
  const set = tokenBlocks({
    group: TOKEN_GROUP,
    tokens: buckets.flatMap((bucket) => stateTokens(settings, bucket)),
    scopes: Object.fromEntries(
      buckets.map((bucket) => [bucket.label, bucketScope(bucket)]),
    ),
  });
  return {
    parts: mergeParts(CLOUDFLARE_BOOTSTRAP_BASE, {
      ...NO_PARTS,
      main: [
        comment(
          "Holds every environment's state, so it cannot live in that state itself: this root's state stays local.",
        ),
        ...buckets.map((bucket) => bucketBlock(settings, bucket)),
        ...retainedBuckets(settings),
      ],
      outputs: [
        ...set.outputs,
        output(CREDENTIALS_OUTPUT, STATE_CREDENTIALS, true),
      ],
      files: { "state-tokens.tf": set.items },
    }),
    keyScript: keyScript(buckets),
    secretOutputs: [CREDENTIALS_OUTPUT],
    imports: stateImports(settings, buckets),
  };
}

function stateEnvironment(settings: TerraformSettings): string {
  const isolated = isolatedStateEnvironments(settings);
  const shared = R2_STATE_KEY_PREFIXES.rw;
  if (!isolated.length) {
    return `# The state keys are scoped to the state bucket, so they cannot exist before bootstrap has been applied.
if has_key ${R2_STATE_KEYS.rw.accessKeyId} && has_key ${R2_STATE_KEYS.rw.secretAccessKey}; then
  AWS_ACCESS_KEY_ID="$(key ${R2_STATE_KEYS.rw.accessKeyId})"
  AWS_SECRET_ACCESS_KEY="$(key ${R2_STATE_KEYS.rw.secretAccessKey})"
  export AWS_ACCESS_KEY_ID AWS_SECRET_ACCESS_KEY
fi`;
  }
  const cases = isolated.map(
    (environment) =>
      `  ${environment}) state_key=${stateKeyPrefix("rw", environment)} ;;`,
  );
  return `# A root with its own state bucket reads its own keys. The keys are scoped to their bucket, so they cannot exist before bootstrap has been applied.
state_key=${shared}
case "$root_environment" in
${cases.join("\n")}
esac
if has_key "\${state_key}${ACCESS_KEY_ID_SUFFIX}" && has_key "\${state_key}${SECRET_ACCESS_KEY_SUFFIX}"; then
  AWS_ACCESS_KEY_ID="$(key "\${state_key}${ACCESS_KEY_ID_SUFFIX}")"
  AWS_SECRET_ACCESS_KEY="$(key "\${state_key}${SECRET_ACCESS_KEY_SUFFIX}")"
  export AWS_ACCESS_KEY_ID AWS_SECRET_ACCESS_KEY
fi`;
}

// The rw keys are what plan and apply use locally; CI plans map the ro ones to the same names.
function tfEnvironment(settings: TerraformSettings): string[] {
  const endpoint = `require_key ${ACCOUNT_ID_KEY}
AWS_ENDPOINT_URL_S3="https://$(key ${ACCOUNT_ID_KEY}).r2.cloudflarestorage.com"
export AWS_ENDPOINT_URL_S3`;
  return [
    ...cloudflareCredentials(settings),
    `${endpoint}\n${stateEnvironment(settings)}`,
  ];
}

function removedBucket(label: string, destroy: boolean): HclBlock {
  return block(
    "removed",
    [],
    [
      attr("from", expr(bucketResource(label))),
      block("lifecycle", [], [attr("destroy", destroy)]),
    ],
  );
}

// An environment's own bucket that left the config holds that root's state:
// bootstrap lets go of it, never destroys it.
function retainedBuckets(settings: TerraformSettings): HclItem[] {
  if (!settings.retainedState.length) return [];
  return [
    comment(
      "State buckets of environments in terraform.retainedState: let go of, never destroyed, since they may still hold state.",
    ),
    ...settings.retainedState.map((environment) =>
      removedBucket(bucketLabel(environment), false),
    ),
  ];
}

// After a switch to another backend, bootstrap still holds the buckets in its
// state; without these blocks its next apply would destroy them. A no-op for
// a bucket that was never created.
function released(settings: TerraformSettings): RootParts {
  return {
    ...NO_PARTS,
    providers: [CLOUDFLARE_PROVIDER],
    main: [
      comment(
        "The state bucket of an earlier stateBackend=r2: let go of, kept in place while guarded.",
      ),
      removedBucket(bucketLabel(), !settings.stateBucketGuarded),
      ...retainedBuckets(settings),
    ],
  };
}

function rootStateKeys(settings: TerraformSettings, environment: string) {
  const own = isolatedStateEnvironments(settings).includes(environment);
  return own ? stateKeys(environment) : stateKeys();
}

export const r2StateBackend: StateBackendAdapter = {
  summary:
    "a bucket bootstrap creates, reached through the S3 backend with a read-only and a read-write key scoped to it; stateScope=environment gives an environment a bucket and keys of its own",
  ownBuckets: true,
  providers: CLOUDFLARE_PROVIDERS,
  regionValues: R2_LOCATIONS,
  backendBlock,
  bootstrap,
  released,
  tfEnvironment,
  stateKeys: rootStateKeys,
};
