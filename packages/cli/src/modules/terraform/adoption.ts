import { TERRAFORM_MODULE_ID } from "./constants";
import type { TokenEntry } from "./settings";

/** A permission group added to a token, on the account or one zone. */
export interface TokenPolicy {
  readonly job: string;
  /** `account`, or `zone:<zone name>`. */
  readonly scope: string;
  readonly group: string;
}

/** A resource a root adopts through an import block. */
export interface ImportEntry {
  readonly environment: string;
  readonly part: string;
  /** undefined: the part derives its import id from the config. */
  readonly id: string | undefined;
}

/** A resource bootstrap adopts: `state`, `state/<env>`, `token/<key>` or `state-token/<key>`. */
export interface BootstrapImport {
  readonly item: string;
  readonly id: string | undefined;
}

/** A root the project keeps by hand, which CI plans and applies. */
export interface ExtraRoot {
  readonly name: string;
  /** Under the Terraform directory. */
  readonly path: string;
}

const ENTRY_SEPARATOR = ",";
const SCOPE_SEPARATOR = ":";
const ID_SEPARATOR = "=";

function label(key: string): string {
  return `${TERRAFORM_MODULE_ID}: ${key}`;
}

function entries(value: string): string[] {
  return value === "" ? [] : value.split(ENTRY_SEPARATOR);
}

function unique<T>(key: string, items: readonly T[], id: (item: T) => string) {
  const seen = new Set<string>();
  for (const item of items) {
    const name = id(item);
    if (seen.has(name)) throw new Error(`${label(key)} lists ${name} twice.`);
    seen.add(name);
  }
  return items;
}

function checkEnvironment(
  key: string,
  environment: string,
  environments: readonly string[],
): void {
  if (environments.includes(environment)) return;
  throw new Error(
    `${label(key)} names ${environment}, which is not one of terraform.environments (${environments.join(", ")}).`,
  );
}

function splitId(entry: string): readonly [string, string | undefined] {
  const at = entry.indexOf(ID_SEPARATOR);
  if (at === -1) return [entry, undefined];
  return [entry.slice(0, at), entry.slice(at + 1)];
}

/** `<job>:account:<group>` or `<job>:zone:<zone>:<group>`, checked by the answer's pattern already. */
export function parseTokenPolicies(value: string): TokenPolicy[] {
  const policies = entries(value).map((entry): TokenPolicy => {
    const [job = "", ...rest] = entry.split(SCOPE_SEPARATOR);
    const group = rest.pop() ?? "";
    return { job, scope: rest.join(SCOPE_SEPARATOR), group };
  });
  return [
    ...unique(
      "tokenPolicies",
      policies,
      (policy) => `${policy.job}:${policy.scope}:${policy.group}`,
    ),
  ];
}

export function parseExtraTokens(
  value: string,
  environments: readonly string[],
): TokenEntry[] {
  const tokens = entries(value).map((entry): TokenEntry => {
    const [job = "", environment] = entry.split(SCOPE_SEPARATOR);
    if (environment !== undefined) {
      checkEnvironment("extraTokens", environment, environments);
    }
    return { job, environment };
  });
  return [
    ...unique("extraTokens", tokens, (token) =>
      token.environment === undefined
        ? token.job
        : `${token.job}:${token.environment}`,
    ),
  ];
}

export function parseImports(
  value: string,
  environments: readonly string[],
): ImportEntry[] {
  const imports = entries(value).map((entry): ImportEntry => {
    const [target, id] = splitId(entry);
    const at = target.indexOf(SCOPE_SEPARATOR);
    const environment = target.slice(0, at);
    checkEnvironment("imports", environment, environments);
    return { environment, part: target.slice(at + 1), id };
  });
  return [
    ...unique(
      "imports",
      imports,
      (entry) => `${entry.environment}:${entry.part}`,
    ),
  ];
}

export function parseBootstrapImports(value: string): BootstrapImport[] {
  const imports = entries(value).map((entry): BootstrapImport => {
    const [item, id] = splitId(entry);
    return { item, id };
  });
  return [...unique("bootstrapImports", imports, (entry) => entry.item)];
}

export function parseExtraRoots(
  value: string,
  environments: readonly string[],
): ExtraRoot[] {
  const roots = entries(value).map((entry): ExtraRoot => {
    const at = entry.indexOf(SCOPE_SEPARATOR);
    return { name: entry.slice(0, at), path: entry.slice(at + 1) };
  });
  for (const root of roots) {
    if (environments.includes(root.name)) {
      throw new Error(
        `${label("extraRoots")} names ${root.name}, which is an environment the module generates a root for; pick another name.`,
      );
    }
  }
  unique("extraRoots", roots, (root) => root.name);
  return [...unique("extraRoots", roots, (root) => root.path)];
}
