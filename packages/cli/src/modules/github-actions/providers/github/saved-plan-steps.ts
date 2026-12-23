import { JOB, WORKFLOW } from "../../constants";
import type {
  CiPlan,
  CiSavedPlan,
  CiTerraform,
  CiTerraformEnvironment,
} from "../../plan";
import { PLAN_PASSPHRASE_SECRET } from "../../saved-plan";
import {
  action,
  beforeCheckout,
  expression,
  PLAN_FILE,
  reference,
  repositoryPath,
} from "./steps";
import { map, type YamlMap } from "./yaml";

/** The tf-apply input naming the tf-plan run whose plan it applies. */
export const PLAN_RUN_INPUT = "plan_run_id";

const PLAN_STEP_ID = "plan";
const CHANGES_OUTPUT = "changes";
const ENCRYPTED_PLAN = `${PLAN_FILE}.gpg`;
// The step reads the passphrase under the secret's default name, whatever secretNames calls the secret.
const PASSPHRASE_ENV = PLAN_PASSPHRASE_SECRET;
const PLAN_RUN_ENV = "PLAN_RUN_ID";
const ARTIFACT_PREFIX = `${PLAN_FILE}-`;

/** The events whose tf-plan runs save a plan: a push to applyBranch, or a manual run. */
const SAVING_EVENTS = ["push", "workflow_dispatch"] as const;

const SAVING_EVENT_CONDITION = SAVING_EVENTS.map(
  (event) => `github.event_name == '${event}'`,
).join(" || ");

/** A saved plan exists only for a push or manual run that found changes. */
const SAVE_CONDITION = `(${SAVING_EVENT_CONDITION}) && steps.${PLAN_STEP_ID}.outputs.${CHANGES_OUTPUT} == 'true'`;

function artifactName(environment: CiTerraformEnvironment): string {
  return `${ARTIFACT_PREFIX}${environment.name}`;
}

/** The plan command's step, recording whether it found changes for the save steps. */
export function savedPlanStep(
  planCommand: string,
  env: YamlMap | undefined,
): YamlMap {
  return map(
    {
      name: "Plan",
      id: PLAN_STEP_ID,
      env,
      run: `set +e
${planCommand}
code=$?
set -e
case "$code" in
  0) echo "${CHANGES_OUTPUT}=false" >>"$GITHUB_OUTPUT" ;;
  2) echo "${CHANGES_OUTPUT}=true" >>"$GITHUB_OUTPUT" ;;
  *) exit "$code" ;;
esac
`,
    },
    {
      lead: "The read-only state keys cannot write the lock, so the plan runs without it.",
    },
  );
}

function passphraseEnv(saved: CiSavedPlan): YamlMap {
  return map({ [PASSPHRASE_ENV]: reference(saved.passphrase) });
}

const REQUIRE_PASSPHRASE = `: "\${${PASSPHRASE_ENV}:?${PASSPHRASE_ENV} is not set}"`;

/** Encrypts the plan (it holds the prior state in cleartext, secrets included) and uploads it for tf-apply. */
export function savePlanSteps(
  terraform: CiTerraform,
  saved: CiSavedPlan,
  environment: CiTerraformEnvironment,
  rootEnv: string,
): YamlMap[] {
  return [
    map(
      {
        name: "Encrypt the plan",
        if: SAVE_CONDITION,
        env: passphraseEnv(saved),
        run: `${REQUIRE_PASSPHRASE}
gpg --batch --yes --quiet --pinentry-mode loopback --passphrase-fd 0 \\
  --symmetric --cipher-algo AES256 --output "$${rootEnv}/${ENCRYPTED_PLAN}" "$${rootEnv}/${PLAN_FILE}" <<<"$${PASSPHRASE_ENV}"
rm -f "$${rootEnv}/${PLAN_FILE}"
`,
      },
      {
        lead: "A plan file holds the prior state in cleartext, sensitive values included, so it leaves the runner encrypted.",
      },
    ),
    map({
      uses: action("uploadArtifact"),
      if: SAVE_CONDITION,
      with: map({
        name: artifactName(environment),
        path: repositoryPath(
          terraform.projectPath,
          `${environment.root}/${ENCRYPTED_PLAN}`,
        ),
        "if-no-files-found": "error",
        "retention-days": saved.retentionDays,
      }),
    }),
  ];
}

/** The apply job reads another run's artifacts and jobs. */
export const SAVED_PLAN_PERMISSIONS = map({
  contents: "read",
  actions: "read",
});

/** Refuses a run that is not a successful tf-plan job for this environment on the commit being applied. */
function checkRunStep(
  plan: CiPlan,
  terraform: CiTerraform,
  environment: CiTerraformEnvironment,
): YamlMap {
  const workflow = plan.settings.fileNames[WORKFLOW.tfPlan];
  const job = `${JOB.plan} ${environment.name}`;
  return map({
    name: "Check the plan run",
    "working-directory": beforeCheckout(plan),
    env: map({
      GH_TOKEN: expression("github.token"),
      [PLAN_RUN_ENV]: expression(`inputs.${PLAN_RUN_INPUT}`),
    }),
    run: `[[ "$${PLAN_RUN_ENV}" =~ ^[0-9]+$ ]] || {
  echo "::error::${PLAN_RUN_INPUT} must be a numeric run id"
  exit 1
}
run="$(gh run view "$${PLAN_RUN_ENV}" --repo "$GITHUB_REPOSITORY" --json workflowName,event,headBranch,headSha,jobs)"
if ! jq -e --arg workflow "${workflow}" --arg branch "${terraform.branch}" --arg sha "$GITHUB_SHA" --arg job "${job}" '
    .workflowName == $workflow
    and (.event | IN(${SAVING_EVENTS.map((event) => `"${event}"`).join(", ")}))
    and .headBranch == $branch
    and .headSha == $sha
    and any(.jobs[]; .name == $job and .conclusion == "success")
  ' <<<"$run" >/dev/null; then
  echo "::error::run $${PLAN_RUN_ENV} is not a successful ${workflow} '${job}' job on the ${terraform.branch} commit being applied ($GITHUB_SHA); run ${workflow} on ${terraform.branch} and pass that run's id"
  exit 1
fi
`,
  });
}

export interface LoadPlanOptions {
  readonly plan: CiPlan;
  readonly terraform: CiTerraform;
  readonly environment: CiTerraformEnvironment;
  readonly saved: CiSavedPlan;
  /** The job env variable holding the root's directory. */
  readonly rootEnv: string;
}

/** Before the checkout: the run check. After it: the download and the decryption. */
export function loadPlanSteps({
  plan,
  terraform,
  environment,
  saved,
  rootEnv,
}: LoadPlanOptions): {
  readonly check: YamlMap;
  readonly load: readonly YamlMap[];
} {
  const download = map({
    uses: action("downloadArtifact"),
    with: map({
      name: artifactName(environment),
      path: repositoryPath(terraform.projectPath, environment.root),
      "run-id": expression(`inputs.${PLAN_RUN_INPUT}`),
      "github-token": expression("github.token"),
    }),
  });
  const decrypt = map({
    name: "Decrypt the plan",
    env: passphraseEnv(saved),
    run: `${REQUIRE_PASSPHRASE}
gpg --batch --yes --quiet --pinentry-mode loopback --passphrase-fd 0 \\
  --decrypt --output "$${rootEnv}/${PLAN_FILE}" "$${rootEnv}/${ENCRYPTED_PLAN}" <<<"$${PASSPHRASE_ENV}"
`,
  });
  return {
    check: checkRunStep(plan, terraform, environment),
    load: [download, decrypt],
  };
}
