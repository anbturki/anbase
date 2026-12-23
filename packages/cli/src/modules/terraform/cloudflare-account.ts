import type { ProviderSpecs } from "./adapter";
import {
  attr,
  BLANK,
  block,
  comment,
  expr,
  type HclAttribute,
  type HclItem,
  obj,
  sections,
} from "./hcl";
import { output, type RootParts, variable } from "./parts";
import {
  needsRootEnvironment,
  perEnvironmentRootTokens,
  rootEnvironmentScript,
} from "./root-environment";
import type { TerraformSettings } from "./settings";
import { shellPath } from "./shell";

export const CLOUDFLARE_PROVIDER = "cloudflare";

// The version an applied reference tree was planned and applied with.
export const CLOUDFLARE_PROVIDERS: ProviderSpecs = {
  [CLOUDFLARE_PROVIDER]: {
    source: "cloudflare/cloudflare",
    version: "~> 5.25",
  },
};

export { R2_BUCKET_PERMISSION_GROUPS, R2_LOCATIONS } from "./constants";

export const ACCOUNT_ID_VARIABLE = "cloudflare_account_id";

/** The keys-dir file holding the Cloudflare account id. */
export const ACCOUNT_ID_KEY = "CLOUDFLARE_ACCOUNT_ID";
const ROOT_TOKEN_VARIABLE = "cloudflare_root_token";
const ROOT_TOKEN_JOB = "root";

export const ACCOUNT_ID = expr(`var.${ACCOUNT_ID_VARIABLE}`);

/** An import id that starts with the account: `<account_id>/<rest>`, `rest` checked to hold no quote or template. */
export function accountScopedId(rest: string) {
  return expr(`"\${var.${ACCOUNT_ID_VARIABLE}}/${rest}"`);
}

// cloudflare_r2_bucket imports <account_id>/<bucket_name>/<jurisdiction>,
// "default" for a bucket in none (cloudflare/cloudflare v5.25.0
// internal/services/r2_bucket/resource.go ImportState).
const DEFAULT_JURISDICTION = "default";

/** A bucket's import id. */
export function bucketImportId(name: string, jurisdiction: string | undefined) {
  return accountScopedId(`${name}/${jurisdiction ?? DEFAULT_JURISDICTION}`);
}

/** A token policy's resources for one bucket: `com.cloudflare.edge.r2.bucket.<account>_<jurisdiction>_<bucket>` (same page). */
export function bucketScopeResources(
  name: string,
  jurisdiction: string | undefined,
): string {
  const zone = jurisdiction ?? DEFAULT_JURISDICTION;
  return `jsonencode({ "com.cloudflare.edge.r2.bucket.\${var.${ACCOUNT_ID_VARIABLE}}_${zone}_${name}" = "*" })`;
}

export const ACCOUNT_SCOPE = "account";
export const ACCOUNT_SCOPE_RESOURCES = `jsonencode({ "com.cloudflare.api.account.\${var.${ACCOUNT_ID_VARIABLE}}" = "*" })`;

// A token key names a keys-dir file and a CI variable, so it holds no dash.
/** A token's key in bootstrap's outputs and the keys dir: the job, and the environment for a per-environment token. */
export function tokenKey(job: string, environment?: string): string {
  if (environment === undefined) return job;
  return `${job}_${environment.replaceAll("-", "_")}`;
}

/** The variable a root declares for one job's token; `bin/tf` exports it from the keys dir. */
export function tokenVariable(job: string): string {
  return `cloudflare_${job}_token`;
}

export const ACCOUNT_ID_INPUT = variable(
  ACCOUNT_ID_VARIABLE,
  "Cloudflare account that holds the project.",
  "string",
);

/** A provider alias for one job's token, with the variables it reads. */
export function jobProvider(job: string, description: string): RootParts {
  return {
    providers: [CLOUDFLARE_PROVIDER],
    providerBlocks: [
      block(
        "provider",
        [CLOUDFLARE_PROVIDER],
        [
          attr("alias", job),
          attr("api_token", expr(`var.${tokenVariable(job)}`)),
        ],
      ),
    ],
    variables: [
      ACCOUNT_ID_INPUT,
      variable(tokenVariable(job), description, "string", {
        sensitive: true,
        ephemeral: true,
      }),
    ],
    main: [],
    outputs: [],
  };
}

/** The owner's root token: the only one that can issue tokens, used by bootstrap alone. */
export const CLOUDFLARE_BOOTSTRAP_BASE: RootParts = {
  providers: [CLOUDFLARE_PROVIDER],
  providerBlocks: [
    comment(
      "The owner's root token: no token bootstrap issues can manage tokens, so none can raise its own scope.",
    ),
    block(
      "provider",
      [CLOUDFLARE_PROVIDER],
      [attr("api_token", expr(`var.${ROOT_TOKEN_VARIABLE}`))],
    ),
  ],
  variables: [
    ACCOUNT_ID_INPUT,
    variable(
      ROOT_TOKEN_VARIABLE,
      "The owner's root token; bootstrap is the only root that issues tokens.",
      "string",
      { sensitive: true, ephemeral: true },
    ),
  ],
  main: [],
  outputs: [],
};

/** A Cloudflare account token. `policies` maps a scope to the permission group names granted on it. */
export interface AccountToken {
  readonly key: string;
  readonly name: string;
  readonly policies: Readonly<Record<string, readonly string[]>>;
}

/** One set of tokens, rendered apart from any other set so adapters never share names. */
export interface TokenSet {
  /** Names the data source, locals and resource: `cloudflare_account_token.<group>`. */
  readonly group: string;
  readonly tokens: readonly AccountToken[];
  /** Scope name to the policy `resources` JSON expression. */
  readonly scopes: Readonly<Record<string, string>>;
}

export function tokenResource(group: string): string {
  return `cloudflare_account_token.${group}`;
}

function tokenMap(tokens: readonly AccountToken[]): HclAttribute[] {
  return tokens.map((token) =>
    attr(
      token.key,
      obj([
        attr("name", token.name),
        attr(
          "policies",
          obj(
            Object.entries(token.policies).map(([scope, groups]) =>
              attr(scope, [...groups]),
            ),
          ),
        ),
      ]),
    ),
  );
}

// Permission groups are looked up by name at plan time
// (developers.cloudflare.com/fundamentals/api/reference/permissions/).
function lookup(group: string): string {
  return `data.cloudflare_account_api_token_permission_groups_list.${group}`;
}

function policiesExpression(group: string): string {
  return `{
    for key, token in local.${group}_tokens : key => [
      for scope, names in token.policies : {
        effect            = "allow"
        permission_groups = [for name in names : { id = one(local.${group}_permission_group_ids[name]) }]
        resources         = local.${group}_token_resources[scope]
      }
    ]
  }`;
}

/** The data source, locals and resources of one token set, and its id output. */
export function tokenBlocks(set: TokenSet): {
  readonly items: readonly HclItem[];
  readonly outputs: readonly HclItem[];
} {
  const { group } = set;
  const locals = block(
    "locals",
    [],
    sections(
      [
        attr(
          `${group}_permission_group_ids`,
          expr(`{
    for entry in ${lookup(group)}.result : entry.name => entry.id...
  }`),
        ),
      ],
      [
        attr(
          `${group}_token_resources`,
          obj(
            Object.entries(set.scopes).map(([scope, resources]) =>
              attr(scope, expr(resources)),
            ),
          ),
        ),
      ],
      [attr(`${group}_tokens`, obj(tokenMap(set.tokens)))],
      [attr(`${group}_token_policies`, expr(policiesExpression(group)))],
    ),
  );
  return {
    items: [
      block(
        "data",
        ["cloudflare_account_api_token_permission_groups_list", group],
        [attr("account_id", ACCOUNT_ID)],
      ),
      locals,
      block(
        "resource",
        ["cloudflare_account_token", group],
        [
          attr("for_each", expr(`local.${group}_tokens`)),
          BLANK,
          attr("account_id", ACCOUNT_ID),
          attr("name", expr("each.value.name")),
          attr("policies", expr(`local.${group}_token_policies[each.key]`)),
        ],
      ),
    ],
    outputs: [
      output(
        `${group}_token_ids`,
        `{ for key, token in ${tokenResource(group)} : key => token.id }`,
      ),
    ],
  };
}

/** The variable that feeds one token file to every token variable, e.g. the plan token in CI. */
export function tokenFileVariable(keysPrefix: string): string {
  return `${keysPrefix}CLOUDFLARE_API_TOKEN_FILE`;
}

/** The keys-dir name of a job's token file, as `bin/tf` and `bin/write-token-keys` both spell it. */
export function tokenKeyName(key: string): string {
  return `CLOUDFLARE_${key.toUpperCase()}_API_TOKEN`;
}

const TOKEN_KEY_PATTERN = tokenKeyName("<job>");

const OWN_TOKEN_LOOKUP = `  elif [[ -n "$root_environment" ]] && has_key "$(own_token_key "$job")"; then
    key_path "$(own_token_key "$job")"
`;

const OWN_TOKEN_KEY = `# A root's own token, <job>:<env> in terraform.tokens, wins over the job's shared one.
own_token_key() {
  printf 'CLOUDFLARE_%s_%s_API_TOKEN' "$(printf '%s' "$1" | tr '[:lower:]' '[:upper:]')" "$(printf '%s' "$root_environment" | tr '[:lower:]' '[:upper:]' | tr '-' '_')"
}

`;

/**
 * bin/tf's Cloudflare credentials: the account id and each token variable the
 * root declares, from the keys dir. Shared by every adapter that reaches
 * Cloudflare, and emitted once; the root's environment comes first when a
 * root has keys or tokens of its own.
 */
export function cloudflareCredentials(settings: TerraformSettings): string[] {
  const credentials = tokenCredentials(settings);
  if (!needsRootEnvironment(settings)) return [credentials];
  return [rootEnvironmentScript(settings), credentials];
}

function tokenCredentials(settings: TerraformSettings): string {
  const tokenFile = tokenFileVariable(settings.keysPrefix);
  const own = perEnvironmentRootTokens(settings);
  return `${own ? OWN_TOKEN_KEY : ""}# Each root declares the Cloudflare tokens it uses as \`variable "cloudflare_<job>_token"\`; only those are
# exported, from <keys dir>/.${settings.keysPrefix}${TOKEN_KEY_PATTERN} (\`${ROOT_TOKEN_JOB}\` reads ${settings.rootTokenFile}).
# ${tokenFile}=<file> feeds one token to all of them, e.g. the plan token in CI.
token_file() {
  local job="$1"
  if [[ -n "\${${tokenFile}:-}" ]]; then
    printf '%s' "$${tokenFile}"
  elif [[ "$job" == "${ROOT_TOKEN_JOB}" ]]; then
    printf '%s' "${shellPath(settings.rootTokenFile)}"
${own ? OWN_TOKEN_LOOKUP : ""}  else
    key_path "CLOUDFLARE_$(printf '%s' "$job" | tr '[:lower:]' '[:upper:]')_API_TOKEN"
  fi
}

unset CLOUDFLARE_API_TOKEN CLOUDFLARE_API_KEY CLOUDFLARE_EMAIL

missing=()
for variable in $(declared_variables); do
  case "$variable" in
    ${ACCOUNT_ID_VARIABLE})
      require_key ${ACCOUNT_ID_KEY}
      TF_VAR_${ACCOUNT_ID_VARIABLE}="$(key ${ACCOUNT_ID_KEY})"
      export TF_VAR_${ACCOUNT_ID_VARIABLE}
      ;;
    cloudflare_*_token)
      job="\${variable#cloudflare_}"
      file="$(token_file "\${job%_token}")"
      if [[ -r "$file" ]]; then
        export "TF_VAR_$variable=$(<"$file")"
      else
        missing+=("$file")
      fi
      ;;
  esac
done
if ((\${#missing[@]} > 0)); then
  echo "tf: missing: \${missing[*]}" >&2
  exit 1
fi`;
}
