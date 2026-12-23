import type { TerraformSettings } from "./settings";
import { isolatedStateEnvironments } from "./state-scope";

/** Token jobs for CI rather than for a root: a read-only plan token and a wrangler deploy token. */
export const CI_TOKEN_JOBS = ["plan", "deploy"] as const;
export type CiTokenJob = (typeof CI_TOKEN_JOBS)[number];

export function isCiTokenJob(value: string): value is CiTokenJob {
  return CI_TOKEN_JOBS.some((job) => job === value);
}

/** A root's own token for a job: `tokens` lists `<job>:<env>` for a job a root uses. */
export function perEnvironmentRootTokens(settings: TerraformSettings): boolean {
  const ownResourceToken =
    settings.tokens?.some(
      (entry) => entry.environment !== undefined && !isCiTokenJob(entry.job),
    ) === true;
  const ownProjectToken = settings.extraTokens.some(
    (entry) => entry.environment !== undefined,
  );
  return ownResourceToken || ownProjectToken;
}

/** bin/tf needs to know which environment a root is when a root has keys or tokens of its own. */
export function needsRootEnvironment(settings: TerraformSettings): boolean {
  return (
    isolatedStateEnvironments(settings).length > 0 ||
    perEnvironmentRootTokens(settings)
  );
}

/** bash that sets `root_environment` from the root `-chdir` names (bin/tf's `root_dir`), or leaves it empty. */
export function rootEnvironmentScript(settings: TerraformSettings): string {
  const cases = settings.environments.map(
    (environment) =>
      `  */${settings.envsDir}/${environment}) root_environment=${environment} ;;`,
  );
  return `# The environment of the root -chdir names, for the state keys and tokens a root has of its own.
root_environment=""
root_path="$(cd "$root_dir" 2>/dev/null && pwd)" || root_path=""
case "$root_path" in
${cases.join("\n")}
esac`;
}
