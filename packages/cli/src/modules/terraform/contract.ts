import type { Answers } from "@anbase/scaffold";
import { stateRegionValues } from "./catalog";
import {
  ACCOUNT_ID_KEY,
  tokenFileVariable,
  tokenKeyName,
} from "./cloudflare-account";
import { ROOT_DIRS, type StateBackend } from "./constants";
import { NEON_API_KEY, OWNER_DATABASE_URL_OUTPUT } from "./database/neon";
import { tokenKey } from "./edge/cloudflare-tokens";
import { keysDirVariable } from "./keys";
import type { PerEnvironment } from "./per-environment";
import { SCRIPT_NAMES, syncLabels } from "./scripts";
import {
  checkedAnswer,
  postgresVersions,
  providerOverrides,
  type Regions,
  regions,
  resolveTerraformSettings,
  type TokenEntry,
  tokens,
} from "./settings";
import { shellPath } from "./shell";
import type { SiblingAnswers } from "./siblings";
import { STATE_BACKEND_ADAPTERS } from "./state";
import { R2_STATE_KEYS } from "./state/r2";
import type { StateKeyPair } from "./state/state-backend-port";
import { environmentRootDir, renderTree } from "./tree";

/**
 * What other modules may read of the terraform module: its closed sets, the
 * paths and variable names its scripts use, and the outputs they read. Kept
 * small and stable; everything else is internal.
 */
export {
  DATABASE_PROVIDERS,
  type DatabaseProvider,
  EDGE_PROVIDERS,
  type EdgeProvider,
  STATE_BACKENDS,
  type StateBackend,
  TERRAFORM_MODULE_ID,
} from "./constants";
export type { StateKeyPair };
export { ACCOUNT_ID_KEY, tokenKey, tokenKeyName };

/** Scripts by name, relative to the Terraform directory. */
export const TERRAFORM_SCRIPTS = {
  tf: `${ROOT_DIRS.bin}/${SCRIPT_NAMES.tf}`,
  ciKeys: `${ROOT_DIRS.bin}/${SCRIPT_NAMES.ciKeys}`,
  syncAnswers: `${ROOT_DIRS.bin}/${SCRIPT_NAMES.syncAnswers}`,
} as const;
export type TerraformScript = keyof typeof TERRAFORM_SCRIPTS;

/** Root outputs other modules read. */
export const TERRAFORM_OUTPUTS = {
  ownerDatabaseUrl: OWNER_DATABASE_URL_OUTPUT,
} as const;

export interface TerraformContract {
  /** The Terraform directory, from the project root. */
  readonly dir: string;
  readonly keysPrefix: string;
  /** The variable that points the scripts at a keys dir, e.g. in CI. */
  readonly keysDirVariable: string;
  /** The variable that feeds one token file to every token variable. */
  readonly tokenFileVariable: string;
  readonly terraformBinary: string;
  /** The keys dir as the scripts' bash reads it (`~` becomes `$HOME`). */
  readonly keysDir: string;
  /** The environment roots, in the order the answer lists them. */
  readonly environments: readonly string[];
  /** A script's path from the project root. */
  scriptPath(script: TerraformScript): string;
  /** An environment root's path from the project root. */
  rootPath(environment: string): string;
  /** Tokens bootstrap issues for the project's own resources, which apply jobs hand to the roots. */
  readonly extraTokens: readonly TokenEntry[];
  /** Roots the project keeps by hand, which CI plans and applies next to the environments. */
  readonly extraRoots: readonly {
    readonly name: string;
    readonly path: string;
  }[];
  /** The keys-dir state keys an environment root reads, per the state backend; undefined when its credentials come from elsewhere. */
  stateKeys(environment: string): StateKeyPair | undefined;
}

/** The contract for one project, from the terraform answers it recorded. Throws on an invalid answer. */
export function resolveTerraformContract(
  appName: string,
  answers: Answers,
): TerraformContract {
  const settings = resolveTerraformSettings(appName, answers);
  return {
    dir: settings.dir,
    keysPrefix: settings.keysPrefix,
    keysDirVariable: keysDirVariable(settings.keysPrefix),
    tokenFileVariable: tokenFileVariable(settings.keysPrefix),
    terraformBinary: settings.terraformBinary,
    keysDir: shellPath(settings.keysDir),
    environments: settings.environments,
    scriptPath: (script) => `${settings.dir}/${TERRAFORM_SCRIPTS[script]}`,
    rootPath: (environment) =>
      `${settings.dir}/${environmentRootDir(settings, environment)}`,
    extraTokens: settings.extraTokens,
    extraRoots: settings.extraRoots.map((root) => ({
      name: root.name,
      path: `${settings.dir}/${root.path}`,
    })),
    stateKeys: (environment) =>
      STATE_BACKEND_ADAPTERS[settings.stateBackend].stateKeys(
        settings,
        environment,
      ),
  };
}

export { checkTerraformAnswers } from "./answers";
export { STATE_REGION_TARGET } from "./constants";
export {
  CLOUDFLARE_TOKEN_JOBS as TOKEN_JOBS,
  type TokenJob,
} from "./edge/cloudflare-tokens";
export type { PerEnvironment } from "./per-environment";
export type { Regions, TokenEntry } from "./settings";

/** Keys-dir file names the scripts read, besides the token files (`tokenKeyName`). */
export const TERRAFORM_KEYS = {
  cloudflareAccountId: ACCOUNT_ID_KEY,
  neonApiKey: NEON_API_KEY,
  /** `rw` is what bin/tf reads; CI may write the read-only values under those names for plans. */
  r2State: R2_STATE_KEYS,
} as const;

/** A root output one module's answer records, and the entry labels (`<env>:`, or empty for the top-level Worker) it fills. */
export interface SyncedRootOutput {
  readonly module: string;
  readonly answer: string;
  readonly output: string;
  readonly environment: string;
  readonly labels: readonly string[];
}

const ANSWER_SEPARATOR = ".";

/** Each environment root's outputs that bin/sync-answers records as other modules' answers, from the answers terraform and its siblings recorded. */
export function syncedRootOutputs(
  appName: string,
  answers: Answers,
  siblings: SiblingAnswers,
): SyncedRootOutput[] {
  return renderTree(appName, answers, siblings).synced.flatMap((synced) => {
    const at = synced.answer.indexOf(ANSWER_SEPARATOR);
    return synced.roots.map((root) => ({
      module: synced.answer.slice(0, at),
      answer: synced.answer.slice(at + 1),
      output: synced.output,
      environment: root.environment,
      labels: syncLabels(root),
    }));
  });
}

export type { SiblingAnswers as TerraformSiblingAnswers } from "./siblings";

/** A recorded `tokens` answer as terraform reads it; undefined when empty (derived). */
export function parseTokensAnswer(
  value: string,
  environments: readonly string[],
): readonly TokenEntry[] | undefined {
  return tokens(checkedAnswer("tokens", value), environments);
}

/** A recorded `region` answer as terraform reads it, the state bucket's region checked against the backend. */
export function parseRegionAnswer(
  value: string,
  environments: readonly string[],
  stateBackend: StateBackend,
): Regions {
  return regions(
    checkedAnswer("region", value),
    environments,
    stateRegionValues(stateBackend),
  );
}

/** A recorded `providerSources` answer as terraform reads it: source by provider. */
export function parseProviderSourcesAnswer(
  value: string,
): ReadonlyMap<string, string> {
  return providerOverrides(
    "providerSources",
    checkedAnswer("providerSources", value),
  );
}

/** A recorded `postgresVersion` answer as terraform reads it: a major version per environment. */
export function parsePostgresVersionAnswer(
  value: string,
  environments: readonly string[],
): PerEnvironment<number> {
  return postgresVersions(
    checkedAnswer("postgresVersion", value),
    environments,
  );
}
