// Cloudflare's Worker name rule, from wrangler's workers-utils
// (src/worker-name.ts): lowercase letters, digits and dashes, no dash at
// either end, at most 63 characters.
export const WORKER_NAME_MAX_LENGTH = 63;

/** The name rule without anchors, for patterns that embed a Worker name. */
export const WORKER_NAME_SOURCE = `[a-z0-9](?:[a-z0-9-]{0,${WORKER_NAME_MAX_LENGTH - 2}}[a-z0-9])?`;

export const WORKER_NAME_PATTERN = new RegExp(`^${WORKER_NAME_SOURCE}$`);

export const WORKER_NAME_FORMAT = `lowercase letters, digits and dashes, not starting or ending with a dash, at most ${WORKER_NAME_MAX_LENGTH} characters`;

const ENVIRONMENT = "[a-z0-9]+(?:-[a-z0-9]+)*";

export const ENVIRONMENT_PATTERN = new RegExp(`^${ENVIRONMENT}$`);

export const ENVIRONMENTS_PATTERN = new RegExp(
  `^(?:${ENVIRONMENT}(?:,${ENVIRONMENT})*)?$`,
);

export const ENVIRONMENTS_FORMAT =
  "a comma-separated list of lowercase names (letters, digits, inner dashes), or empty for none";

// Named after the app, not the package: every scaffold's packages share the
// scope's names, and Worker names share one namespace per account.
export function defaultWorkerName(appName: string, suffix: string): string {
  return `${appName}-${suffix}`
    .toLowerCase()
    .replaceAll("_", "-")
    .replace(/[^a-z0-9-]/g, "");
}

/** The Worker wrangler deploys for `env.<environment>` (wrangler's appendEnvName). */
export function environmentWorkerName(
  name: string,
  environment: string,
): string {
  return `${name}-${environment}`;
}

export function checkWorkerName(label: string, name: string): string {
  if (!WORKER_NAME_PATTERN.test(name)) {
    throw new Error(`${label} must be ${WORKER_NAME_FORMAT}, not "${name}".`);
  }
  return name;
}
