import { posix } from "node:path";
import type { CiPlan } from "../../plan";
import { WORKFLOWS_DIR } from "./steps";
import { setupScriptPath } from "./validate";
import { map, type YamlMap } from "./yaml";

const SYNC_SCRIPT_NAME = "sync-workflows";
const CHECK_FLAG = "--check";

/** Next to the setup script: copies the workflows to the repository root. */
export function syncScriptPath(plan: CiPlan): string {
  return posix.join(posix.dirname(setupScriptPath(plan)), SYNC_SCRIPT_NAME);
}

const CURRENT_DIR = ".";

// From `path` back to where it starts; "." for a path that is already there.
function upTo(path: string): string {
  if (path === CURRENT_DIR) return CURRENT_DIR;
  return path
    .split("/")
    .map(() => "..")
    .join("/");
}

function workflowFiles(paths: readonly string[]): string[] {
  const prefix = `${WORKFLOWS_DIR}/`;
  return paths
    .filter((path) => path.startsWith(prefix))
    .map((path) => path.slice(prefix.length));
}

// GitHub runs only the repository root's .github/workflows and does not
// follow a symlink there (github.com/orgs/community/discussions/109744), so
// the workflows are copied.
function script(plan: CiPlan, projectPath: string, files: readonly string[]) {
  const self = syncScriptPath(plan);
  return `#!/usr/bin/env bash
# Copies the workflows anbase generates in this project to the repository root's ${WORKFLOWS_DIR}, the only place GitHub runs them.
# ${CHECK_FLAG} copies nothing and exits 1 naming each one that is missing there or differs.
set -euo pipefail

project="$(cd "$(dirname "\${BASH_SOURCE[0]}")/${upTo(posix.dirname(self))}" && pwd)"
root="$(cd "$project/${upTo(projectPath)}" && pwd)"
mode="\${1:-}"
case "$mode" in
  "" | ${CHECK_FLAG}) ;;
  *)
    echo "usage: ${SYNC_SCRIPT_NAME} [${CHECK_FLAG}]" >&2
    exit 2
    ;;
esac

stale=()
for file in ${files.join(" ")}; do
  if ! cmp -s "$project/${WORKFLOWS_DIR}/$file" "$root/${WORKFLOWS_DIR}/$file"; then
    stale+=("$file")
  fi
done
if ((\${#stale[@]} == 0)); then
  exit 0
fi

if [[ "$mode" == ${CHECK_FLAG} ]]; then
  for file in "\${stale[@]}"; do
    echo "::error file=${WORKFLOWS_DIR}/$file::${WORKFLOWS_DIR}/$file is not the workflow ${projectPath}/${WORKFLOWS_DIR}/$file holds; run bash ${projectPath}/${self} and commit the result"
  done
  exit 1
fi

mkdir -p "$root/${WORKFLOWS_DIR}"
for file in "\${stale[@]}"; do
  cp "$project/${WORKFLOWS_DIR}/$file" "$root/${WORKFLOWS_DIR}/$file"
  echo "copied ${WORKFLOWS_DIR}/$file"
done
`;
}

/** The sync script, when the project is not the repository root. */
export function syncScript(
  plan: CiPlan,
  paths: readonly string[],
): string | undefined {
  const projectPath = plan.settings.projectPath;
  if (projectPath === undefined) return undefined;
  return script(plan, projectPath, workflowFiles(paths));
}

/** ci fails while the repository root runs other workflows than these. */
export function syncCheckStep(plan: CiPlan): YamlMap | undefined {
  if (plan.settings.projectPath === undefined) return undefined;
  return map({
    name: "Check the repository root runs these workflows",
    run: `bash ${syncScriptPath(plan)} ${CHECK_FLAG}`,
  });
}
