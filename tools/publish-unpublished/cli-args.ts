import { DEFAULT_SCOPE } from "../publish-drift/drift";
import { DEFAULT_REGISTRY_URL } from "../publish-drift/registry";

/** Every value the publish tools take, with the one default each. */
export const PUBLISH_TOOL_DEFAULTS = {
  registryUrl: DEFAULT_REGISTRY_URL,
  scope: DEFAULT_SCOPE,
  packagesDir: "packages",
  publishScript: "scripts/publish.sh",
  ref: "HEAD",
} as const;

export function flagValue(
  argv: readonly string[],
  name: string,
): string | undefined {
  const prefix = `--${name}=`;
  return argv
    .find((argument) => argument.startsWith(prefix))
    ?.slice(prefix.length);
}

export function hasFlag(argv: readonly string[], name: string): boolean {
  return argv.includes(`--${name}`);
}

/** `--registry=`, then `ANBASE_REGISTRY_URL`, then the default. */
export function registryUrlFrom(argv: readonly string[]): string {
  const fromFlag = flagValue(argv, "registry");
  if (fromFlag !== undefined) {
    return fromFlag;
  }
  const fromEnv = process.env.ANBASE_REGISTRY_URL;
  if (fromEnv !== undefined && fromEnv !== "") {
    return fromEnv;
  }
  return PUBLISH_TOOL_DEFAULTS.registryUrl;
}

export function rejectUnknownFlags(
  argv: readonly string[],
  known: readonly string[],
): void {
  const unknown = argv.filter(
    (argument) => !known.includes(flagName(argument)),
  );
  if (!unknown.length) {
    return;
  }
  const accepted = known.map((name) => `--${name}`).join(", ");
  throw new Error(`unknown argument ${unknown.join(" ")}; takes ${accepted}`);
}

function flagName(argument: string): string {
  if (!argument.startsWith("--")) {
    return "";
  }
  const [name = ""] = argument.slice(2).split("=");
  return name;
}
