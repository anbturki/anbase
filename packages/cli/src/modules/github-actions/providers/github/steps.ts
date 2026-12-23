import type { CredentialSource, JobKind, WorkflowKind } from "../../constants";
import { ACTION_PINS, type PinnedAction } from "../../pins";
import type { CiJob, CiPlan, CiRef } from "../../plan";
import type { TerraformBinary } from "../../terraform-facts";
import { commented, map, type YamlMap, type YamlNode } from "./yaml";

// GitHub runs only the workflows in this directory
// (docs.github.com/en/actions/reference/workflows-and-actions/workflow-syntax).
export const WORKFLOWS_DIR = ".github/workflows";
export const WORKFLOW_EXTENSION = ".yml";

/** The plan file tf-plan and tf-apply write and read in a root. */
export const PLAN_FILE = "tfplan";

/** The workflow_dispatch input apply and deploy take, and the separator of per-environment job ids. */
export const INPUT_KEY = "environment";
const JOB_SEPARATOR = "-";

/** A job for one environment, e.g. `deploy-prd`. */
export function environmentJobId(kind: JobKind, environment: string): string {
  return `${kind}${JOB_SEPARATOR}${environment}`;
}

// setup-bun reads package.json's packageManager, then engines.bun
// (oven-sh/setup-bun v2.2.0 src/utils.ts, the "package.json" reader).
const BUN_VERSION_FILE = "package.json";

/** Every job's token: read the repository, nothing else. */
export const READ_CONTENTS = map({ contents: "read" });

/** No token scope unless a job grants one. */
export const NO_PERMISSIONS = map({});

// `shell: bash` runs `bash --noprofile --norc -eo pipefail {0}`; without it a
// step gets `bash -e {0}`, with no pipefail
// (docs.github.com/en/actions/reference/workflows-and-actions/workflow-syntax#defaultsrunshell).
const SHELL = "bash";

/** A project path as a runner reaches it, from the repository root. */
export function repositoryPath(
  projectPath: string | undefined,
  path: string,
): string {
  return projectPath === undefined ? path : `${projectPath}/${path}`;
}

const EXCLUDE = "!";

/** A path filter for a project path, keeping a leading ! that excludes it. */
export function projectFilter(
  projectPath: string | undefined,
  filter: string,
): string {
  if (!filter.startsWith(EXCLUDE)) return repositoryPath(projectPath, filter);
  return `${EXCLUDE}${repositoryPath(projectPath, filter.slice(EXCLUDE.length))}`;
}

// The workspace itself, which exists before the checkout fills it.
const WORKSPACE_ROOT = ".";

/**
 * A run step before the checkout: the project's directory does not exist
 * yet, and bash cannot start in a missing directory (actions/runner
 * ScriptHandler.cs joins it to the workspace without checking).
 */
export function beforeCheckout(plan: CiPlan): string | undefined {
  return plan.settings.projectPath === undefined ? undefined : WORKSPACE_ROOT;
}

/** Every run step's shell, and the project's directory when it is not the repository root. */
export function workflowDefaults(plan: CiPlan): YamlMap {
  return map({
    run: map({
      shell: SHELL,
      "working-directory": plan.settings.projectPath,
    }),
  });
}

export function workflowPath(plan: CiPlan, kind: WorkflowKind): string {
  return `${WORKFLOWS_DIR}/${plan.settings.fileNames[kind]}${WORKFLOW_EXTENSION}`;
}

export function expression(text: string): string {
  return `\${{ ${text} }}`;
}

const CONTEXTS: Readonly<Record<CredentialSource, string>> = {
  secret: "secrets",
  variable: "vars",
};

export function reference(ref: CiRef): string {
  return expression(`${CONTEXTS[ref.source]}.${ref.name}`);
}

export function action(name: PinnedAction) {
  const pin = ACTION_PINS[name];
  return commented(`${pin.repository}@${pin.sha}`, pin.version);
}

export function checkout(): YamlMap {
  return map({
    uses: action("checkout"),
    with: map({ "persist-credentials": false }),
  });
}

export function setupBun(plan: CiPlan): YamlMap {
  const version = plan.settings.bunVersion;
  return map({
    uses: action("setupBun"),
    with: map({
      "bun-version": version,
      "bun-version-file":
        version === undefined
          ? repositoryPath(plan.settings.projectPath, BUN_VERSION_FILE)
          : undefined,
    }),
  });
}

// The wrapper would copy the CLI's stdout, outputs included, into step
// outputs, so both setup actions run without it.
const TERRAFORM_CLIS: Readonly<
  Record<TerraformBinary, (version: string) => YamlMap>
> = {
  terraform: (version) =>
    map({
      uses: action("setupTerraform"),
      with: map({ terraform_version: version, terraform_wrapper: false }),
    }),
  tofu: (version) =>
    map({
      uses: action("setupOpentofu"),
      with: map({ tofu_version: version, tofu_wrapper: false }),
    }),
};

/** Installs the CLI terraform.terraformBinary names, at `version`. */
export function setupTerraformCli(
  binary: TerraformBinary,
  version: string,
): YamlMap {
  return TERRAFORM_CLIS[binary](version);
}

const LOCAL_REGISTRY_ENV = "LOCAL_REGISTRY";

function registryGuard(plan: CiPlan, localHost: string): YamlMap {
  const bunfig = repositoryPath(plan.settings.projectPath, "bunfig.toml");
  return map(
    {
      name: "Require a registry the runner can reach",
      env: map({ [LOCAL_REGISTRY_ENV]: localHost }),
      run: `if grep -qF "$${LOCAL_REGISTRY_ENV}" bunfig.toml bun.lock; then
  echo "::error file=${bunfig}::@anbase resolves from the local registry, which a runner cannot reach; run anbase upgrade anbase --answer anbase.registry=npm --apply, then bun install to rewrite bun.lock"
  exit 1
fi
`,
    },
    {
      lead: "bun.lock records full tarball URLs, so a lockfile written against the local registry cannot install here.",
    },
  );
}

/** Checkout, the local registry check when it applies, Bun and a frozen install. */
export function installSteps(plan: CiPlan): YamlMap[] {
  const steps = [checkout()];
  if (plan.localRegistry !== undefined) {
    steps.push(registryGuard(plan, plan.localRegistry));
  }
  steps.push(setupBun(plan), map({ run: "bun install --frozen-lockfile" }));
  return steps;
}

type JobFields = Readonly<Record<string, YamlNode | undefined>>;

/** A job reading the repository only: `head` (name, needs, if) first, then the runner, then `body`. */
export function job(ciJob: CiJob, head: JobFields, body: JobFields): YamlMap {
  return map({
    ...head,
    "runs-on": ciJob.runner,
    "timeout-minutes": ciJob.timeout,
    permissions: READ_CONTENTS,
    ...body,
  });
}
