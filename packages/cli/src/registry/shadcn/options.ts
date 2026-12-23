import {
  SHADCN_NAME_PLACEHOLDER,
  SHADCN_REGISTRY_DEFAULTS,
  type ShadcnRegistryOptions,
} from "./defaults";

/** shadcn's own rule for a `components.json` registry name (its config schema). */
const NAMESPACE_PATTERN = /^@[a-zA-Z0-9][a-zA-Z0-9-_]*$/;

const WEB_PROTOCOLS: readonly string[] = ["https:", "http:"];

/** The options a caller may set as text; the rest are code-level. */
export const SHADCN_TEXT_OPTIONS = [
  "namespace",
  "name",
  "homepage",
  "url",
] as const satisfies readonly (keyof ShadcnRegistryOptions)[];

export type ShadcnTextOption = (typeof SHADCN_TEXT_OPTIONS)[number];

export interface ShadcnOptionProblem {
  readonly option: ShadcnTextOption;
  readonly message: string;
}

function isWebUrl(value: string): boolean {
  try {
    return WEB_PROTOCOLS.includes(new URL(value).protocol);
  } catch {
    return false;
  }
}

function urlProblem(url: string | undefined): string | undefined {
  if (url === undefined) return undefined;
  if (!url.includes(SHADCN_NAME_PLACEHOLDER)) {
    return `must contain ${SHADCN_NAME_PLACEHOLDER}, e.g. https://example.com/r/${SHADCN_NAME_PLACEHOLDER}.json`;
  }
  if (!isWebUrl(url.replace(SHADCN_NAME_PLACEHOLDER, "item"))) {
    return "must be an http(s) URL";
  }
  return undefined;
}

export function shadcnOptionProblems(
  options: ShadcnRegistryOptions,
): ShadcnOptionProblem[] {
  const found: Record<ShadcnTextOption, string | undefined> = {
    namespace: NAMESPACE_PATTERN.test(options.namespace)
      ? undefined
      : "must be @ followed by letters, digits, - or _ (e.g. @anbase)",
    name: options.name.trim() === "" ? "must not be empty" : undefined,
    homepage: isWebUrl(options.homepage) ? undefined : "must be an http(s) URL",
    url: urlProblem(options.url),
  };
  const problems: ShadcnOptionProblem[] = [];
  for (const option of SHADCN_TEXT_OPTIONS) {
    const message = found[option];
    if (message !== undefined) problems.push({ option, message });
  }
  return problems;
}

/** The defaults with `overrides` on top; a key given as `undefined` keeps its default. */
export function resolveShadcnOptions(
  overrides: Partial<ShadcnRegistryOptions> = {},
): ShadcnRegistryOptions {
  const defaults = SHADCN_REGISTRY_DEFAULTS;
  return {
    namespace: overrides.namespace ?? defaults.namespace,
    name: overrides.name ?? defaults.name,
    homepage: overrides.homepage ?? defaults.homepage,
    url: overrides.url ?? defaults.url,
    packageName: overrides.packageName ?? defaults.packageName,
    baseModule: overrides.baseModule ?? defaults.baseModule,
    targetDirectories:
      overrides.targetDirectories ?? defaults.targetDirectories,
  };
}
