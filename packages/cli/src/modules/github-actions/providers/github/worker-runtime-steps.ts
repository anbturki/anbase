import { DEPLOY_TARGET } from "../../constants";
import type { CiDeployTarget } from "../../plan";
import { reference } from "./steps";

const VAR_ENV_PREFIX = "WORKER_VAR_";
const SECRET_ENV_PREFIX = "WORKER_SECRET_";

// opennextjs-cloudflare runs wrangler through a shell with its arguments
// joined (@opennextjs/cloudflare 1.20.6 dist/cli/commands/utils/run-wrangler.js,
// spawnSync with shell: true), so a client argument is quoted for that shell
// too. The trailing x keeps a value's trailing newlines, which $( ) would drop.
const SH_QUOTE = `sh_quote() {
  local quoted
  quoted="$(printf '%sx' "$1" | sed "s/'/'\\\\\\\\''/g")"
  printf "'%s'" "\${quoted%x}"
}`;

/** The step env entries holding the Worker values: GitHub references, or values written as they are. */
export function workerEnv(target: CiDeployTarget): Record<string, string> {
  const env: Record<string, string> = {};
  for (const variable of target.workerVars) {
    env[`${VAR_ENV_PREFIX}${variable.name}`] =
      typeof variable.value === "string"
        ? variable.value
        : reference(variable.value);
  }
  for (const secret of target.workerSecrets) {
    env[`${SECRET_ENV_PREFIX}${secret.name}`] = reference(secret.ref);
  }
  return env;
}

function requireSet(names: readonly string[], what: string): string {
  if (!names.length) return "";
  return `for name in ${names.join(" ")}; do
  if [[ -z "\${!name:-}" ]]; then
    echo "::error::the ${what} \${name#WORKER_*_} is empty in this environment"
    exit 1
  fi
done
`;
}

/**
 * The deploy command, with --var for each variable (a deploy deletes every
 * var wrangler.jsonc does not hold) and --secrets-file for the secrets
 * (added to the Worker's secrets; wrangler 4 deploy --help).
 */
function secretsSetup(target: CiDeployTarget): string {
  const names = target.workerSecrets.map(
    (secret) => `${SECRET_ENV_PREFIX}${secret.name}`,
  );
  const fields = target.workerSecrets
    .map((secret) => `${secret.name}: env.${SECRET_ENV_PREFIX}${secret.name}`)
    .join(", ");
  return `${requireSet(names, "Worker secret")}secrets_file="$RUNNER_TEMP/worker-secrets-${target.target}.json"
trap 'rm -f "$secrets_file"' EXIT
(
  umask 077
  jq -n '{${fields}}' >"$secrets_file"
)
`;
}

/** A shell word for the deploy command: quoted once more for the client's second shell. */
function argument(text: string, quoted: boolean): string {
  return quoted ? `"$(sh_quote "${text}")"` : `"${text}"`;
}

export function deployRun(target: CiDeployTarget): string {
  const quoted = target.target === DEPLOY_TARGET.client;
  const args: string[] = [];
  let setup = "";
  if (target.workerSecrets.length) {
    setup = secretsSetup(target);
    args.push(`--secrets-file ${argument("$secrets_file", quoted)}`);
  }
  const fromGithub = target.workerVars
    .filter((variable) => typeof variable.value !== "string")
    .map((variable) => `${VAR_ENV_PREFIX}${variable.name}`);
  setup += requireSet(fromGithub, "Worker variable");
  for (const variable of target.workerVars) {
    const value = `${variable.name}:$${VAR_ENV_PREFIX}${variable.name}`;
    args.push(`--var ${argument(value, quoted)}`);
  }
  const passesArguments =
    target.workerVars.length || target.workerSecrets.length;
  const helper = quoted && passesArguments ? `${SH_QUOTE}\n` : "";
  const command = [`bun run ${target.script}`, ...args].join(" ");
  if (setup === "" && helper === "") return command;
  return `${helper}${setup}${command}\n`;
}
