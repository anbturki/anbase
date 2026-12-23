import type { Answers } from "@anbase/scaffold";
import type { ProviderSpec } from "./adapter";
import {
  type BootstrapImport,
  type ExtraRoot,
  type ImportEntry,
  parseBootstrapImports,
  parseExtraRoots,
  parseExtraTokens,
  parseImports,
  parseTokenPolicies,
  type TokenPolicy,
} from "./adoption";
import {
  BUCKET_FORMAT,
  BUCKET_NAME_MAX,
  BUCKET_PATTERN,
  NAME_FORMAT,
  POSTGRES_VERSION_RANGE,
} from "./answer-formats";
import {
  checkedAnswer,
  flagValue,
  label,
  list,
  orEmpty,
  splitPair,
  text,
} from "./answer-text";
import {
  CHOICE_ANSWERS,
  type ChoiceAnswer,
  DERIVED,
  TERRAFORM_DEFAULTS,
  type TextAnswer,
} from "./answers";
import type { R2BucketSettings } from "./bucket-answers";
import { PROVIDER_DEFAULTS, stateRegionValues } from "./catalog";
import {
  type DatabaseProvider,
  type EdgeProvider,
  ROOT_DIRS,
  STATE_REGION_TARGET,
  type StateBackend,
  type StateScope,
  TERRAFORM_MODULE_ID,
} from "./constants";
import { keptParts } from "./kept-answers";
import { STATE_BUCKET_SUFFIX } from "./naming";
import { type PerEnvironment, parsePerEnvironment } from "./per-environment";
import { regions } from "./region-answers";
import { neonNameSettings, r2Settings } from "./resource-settings";
import { STATE_BACKEND_ADAPTERS } from "./state";
import {
  isolatedStateEnvironments,
  ownStateBucket,
  parseStateScope,
} from "./state-scope";

export interface ComputeUnits {
  readonly min: number;
  readonly max: number;
}

/** One `tokens` entry: a job, for every environment or one. */
export interface TokenEntry {
  readonly job: string;
  readonly environment: string | undefined;
}

export interface TerraformSettings {
  readonly dir: string;
  readonly envsDir: string;
  readonly environments: readonly string[];
  readonly topLevelEnvironment: string | undefined;
  readonly stateBackend: StateBackend;
  readonly stateBucket: string;
  readonly stateKeyPrefix: string | undefined;
  readonly stateRegion: string | undefined;
  readonly stateScope: PerEnvironment<StateScope>;
  /** Environments whose own state bucket bootstrap keeps a removed block for. */
  readonly retainedState: readonly string[];
  readonly edge: EdgeProvider;
  readonly database: DatabaseProvider;
  /** Adapter region targets by name, per environment. */
  readonly regions: ReadonlyMap<string, PerEnvironment<string | undefined>>;
  readonly namePrefix: string;
  /** undefined: the edge adapter derives the jobs from the resources. */
  readonly tokens: readonly TokenEntry[] | undefined;
  /** Tokens beyond the edge adapter's jobs, for resources the project manages itself. */
  readonly extraTokens: readonly TokenEntry[];
  readonly tokenPolicies: readonly TokenPolicy[];
  readonly keysDir: string;
  readonly keysPrefix: string;
  readonly rootTokenFile: string;
  readonly terraformBinary: string;
  /** undefined: follow db.appRole. */
  readonly appRole: string | undefined;
  readonly terraformVersion: string;
  /** Source and version of every provider, defaults overridden by the answers. */
  readonly providers: Readonly<Record<string, ProviderSpec>>;
  readonly postgresVersion: PerEnvironment<number>;
  readonly neonOrgId: string | undefined;
  /** Per environment; undefined: <namePrefix>-<env>. */
  readonly neonProjectName: PerEnvironment<string | undefined>;
  /** Per environment; undefined: db's database name. */
  readonly neonDatabaseName: PerEnvironment<string | undefined>;
  /** Per environment; undefined: the environment's name. */
  readonly neonBranchName: PerEnvironment<string | undefined>;
  readonly neonOwnerRole: string | undefined;
  readonly neonComputeUnits: PerEnvironment<ComputeUnits | undefined>;
  readonly neonHistoryRetentionSeconds: PerEnvironment<number | undefined>;
  readonly preventDestroy: PerEnvironment<boolean>;
  readonly stateBucketGuarded: boolean;
  readonly hyperdriveCaching: PerEnvironment<boolean>;
  readonly r2BucketSuffix: string;
  /** Buckets a root creates on its own, with their CORS and lifecycle rules. */
  readonly r2: R2BucketSettings;
  /** Parts each environment keeps provider configuration for after their resources left. */
  readonly retained: ReadonlyMap<string, ReadonlySet<string>>;
  /** Kept parts to destroy rather than leave in place. */
  readonly release: ReadonlyMap<string, ReadonlySet<string>>;
  readonly imports: readonly ImportEntry[];
  readonly bootstrapImports: readonly BootstrapImport[];
  readonly extraRoots: readonly ExtraRoot[];
}

function choice<K extends ChoiceAnswer>(
  answers: Answers,
  key: K,
): (typeof CHOICE_ANSWERS)[K][number] {
  const value = answers[key] ?? TERRAFORM_DEFAULTS[key];
  const values: readonly (typeof CHOICE_ANSWERS)[K][number][] =
    CHOICE_ANSWERS[key];
  const found = values.find((candidate) => candidate === value);
  if (found === undefined) {
    throw new Error(
      `${label(key)} must be one of ${values.join(", ")}, not ${String(value)}.`,
    );
  }
  return found;
}

function uniqueEnvironments(value: string): string[] {
  const environments = list(value);
  const repeated = environments.find(
    (environment, index) => environments.indexOf(environment) !== index,
  );
  if (repeated !== undefined) {
    throw new Error(`${label("environments")} lists ${repeated} twice.`);
  }
  return environments;
}

function perEnvironment<T>(
  answers: Answers,
  key: TextAnswer,
  environments: readonly string[],
  fallback: T,
  parse: (value: string) => T,
): PerEnvironment<T> {
  return parsePerEnvironment(
    label(key),
    list(text(answers, key)),
    fallback,
    environments,
    parse,
  );
}

const STATE_ENTRY_PREFIX = `${STATE_REGION_TARGET}:`;

// The state bucket holds every environment's state, so it stays guarded while
// any environment is, unless `state:<value>` says otherwise.
function guards(
  answers: Answers,
  environments: readonly string[],
): Pick<TerraformSettings, "preventDestroy" | "stateBucketGuarded"> {
  const entries = list(text(answers, "preventDestroy"));
  const stateEntries = entries.filter((entry) =>
    entry.startsWith(STATE_ENTRY_PREFIX),
  );
  if (stateEntries.length > 1) {
    throw new Error(
      `${label("preventDestroy")} lists ${STATE_REGION_TARGET} twice.`,
    );
  }
  const preventDestroy = parsePerEnvironment(
    label("preventDestroy"),
    entries.filter((entry) => !entry.startsWith(STATE_ENTRY_PREFIX)),
    flagValue(TERRAFORM_DEFAULTS.preventDestroy),
    environments,
    flagValue,
  );
  const [stateEntry] = stateEntries;
  const anyGuarded =
    preventDestroy.fallback ||
    [...preventDestroy.overrides.values()].includes(true);
  return {
    preventDestroy,
    stateBucketGuarded:
      stateEntry === undefined
        ? anyGuarded
        : flagValue(stateEntry.slice(STATE_ENTRY_PREFIX.length)),
  };
}

function postgresVersionValue(value: string): number {
  const version = Number(value);
  const inRange =
    version >= POSTGRES_VERSION_RANGE.min &&
    version <= POSTGRES_VERSION_RANGE.max;
  if (!inRange) {
    throw new Error(
      `${label("postgresVersion")} must be from ${POSTGRES_VERSION_RANGE.min} to ${POSTGRES_VERSION_RANGE.max}, not ${value}.`,
    );
  }
  return version;
}

export function postgresVersions(
  value: string,
  environments: readonly string[],
): PerEnvironment<number> {
  return parsePerEnvironment(
    label("postgresVersion"),
    list(value),
    Number(TERRAFORM_DEFAULTS.postgresVersion),
    environments,
    postgresVersionValue,
  );
}

function computeUnitsValue(value: string): ComputeUnits {
  const dash = value.indexOf("-");
  const min = Number(value.slice(0, dash));
  const max = Number(value.slice(dash + 1));
  if (min > max) {
    throw new Error(
      `${label("neonComputeUnits")} has a minimum above its maximum (${value}).`,
    );
  }
  return { min, max };
}

export function tokens(value: string, environments: readonly string[]) {
  if (value === DERIVED) return undefined;
  return list(value).map((entry): TokenEntry => {
    const colon = entry.indexOf(":");
    if (colon === -1) return { job: entry, environment: undefined };
    const [job, environment] = splitPair(entry);
    if (!environments.includes(environment)) {
      throw new Error(
        `${label("tokens")} names ${environment}, which is not one of terraform.environments (${environments.join(", ")}).`,
      );
    }
    return { job, environment };
  });
}

export function providerOverrides(
  key: TextAnswer,
  value: string,
): Map<string, string> {
  const overrides = new Map<string, string>();
  for (const entry of list(value)) {
    const [provider, setting] = splitPair(entry);
    if (overrides.has(provider)) {
      throw new Error(`${label(key)} lists ${provider} twice.`);
    }
    overrides.set(provider, setting);
  }
  return overrides;
}

function providers(answers: Answers): Record<string, ProviderSpec> {
  const versions = providerOverrides(
    "providerVersions",
    text(answers, "providerVersions"),
  );
  const sources = providerOverrides(
    "providerSources",
    text(answers, "providerSources"),
  );
  const out: Record<string, ProviderSpec> = {};
  for (const [name, spec] of Object.entries(PROVIDER_DEFAULTS)) {
    out[name] = {
      source: sources.get(name) ?? spec.source,
      version: versions.get(name) ?? spec.version,
    };
  }
  return out;
}

const NAME = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

function defaultNamePrefix(appName: string): string {
  const name = appName
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  if (!NAME.test(name)) {
    throw new Error(
      `${label("namePrefix")} cannot be derived from the app name "${appName}"; pass --answer ${TERRAFORM_MODULE_ID}.namePrefix=<${NAME_FORMAT}>.`,
    );
  }
  return name;
}

function defaultKeysPrefix(appName: string): string {
  const name = appName
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, "_")
    .replace(/^[^A-Z]+|_+$/g, "");
  return name === "" ? "" : `${name}_`;
}

// Every name a bucket gets is checked, the state bucket included: a prefix
// that fits one environment can push a longer one past the limit.
function checkBucketName(key: string, bucket: string): void {
  if (BUCKET_PATTERN.test(bucket)) return;
  const tooLong = bucket.length > BUCKET_NAME_MAX;
  const reason = tooLong
    ? `${bucket.length} characters long, over the ${BUCKET_NAME_MAX} buckets allow`
    : `not ${BUCKET_FORMAT}`;
  throw new Error(
    `${label(key)} makes the bucket name ${bucket} ${reason}; pass a shorter ${TERRAFORM_MODULE_ID}.namePrefix, ${TERRAFORM_MODULE_ID}.r2BucketSuffix or ${TERRAFORM_MODULE_ID}.stateBucket.`,
  );
}

function checkEnvsDir(envsDir: string): void {
  const first = envsDir.split("/")[0];
  const reserved: readonly string[] = Object.values(ROOT_DIRS);
  if (first !== undefined && reserved.includes(first)) {
    throw new Error(
      `${label("envsDir")} must not start with ${reserved.join(", ")}, which the tree already uses; not ${envsDir}.`,
    );
  }
}

export { type Regions, regions } from "./region-answers";
export { checkedAnswer };

/** Answers come back untyped from the manifest, so each is checked here. */
export function resolveTerraformSettings(
  appName: string,
  answers: Answers,
): TerraformSettings {
  const environments = uniqueEnvironments(text(answers, "environments"));
  if (environments.includes(STATE_REGION_TARGET)) {
    throw new Error(
      `${label("environments")} cannot name an environment ${STATE_REGION_TARGET}: region and preventDestroy use ${STATE_REGION_TARGET}: for the state bucket.`,
    );
  }
  const topLevelEnvironment = orEmpty(text(answers, "topLevelEnvironment"));
  if (
    topLevelEnvironment !== undefined &&
    !environments.includes(topLevelEnvironment)
  ) {
    throw new Error(
      `${label("topLevelEnvironment")} is ${topLevelEnvironment}, which is not one of terraform.environments (${environments.join(", ")}).`,
    );
  }
  const envsDir = text(answers, "envsDir");
  checkEnvsDir(envsDir);
  const namePrefix =
    orEmpty(text(answers, "namePrefix")) ?? defaultNamePrefix(appName);
  const r2BucketSuffix = text(answers, "r2BucketSuffix");
  for (const environment of environments) {
    checkBucketName(
      "namePrefix",
      `${namePrefix}-${environment}-${r2BucketSuffix}`,
    );
  }
  const stateBucket =
    orEmpty(text(answers, "stateBucket")) ??
    `${namePrefix}-${STATE_BUCKET_SUFFIX}`;
  checkBucketName("stateBucket", stateBucket);
  const stateBackend = choice(answers, "stateBackend");
  const stateScope = parseStateScope(
    list(text(answers, "stateScope")),
    environments,
    {
      name: stateBackend,
      ownBuckets: STATE_BACKEND_ADAPTERS[stateBackend].ownBuckets,
    },
    TERRAFORM_DEFAULTS.stateScope,
  );
  const retainedState = list(text(answers, "retainedState"));
  for (const environment of [
    ...isolatedStateEnvironments({ environments, stateScope }),
    ...retainedState,
  ]) {
    checkBucketName("stateBucket", ownStateBucket(stateBucket, environment));
  }
  const regionSettings = regions(
    text(answers, "region"),
    environments,
    stateRegionValues(stateBackend),
  );
  return {
    dir: text(answers, "dir"),
    envsDir,
    environments,
    topLevelEnvironment,
    stateBackend,
    stateBucket,
    stateKeyPrefix: orEmpty(text(answers, "stateKeyPrefix")),
    stateRegion: regionSettings.state,
    stateScope,
    retainedState,
    edge: choice(answers, "edge"),
    database: choice(answers, "database"),
    regions: regionSettings.targets,
    namePrefix,
    tokens: tokens(text(answers, "tokens"), environments),
    extraTokens: parseExtraTokens(text(answers, "extraTokens"), environments),
    tokenPolicies: parseTokenPolicies(text(answers, "tokenPolicies")),
    keysDir: text(answers, "keysDir"),
    keysPrefix:
      orEmpty(text(answers, "keysPrefix")) ?? defaultKeysPrefix(appName),
    rootTokenFile: text(answers, "rootTokenFile"),
    terraformBinary: text(answers, "terraformBinary"),
    appRole: orEmpty(text(answers, "appRole")),
    terraformVersion: text(answers, "terraformVersion"),
    providers: providers(answers),
    postgresVersion: postgresVersions(
      text(answers, "postgresVersion"),
      environments,
    ),
    neonOrgId: orEmpty(text(answers, "neonOrgId")),
    ...neonNameSettings(answers, environments),
    neonOwnerRole: orEmpty(text(answers, "neonOwnerRole")),
    neonComputeUnits: perEnvironment<ComputeUnits | undefined>(
      answers,
      "neonComputeUnits",
      environments,
      undefined,
      computeUnitsValue,
    ),
    neonHistoryRetentionSeconds: perEnvironment<number | undefined>(
      answers,
      "neonHistoryRetentionSeconds",
      environments,
      undefined,
      Number,
    ),
    ...guards(answers, environments),
    hyperdriveCaching: perEnvironment(
      answers,
      "hyperdriveCaching",
      environments,
      flagValue(TERRAFORM_DEFAULTS.hyperdriveCaching),
      flagValue,
    ),
    r2BucketSuffix,
    r2: r2Settings(answers, environments),
    ...keptParts(answers, environments),
    imports: parseImports(text(answers, "imports"), environments),
    bootstrapImports: parseBootstrapImports(text(answers, "bootstrapImports")),
    extraRoots: parseExtraRoots(text(answers, "extraRoots"), environments),
  };
}
