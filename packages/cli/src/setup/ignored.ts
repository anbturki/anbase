import { ExecError, type UpgradeExec } from "@anbase/scaffold";
import { ENV_FILE } from "./env-file";

/** `git check-ignore`: 0 is ignored, 1 is not, 128 is no repository. */
const NOT_IGNORED = 1;

/** Warnings when a commit would take .env and its secrets along. */
export async function committableEnv(
  exec: UpgradeExec,
  cwd: string,
): Promise<string[]> {
  try {
    await exec("git", ["check-ignore", "--quiet", ENV_FILE], {
      cwd,
      silent: true,
    });
    return [];
  } catch (err) {
    if (!(err instanceof ExecError) || err.exitCode !== NOT_IGNORED) return [];
    return [
      `git does not ignore ${ENV_FILE}, which holds secrets: add it to .gitignore, and run git rm --cached ${ENV_FILE} if it is already committed.`,
    ];
  }
}
