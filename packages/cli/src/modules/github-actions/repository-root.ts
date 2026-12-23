import { existsSync, realpathSync } from "node:fs";
import { dirname, join, relative, sep } from "node:path";
import { GITHUB_ACTIONS_MODULE_ID } from "./constants";

// `.git` is a directory in a clone and a file in a worktree or submodule.
const GIT_MARKER = ".git";

/** The project's path from the root of the git repository holding it: "" at the root, undefined outside one. */
export function pathFromRepositoryRoot(cwd: string): string | undefined {
  const project = realpathSync(cwd);
  let current = project;
  while (!existsSync(join(current, GIT_MARKER))) {
    const parent = dirname(current);
    if (parent === current) return undefined;
    current = parent;
  }
  return relative(current, project).split(sep).join("/");
}

/** A warning when the projectPath answer does not match where the project sits in its repository. */
export function projectPathWarning(
  cwd: string,
  projectPath: string | undefined,
): string | undefined {
  const actual = pathFromRepositoryRoot(cwd);
  if (actual === undefined || actual === (projectPath ?? "")) return undefined;
  const fix = `--answer ${GITHUB_ACTIONS_MODULE_ID}.projectPath=${actual}`;
  const label = `${GITHUB_ACTIONS_MODULE_ID}: `;
  if (projectPath === undefined) {
    return `${label}this project is ${actual} inside its git repository, and GitHub runs only the repository root's .github/workflows, so these workflows never run; set ${fix}, then run the sync-workflows script it writes.`;
  }
  if (actual === "") {
    return `${label}projectPath is ${projectPath}, but this project is its git repository's root; set it to empty with ${fix}`;
  }
  return `${label}projectPath is ${projectPath}, but this project is ${actual} inside its git repository; set ${fix}`;
}
