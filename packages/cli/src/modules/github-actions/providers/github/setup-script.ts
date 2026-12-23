import { TEAM_PREFIX } from "../../answers";
import {
  CREDENTIAL_SOURCE,
  type CredentialSource,
  WORKFLOW,
} from "../../constants";
import type {
  CiCredential,
  CiPlan,
  CiProtectedEnvironment,
  CiRef,
} from "../../plan";
import { PLAN_PASSPHRASE_SECRET } from "../../saved-plan";
import {
  ACCOUNT_ID_KEY,
  NEON_KEY,
  NEON_PLAN_SECRET,
} from "../../terraform-facts";

/** One secret or variable the setup script sets, and where its value comes from. */
interface SetupValue {
  readonly ref: CiRef;
  /** The key-dir file it is read from, `.<keysPrefix><key>`, when the environment has no value. */
  readonly key: string;
  /** The GitHub environment it is set in; empty sets it on the repository. */
  readonly scope: string;
  /** A Terraform root and output that hold it. */
  readonly root: string;
  readonly output: string;
  /** Another environment variable read when the one named after it is unset. */
  readonly alias: string;
  /** Only some roots need it: a missing value is a note, not a failure. */
  readonly optional: boolean;
}

interface SetupEnvironment extends CiProtectedEnvironment {
  readonly branch: string;
}

const NO_VALUE: Omit<SetupValue, "ref"> = {
  key: "",
  scope: "",
  root: "",
  output: "",
  alias: "",
  optional: false,
};

function value(
  ref: CiRef,
  options: Partial<Omit<SetupValue, "ref">> = {},
): SetupValue {
  return { ...NO_VALUE, ...options, ref };
}

function environments(plan: CiPlan): SetupEnvironment[] {
  const out: SetupEnvironment[] = [];
  const terraform = plan.terraform;
  if (terraform !== undefined && plan.workflows.includes(WORKFLOW.tfApply)) {
    for (const environment of terraform.environments) {
      out.push({ ...environment.apply, branch: terraform.branch });
    }
  }
  const deploy = plan.deploy;
  if (deploy !== undefined) {
    for (const environment of deploy.environments) {
      out.push({ ...environment.environment, branch: deploy.branch });
    }
  }
  return out;
}

/** A name the answers rename for one environment belongs to that environment; the rest are repository-wide. */
function renamedFor(
  plan: CiPlan,
  ref: CiRef,
  defaultName: string,
  environment: string,
): boolean {
  const names =
    ref.source === CREDENTIAL_SOURCE.secret
      ? plan.settings.secretNames
      : plan.settings.variableNames;
  return names.byEnvironment.get(environment)?.has(defaultName) ?? false;
}

function credentialValue(credential: CiCredential, scope: string): SetupValue {
  return value(credential.ref, {
    key: credential.secret,
    scope,
    optional: !credential.required,
  });
}

function terraformValues(plan: CiPlan): SetupValue[] {
  const terraform = plan.terraform;
  if (terraform === undefined) return [];
  const values: SetupValue[] = [];
  if (terraform.savedPlan !== undefined) {
    values.push(
      value(terraform.savedPlan.passphrase, { key: PLAN_PASSPHRASE_SECRET }),
    );
  }
  for (const environment of terraform.environments) {
    if (plan.workflows.includes(WORKFLOW.tfPlan)) {
      for (const credential of environment.credentials.plan) {
        values.push(credentialValue(credential, ""));
      }
    }
    if (!plan.workflows.includes(WORKFLOW.tfApply)) continue;
    for (const credential of environment.credentials.apply) {
      const shared =
        credential.ref.source === CREDENTIAL_SOURCE.variable &&
        !renamedFor(plan, credential.ref, credential.secret, environment.name);
      const scope = shared ? "" : environment.apply.name;
      values.push(credentialValue(credential, scope));
    }
  }
  return values;
}

function migrationOutput(plan: CiPlan, environment: string) {
  const facts = plan.terraform?.facts;
  const output = facts?.migrationUrlOutput;
  if (
    output === undefined ||
    !facts?.contract.environments.includes(environment)
  ) {
    return {};
  }
  return { root: facts.contract.rootPath(environment), output };
}

function deployValues(plan: CiPlan): SetupValue[] {
  const deploy = plan.deploy;
  if (deploy === undefined) return [];
  const values: SetupValue[] = [];
  for (const environment of deploy.environments) {
    const scope = environment.environment.name;
    const ownAccount = renamedFor(
      plan,
      environment.accountId,
      ACCOUNT_ID_KEY,
      environment.name,
    );
    values.push(
      value(environment.accountId, {
        key: ACCOUNT_ID_KEY,
        scope: ownAccount ? scope : "",
      }),
      value(environment.token, { key: environment.tokenKey, scope }),
    );
    const migration = environment.migration;
    if (migration !== undefined) {
      values.push(
        value(migration.secret, {
          scope,
          ...migrationOutput(plan, environment.name),
        }),
      );
    }
    for (const target of environment.targets) {
      for (const ref of [...target.variables, ...target.secrets]) {
        values.push(value(ref, { scope }));
      }
      for (const variable of target.workerVars) {
        if (typeof variable.value === "string") continue;
        values.push(value(variable.value, { scope, ...variable.setup }));
      }
      for (const secret of target.workerSecrets) {
        values.push(value(secret.ref, { scope, ...secret.setup }));
      }
    }
  }
  return values;
}

function unique(values: readonly SetupValue[]): SetupValue[] {
  const seen = new Set<string>();
  return values.filter((entry) => {
    const id = `${entry.ref.name}@${entry.scope}`;
    if (seen.has(id)) return false;
    seen.add(id);
    return true;
  });
}

const OPTIONAL = "optional";

const COMMANDS: Readonly<Record<CredentialSource, string>> = {
  secret: "set_secret",
  variable: "set_variable",
};

function valueLine(entry: SetupValue): string {
  const args = [
    entry.ref.name,
    entry.key,
    entry.scope,
    entry.root,
    entry.output,
    entry.alias,
    entry.optional ? OPTIONAL : "",
  ].map((arg) => `"${arg}"`);
  return [COMMANDS[entry.ref.source], ...args].join(" ");
}

function environmentLine(environment: SetupEnvironment): string {
  return [
    "ensure_environment",
    environment.name,
    environment.branch,
    ...environment.reviewers,
  ].join(" ");
}

function keysLines(plan: CiPlan): string {
  const facts = plan.terraform?.facts;
  if (facts === undefined) return 'keys_dir=""\nkeys_prefix=""\ntf_script=""';
  const { contract } = facts;
  return `keys_dir="\${${contract.keysDirVariable}:-${contract.keysDir}}"
keys_prefix="${contract.keysPrefix}"
tf_script="${contract.scriptPath("tf")}"`;
}

function gateHint(plan: CiPlan): string {
  const gates = (plan.deploy?.environments ?? []).flatMap((environment) =>
    environment.gate === undefined
      ? []
      : [`gh variable set ${environment.gate.name} --repo $repo --body true`],
  );
  if (!gates.length) return "";
  return `
echo "Deploys stay off until their gate is true:"
${gates.map((line) => `echo "  ${line}"`).join("\n")}`;
}

/** Neon has no read-only key, so the plan key should at least not be the apply key. */
function neonCheck(plan: CiPlan): string {
  const credentials = plan.terraform?.environments[0]?.credentials;
  const planKey = credentials?.plan.find(
    (credential) => credential.secret === NEON_PLAN_SECRET,
  );
  const applyKey = credentials?.apply.find(
    (credential) => credential.secret === NEON_KEY,
  );
  if (planKey === undefined || applyKey === undefined) return "";
  return `same_value ${planKey.ref.name} "${NEON_PLAN_SECRET}" ${applyKey.ref.name} "${NEON_KEY}"`;
}

/** The bash script that creates the environments and sets every secret and variable through gh. */
export function setupScript(plan: CiPlan): string {
  const values = unique([...terraformValues(plan), ...deployValues(plan)]);
  return `#!/usr/bin/env bash
# Creates the GitHub environments the workflows use and sets their secrets and variables through gh. Values are never echoed.
# Each value is read from the environment variable of its name (for one GitHub environment, <NAME>_<ENVIRONMENT> first),
# then from the keys dir file .<keys prefix><key>, then from a Terraform output. Anything still missing is listed and the script exits 1.
# Needs gh logged in with admin rights on the repository; GH_REPO=<owner>/<repo> picks another repository.
set -euo pipefail

for command in gh jq git; do
  command -v "$command" >/dev/null || {
    echo "setup-ci: $command is not installed" >&2
    exit 1
  }
done

cd "$(git rev-parse --show-toplevel)"
repo="\${GH_REPO:-$(gh repo view --json nameWithOwner --jq .nameWithOwner)}"
${keysLines(plan)}
missing=()
skipped=()

# Environments, their secrets and variables, and required reviewers depend on the plan for a private repository
# (docs.github.com/en/actions/reference/workflows-and-actions/deployments-and-environments).
visibility="$(gh api "repos/$repo" --jq .visibility)"
if [[ "$visibility" != public ]]; then
  echo "setup-ci: $repo is $visibility: environments and their secrets need GitHub Pro (personal) or Team (organization), and required reviewers need GitHub Enterprise; GitHub's answer is shown if it refuses one." >&2
fi

upper() { printf '%s' "$1" | tr '[:lower:]' '[:upper:]' | tr -c 'A-Z0-9_' '_'; }

# Prints a value from the environment, the keys dir or a Terraform output; returns 1 when there is none.
read_value() {
  local name="$1" key="$2" scope="$3" root="$4" output="$5" alias="$6"
  local scoped
  scoped="\${name}_$(upper "$scope")"
  if [[ -n "$scope" && -n "\${!scoped:-}" ]]; then
    printf '%s' "\${!scoped}"
  elif [[ -n "\${!name:-}" ]]; then
    printf '%s' "\${!name}"
  elif [[ -n "$alias" && -n "\${!alias:-}" ]]; then
    printf '%s' "\${!alias}"
  elif [[ -n "$key" && -n "$keys_dir" && -r "$keys_dir/.$keys_prefix$key" ]]; then
    printf '%s' "$(<"$keys_dir/.$keys_prefix$key")"
  elif [[ -n "$root" ]]; then
    bash "$tf_script" -chdir="$root" output -raw "$output" 2>/dev/null
  else
    return 1
  fi
}

label() { printf '%s%s' "$1" "\${2:+ ($2)}"; }

refused() {
  echo "setup-ci: GitHub refused $1; see the plan note above. Nothing after it was set." >&2
  exit 1
}

# kind (secret or variable), then read_value's arguments, then "${OPTIONAL}" or "".
set_value() {
  local kind="$1" name="$2" scope="$4" optional="$8" value
  shift
  if ! value="$(read_value "$1" "$2" "$3" "$4" "$5" "$6")" || [[ -z "$value" ]]; then
    if [[ "$optional" == ${OPTIONAL} ]]; then
      skipped+=("$kind $(label "$name" "$scope")")
    else
      missing+=("$kind $(label "$name" "$scope")")
    fi
    return
  fi
  local where=(--repo "$repo")
  if [[ -n "$scope" ]]; then where+=(--env "$scope"); fi
  printf '%s' "$value" | gh "$kind" set "$name" "\${where[@]}" >/dev/null || refused "$kind $(label "$name" "$scope")"
  echo "set $kind $(label "$name" "$scope")"
}

set_secret() { set_value secret "$@"; }
set_variable() { set_value variable "$@"; }

# Warns when two values are the same, e.g. a plan key that is also the apply key.
same_value() {
  local first second
  first="$(read_value "$1" "$2" "" "" "" "")" || return 0
  second="$(read_value "$3" "$4" "" "" "" "")" || return 0
  if [[ "$first" == "$second" ]]; then
    echo "setup-ci: $1 holds the same key as $3, so a pull request's plan job holds the key applies use; give plans their own key." >&2
  fi
}

# A login, or ${TEAM_PREFIX}:<slug> for a team of the repository's organization.
reviewer_json() {
  case "$1" in
    ${TEAM_PREFIX}:*) gh api "orgs/\${repo%%/*}/teams/\${1#${TEAM_PREFIX}:}" --jq '{type: "Team", id: .id}' ;;
    *) gh api "users/$1" --jq '{type: "User", id: .id}' ;;
  esac
}

# Only <branch> may run jobs in the environment; reviewers must approve each run.
# A wait timer, self-review rule or reviewers set earlier stay unless reviewers are given here.
ensure_environment() {
  local name="$1" branch="$2"
  shift 2
  local reviewers="[]" current body
  if (($# > 0)); then
    reviewers="$(for reviewer in "$@"; do reviewer_json "$reviewer"; done | jq -s .)"
  fi
  # A missing environment answers 404 with its error body on stdout, so the body is dropped, not kept.
  current="$(gh api "repos/$repo/environments/$name" 2>/dev/null)" || current='{}'
  body="$(jq -n --argjson current "$current" --argjson reviewers "$reviewers" '
    ($current.protection_rules // []) as $rules
    | ($rules | map(select(.type == "wait_timer")) | first) as $wait
    | ($rules | map(select(.type == "required_reviewers")) | first) as $review
    | {deployment_branch_policy: {protected_branches: false, custom_branch_policies: true}}
    + (if $wait then {wait_timer: $wait.wait_timer} else {} end)
    + (if $review then {prevent_self_review: $review.prevent_self_review} else {} end)
    + (if ($reviewers | length) > 0 then {reviewers: $reviewers}
       elif $review then {reviewers: ($review.reviewers | map({type, id: .reviewer.id}))}
       else {} end)')"
  printf '%s' "$body" | gh api --method PUT "repos/$repo/environments/$name" --input - >/dev/null || refused "environment $name"
  if ! gh api "repos/$repo/environments/$name/deployment-branch-policies" --jq '.branch_policies[].name' | grep -qxF "$branch"; then
    gh api --method POST "repos/$repo/environments/$name/deployment-branch-policies" -f name="$branch" -f type=branch >/dev/null || refused "the $branch branch rule on $name"
  fi
  echo "environment $name"
}

${environments(plan).map(environmentLine).join("\n")}
${values.map(valueLine).join("\n")}
${neonCheck(plan)}
${gateHint(plan)}

if ((\${#skipped[@]} > 0)); then
  printf 'note: not set, only needed by roots that use it: %s\\n' "\${skipped[@]}" >&2
fi
if ((\${#missing[@]} > 0)); then
  printf 'not set, no value found: %s\\n' "\${missing[@]}" >&2
  exit 1
fi
`;
}
