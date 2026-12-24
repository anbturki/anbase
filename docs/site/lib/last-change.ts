import { execFileSync } from "node:child_process";

function git(args: string[]): string | undefined {
  try {
    return execFileSync("git", args, {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
    }).trim();
  } catch {
    return undefined;
  }
}

// A shallow clone dates every file by its newest commit.
const hasHistory = git(["rev-parse", "--is-shallow-repository"]) === "false";

/** When git last changed the file, or nothing when that cannot be known. */
export function lastChange(file: string): string | undefined {
  if (!hasHistory) return undefined;
  return git(["log", "-1", "--format=%cI", "--", file]) || undefined;
}
