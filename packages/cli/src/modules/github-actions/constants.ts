import type { BuiltInModuleId } from "../../module-ids";

export const GITHUB_ACTIONS_MODULE_ID =
  "github-actions" as const satisfies BuiltInModuleId;

/** The workflows the module can generate. */
export const WORKFLOW_KINDS = ["ci", "tf-plan", "tf-apply", "deploy"] as const;
export type WorkflowKind = (typeof WORKFLOW_KINDS)[number];

/** Each workflow kind by name, for the places that spell one. */
export const WORKFLOW = {
  ci: "ci",
  tfPlan: "tf-plan",
  tfApply: "tf-apply",
  deploy: "deploy",
} as const satisfies Readonly<Record<string, WorkflowKind>>;

/** Root scripts a CI run can call, in the order it calls them. */
export const CHECK_SCRIPTS = ["lint", "typecheck", "test", "build"] as const;
export type CheckScript = (typeof CHECK_SCRIPTS)[number];

/** Checks that run after the database is migrated, since they may reach it. */
export const DATABASE_CHECKS: readonly CheckScript[] = ["test", "build"];

/** Every job the workflows hold, each with its own timeout. */
export const JOB_KINDS = [
  "actionlint",
  "checks",
  "fmt",
  "plan",
  "apply",
  "deploy",
] as const;
export type JobKind = (typeof JOB_KINDS)[number];

/** Each job kind by name, for the places that spell one. */
export const JOB = {
  actionlint: "actionlint",
  checks: "checks",
  fmt: "fmt",
  plan: "plan",
  apply: "apply",
  deploy: "deploy",
} as const satisfies { readonly [K in JobKind]: K };

/** A job setting keyed `deploy.<env>` applies to that environment's deploy job only. */
export const JOB_SCOPE_SEPARATOR = ".";

/** The Workers apps a deploy step releases, as deploy variables and secrets scope them. */
export const DEPLOY_TARGETS = ["backend", "client"] as const;
export type DeployTarget = (typeof DEPLOY_TARGETS)[number];
export const DEPLOY_TARGET = {
  backend: "backend",
  client: "client",
} as const satisfies { readonly [K in DeployTarget]: K };

/** `<scope>:<value>` in the per-environment answers; `<env>.<target>` scopes to one app of one environment. */
export const SCOPE_SEPARATOR = ":";
export const TARGET_SEPARATOR = ".";

/** CI providers a plan can be rendered for; each is one adapter under providers/. */
export const CI_PROVIDERS = ["github"] as const;
export type CiProvider = (typeof CI_PROVIDERS)[number];

/** Where a Terraform credential comes from in CI. */
export const CREDENTIAL_SOURCES = ["secret", "variable"] as const;
export type CredentialSource = (typeof CREDENTIAL_SOURCES)[number];
export const CREDENTIAL_SOURCE = {
  secret: "secret",
  variable: "variable",
} as const satisfies { readonly [K in CredentialSource]: K };

/** How it reaches `bin/tf`: a file `bin/ci-keys` writes, or an environment variable. */
export const CREDENTIAL_DELIVERIES = ["key", "env"] as const;
export type CredentialDelivery = (typeof CREDENTIAL_DELIVERIES)[number];
export const CREDENTIAL_DELIVERY = {
  key: "key",
  env: "env",
} as const satisfies { readonly [K in CredentialDelivery]: K };

/** The two things a CI job does with Terraform. */
export const TERRAFORM_ACCESS = ["plan", "apply"] as const;
export type TerraformAccess = (typeof TERRAFORM_ACCESS)[number];
export const ACCESS = {
  plan: "plan",
  apply: "apply",
} as const satisfies { readonly [K in TerraformAccess]: K };

/** How tf-apply applies: a plan it makes itself after approval, or the saved plan of a tf-plan run. */
export const APPLY_MODES = ["replan", "saved"] as const;
export type ApplyMode = (typeof APPLY_MODES)[number];
export const APPLY_MODE = {
  replan: "replan",
  saved: "saved",
} as const satisfies { readonly [K in ApplyMode]: K };

/** Placeholders the environment-name answers take. */
export const ENV_PLACEHOLDER = "{env}";
export const ENV_UPPER_PLACEHOLDER = "{ENV}";

/** Written in place of a list to mean "none of them". */
export const NONE = "none";
