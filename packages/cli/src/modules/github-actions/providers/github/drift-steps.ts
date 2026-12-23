import { MANIFEST_PATH } from "@anbase/scaffold";
import type { CiTerraform, CiTerraformEnvironment } from "../../plan";
import { repositoryPath } from "./steps";
import { map, type YamlMap } from "./yaml";

/** The manifest the check reads the recorded answers from, which a path filter must watch. */
export const DRIFT_PATH = MANIFEST_PATH;

function checkLine(
  module: string,
  answer: string,
  output: string,
  label: string,
): string {
  return `check "${module}" "${answer}" "${output}" "${label}"`;
}

/**
 * Compares each output of the root that bin/sync-answers records with the
 * recorded answer. An output not in state yet (a root never applied) has
 * nothing to compare, so it is a notice, not a failure.
 */
export function driftStep(
  terraform: CiTerraform,
  environment: CiTerraformEnvironment,
  rootEnv: string,
): YamlMap | undefined {
  if (!environment.synced.length) return undefined;
  const tf = terraform.facts.contract.scriptPath("tf");
  const checks = environment.synced.flatMap((synced) =>
    synced.labels.map((label) =>
      checkLine(synced.module, synced.answer, synced.output, label),
    ),
  );
  return map(
    {
      name: "Check the recorded answers match this root",
      run: `drift=0
check() {
  local module="$1" answer="$2" output="$3" label="$4" value recorded
  if ! value="$(bash ${tf} -chdir="$${rootEnv}" output -raw "$output" 2>/dev/null)"; then
    echo "::notice::$${rootEnv} has no $output in its state yet, so there is nothing to compare"
    return
  fi
  recorded="$(jq -r --arg module "$module" --arg answer "$answer" '.modules[$module].answers[$answer] // ""' ${DRIFT_PATH})"
  if [[ ",$recorded," != *",$label$value,"* ]]; then
    echo "::error file=${repositoryPath(terraform.projectPath, DRIFT_PATH)}::$module.$answer does not record $label$value from $${rootEnv}; run ${terraform.facts.contract.scriptPath("syncAnswers")} and commit the result"
    drift=1
  fi
}
${checks.join("\n")}
exit "$drift"
`,
    },
    {
      lead: "bin/sync-answers records what each root outputs as the answers the Worker config binds; this fails until it has.",
    },
  );
}
