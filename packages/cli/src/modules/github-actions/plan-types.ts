import type { SyncedRootOutput } from "../terraform/contract";
import type {
  CheckScript,
  CiProvider,
  CredentialSource,
  DeployTarget,
  JobKind,
  TerraformAccess,
  WorkflowKind,
} from "./constants";
import type { ACTIONLINT_PIN } from "./pins";
import type { ActionsSettings } from "./settings";
import type {
  TerraformBinary,
  TerraformCi,
  TerraformCredential,
} from "./terraform-facts";
import type { CiWorkerSecret, CiWorkerVar } from "./worker-runtime";

/** A secret or variable as the workflows name it. */
export interface CiRef {
  readonly name: string;
  readonly source: CredentialSource;
}

export interface CiDatabase {
  readonly image: string;
  readonly user: string;
  readonly password: string;
  readonly database: string;
  readonly port: number;
  readonly dir: string;
  /** Every connection variable the migrations and tests read, with its CI value. */
  readonly env: Readonly<Record<string, string>>;
  readonly ownerUrlEnv: string;
  readonly appRole:
    | { readonly role: string; readonly passwordEnv: string }
    | undefined;
}

export interface CiChecks {
  readonly actionlint: typeof ACTIONLINT_PIN | undefined;
  /** Scripts run before the database is migrated. */
  readonly before: readonly CheckScript[];
  /** Scripts run after it, which may reach it. */
  readonly after: readonly CheckScript[];
  readonly database: CiDatabase | undefined;
  /** The checks job's environment: the database's, modules' test values and ciEnv. */
  readonly env: Readonly<Record<string, string>>;
}

export interface CiCredential extends TerraformCredential {
  readonly ref: CiRef;
}

export interface CiTerraformEnvironment {
  readonly name: string;
  /** The root's directory from the project root. */
  readonly root: string;
  /** The protected environment the apply waits on. */
  readonly apply: CiProtectedEnvironment;
  readonly credentials: Readonly<
    Record<TerraformAccess, readonly CiCredential[]>
  >;
  /** The keys-dir name of the plan token, which every token variable reads. */
  readonly planTokenKey: string | undefined;
  /** With driftCheck: the outputs of this root that other modules' answers must hold. */
  readonly synced: readonly SyncedRootOutput[];
}

export interface CiTerraform {
  readonly binary: TerraformBinary;
  /** The CLI version the workflows install. */
  readonly version: string;
  readonly facts: TerraformCi;
  readonly environments: readonly CiTerraformEnvironment[];
  /** The only branch applies run from. */
  readonly branch: string;
  /** undefined: tf-apply makes its own plan. */
  readonly savedPlan: CiSavedPlan | undefined;
  /** The project's directory from the repository root, which artifact and annotation paths start with. */
  readonly projectPath: string | undefined;
}

/** tf-plan saves an encrypted plan per environment on applyBranch; tf-apply applies that plan. */
export interface CiSavedPlan {
  readonly passphrase: CiRef;
  readonly retentionDays: number;
}

/** A CI environment a job waits on: its name and required reviewers. */
export interface CiProtectedEnvironment {
  readonly name: string;
  readonly reviewers: readonly string[];
}

export interface CiJob {
  readonly runner: string;
  readonly timeout: number;
}

export interface CiDeployTarget {
  readonly target: DeployTarget;
  readonly dir: string;
  readonly script: string;
  readonly variables: readonly CiRef[];
  readonly secrets: readonly CiRef[];
  /** Worker variables the deploy sets with --var. */
  readonly workerVars: readonly CiWorkerVar[];
  /** Worker secrets the deploy uploads with --secrets-file. */
  readonly workerSecrets: readonly CiWorkerSecret[];
}

export interface CiDeployEnvironment {
  readonly name: string;
  /** The Cloudflare token wrangler deploys with, and the keys-dir file setup-ci reads it from. */
  readonly token: CiRef;
  readonly tokenKey: string;
  readonly environment: CiProtectedEnvironment;
  readonly gate: CiRef | undefined;
  readonly accountId: CiRef;
  readonly migration: CiMigration | undefined;
  readonly onPush: boolean;
  readonly job: CiJob;
  readonly targets: readonly CiDeployTarget[];
}

export interface CiMigration {
  readonly dir: string;
  readonly secret: CiRef;
  /** The variable drizzle.config.ts reads the owner URL from. */
  readonly env: string;
}

export interface CiDeploy {
  readonly environments: readonly CiDeployEnvironment[];
  /** The branch pushes deploy from and the environments accept. */
  readonly branch: string;
  readonly tokenEnv: string;
  readonly accountIdEnv: string;
}

/** Everything the workflows do, independent of the CI provider that runs them. */
export interface CiPlan {
  readonly provider: CiProvider;
  readonly settings: ActionsSettings;
  readonly workflows: readonly WorkflowKind[];
  /** The local registry host a lockfile must not hold, since a runner cannot reach it. */
  readonly localRegistry: string | undefined;
  readonly checks: CiChecks;
  readonly terraform: CiTerraform | undefined;
  readonly deploy: CiDeploy | undefined;
  readonly jobs: Readonly<Record<JobKind, CiJob>>;
  /** Branches whose pushes run ci itself, not through deploy. */
  readonly ciPushBranches: readonly string[];
  readonly warnings: readonly string[];
}
