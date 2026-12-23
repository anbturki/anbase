import type { BootstrapContribution } from "./adapter";
import { ROOT_DIRS } from "./constants";
import { keysDirVariable } from "./keys";
import type { EnvironmentPlan } from "./plan";
import type { TerraformSettings } from "./settings";
import { shellPath } from "./shell";

export const SCRIPT_NAMES = {
  tf: "tf",
  writeTokenKeys: "write-token-keys",
  ciKeys: "ci-keys",
  syncAnswers: "sync-answers",
} as const;

function keysDirLine(settings: TerraformSettings): string {
  const variable = keysDirVariable(settings.keysPrefix);
  return `keys_dir="\${${variable}:-${shellPath(settings.keysDir)}}"`;
}

function binary(settings: TerraformSettings): string {
  return `"${shellPath(settings.terraformBinary)}"`;
}

function nonEmpty(...parts: readonly string[]): string {
  return parts.filter((part) => part !== "").join("\n\n");
}

/** `bin/tf`: the keys-dir helpers, each adapter's credentials, then terraform. */
export function tfScript(
  settings: TerraformSettings,
  environments: readonly string[],
): string {
  const prefix = settings.keysPrefix;
  const header = `#!/usr/bin/env bash
# Runs ${settings.terraformBinary} with this project's credentials from the keys dir. Values are never echoed.
set -euo pipefail

${keysDirLine(settings)}

key_path() { printf '%s/.${prefix}%s' "$keys_dir" "$1"; }
key() { printf '%s' "$(<"$(key_path "$1")")"; }
has_key() { [[ -r "$(key_path "$1")" ]]; }
require_key() {
  has_key "$1" || {
    echo "tf: missing: $(key_path "$1")" >&2
    exit 1
  }
}

root_dir="."
for arg in "$@"; do
  case "$arg" in
    -chdir=*) root_dir="\${arg#-chdir=}" ;;
  esac
done

declared_variables() {
  sed -n -E 's/^variable "([a-z0-9_]+)".*/\\1/p' "$root_dir"/*.tf
}`;
  return `${nonEmpty(header, ...environments, `exec ${binary(settings)} "$@"`)}\n`;
}

/** `bin/write-token-keys`: every bootstrap contribution's secrets into the keys dir; undefined when none has any. */
export function writeTokenKeysScript(
  settings: TerraformSettings,
  contributions: readonly BootstrapContribution[],
): string | undefined {
  const withSecrets = contributions.filter(
    (contribution) => contribution.secretOutputs.length > 0,
  );
  if (!withSecrets.length) return undefined;
  const required = withSecrets
    .flatMap((contribution) => contribution.secretOutputs)
    .map((name) => `has("${name}")`)
    .join(" and ");
  const header = `#!/usr/bin/env bash
# Copies the token secrets from bootstrap's local state into the keys dir (mode 600). Values are never echoed.
set -euo pipefail

bootstrap_dir="$(cd "$(dirname "\${BASH_SOURCE[0]}")/../${ROOT_DIRS.bootstrap}" && pwd)"
${keysDirLine(settings)}
umask 077
mkdir -p "$keys_dir"

outputs="$(${binary(settings)} -chdir="$bootstrap_dir" output -json)"
jq -e '${required}' <<<"$outputs" >/dev/null || {
  echo "write-token-keys: bootstrap state has no token outputs; apply bootstrap first" >&2
  exit 1
}

key_name() { printf '${settings.keysPrefix}%s' "$1"; }

write_key() {
  local name="$1" filter="$2"
  local target tmp
  target="$keys_dir/.$(key_name "$name")"
  tmp="$(mktemp "$target.XXXXXX")"
  jq -j "$filter // empty" <<<"$outputs" >"$tmp"
  if [[ -s "$tmp" ]]; then
    mv "$tmp" "$target"
    echo "wrote $target"
  else
    rm -f "$tmp"
    echo "skipped $target (no value in state, e.g. an imported token)"
  fi
}

upper() { printf '%s' "$1" | tr '[:lower:]' '[:upper:]'; }`;
  return `${nonEmpty(header, ...withSecrets.map((contribution) => contribution.keyScript))}\n`;
}

export function ciKeysScript(settings: TerraformSettings): string {
  const variable = keysDirVariable(settings.keysPrefix);
  const prefix = settings.keysPrefix;
  return `#!/usr/bin/env bash
# CI stand-in for the keys dir: writes each named environment variable to $${variable}/.${prefix}<NAME> (mode 600) for bin/tf.
# Values are never echoed. An empty variable fails the run, since a missing Actions secret resolves to "".
set -euo pipefail

: "\${${variable}:?ci-keys: ${variable} is not set}"
umask 077
mkdir -p "$${variable}"

empty=()
for name in "$@"; do
  if [[ -z "\${!name:-}" ]]; then
    empty+=("$name")
    continue
  fi
  printf '%s' "\${!name}" >"$${variable}/.${prefix}$name"
done
if ((\${#empty[@]} > 0)); then
  echo "ci-keys: empty: \${empty[*]}" >&2
  exit 1
fi
`;
}

/** One answer `bin/sync-answers` sets, from one output of each root that has it. */
export interface SyncedAnswer {
  readonly answer: string;
  readonly output: string;
  readonly roots: readonly EnvironmentPlan[];
}

// `<env>:` for an environment's Worker, empty for the top-level one.
export function syncLabels(environment: EnvironmentPlan): string[] {
  return environment.backendTargets.map((target) =>
    target.environment === undefined ? "" : `${target.environment}:`,
  );
}

function arrayName(synced: SyncedAnswer): string {
  return `${synced.output}_values`;
}

function collect(synced: SyncedAnswer): string {
  const array = arrayName(synced);
  const lines = synced.roots.flatMap((root) =>
    syncLabels(root).map(
      (label) =>
        `${array}+=("${label}$(output ${root.environment} ${synced.output})")`,
    ),
  );
  return [`${array}=()`, ...lines].join("\n");
}

function projectRoot(dir: string): string {
  return dir
    .split("/")
    .map(() => "..")
    .join("/");
}

/** `bin/sync-answers`: each root's outputs into the answers other modules bind; undefined when nothing is synced. */
export function syncAnswersScript(
  settings: TerraformSettings,
  synced: readonly SyncedAnswer[],
): string | undefined {
  if (!synced.length) return undefined;
  const answers = synced.map(
    (entry) =>
      `  --answer "${entry.answer}=$(join "\${${arrayName(entry)}[@]}")" \\`,
  );
  return `#!/usr/bin/env bash
# Records each root's outputs as the anbase answers that bind them, then regenerates the Worker config.
# Runs the project's own @anbase/cli devDependency after every root has been applied.
set -euo pipefail

tf_dir="$(cd "$(dirname "\${BASH_SOURCE[0]}")/.." && pwd)"
project_root="$(cd "$tf_dir/${projectRoot(settings.dir)}" && pwd)"

output() { bash "$tf_dir/${ROOT_DIRS.bin}/${SCRIPT_NAMES.tf}" -chdir="$tf_dir/${settings.envsDir}/$1" output -raw "$2"; }

join() {
  local IFS=,
  printf '%s' "$*"
}

${nonEmpty(...synced.map(collect))}

cd "$project_root"
bunx --no-install anbase upgrade \\
${answers.join("\n")}
  --apply
`;
}

export function gitignore(): string {
  return `.terraform/
*.tfstate
*.tfstate.*
*.tfplan
tfplan
crash.log
crash.*.log
*.tfvars
*.tfvars.json
override.tf
override.tf.json
*_override.tf
*_override.tf.json
`;
}
