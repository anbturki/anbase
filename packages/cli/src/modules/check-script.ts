import type { PackageJson } from "@anbase/scaffold";

/** The root script that says whether the project is in order. */
export const CHECK_SCRIPT = "check";

export const LINT_ONLY_CHECK = "bun run lint";

/** Used once turborepo adds the root typecheck script. */
export const LINT_AND_TYPES_CHECK = `${LINT_ONLY_CHECK} && bun run typecheck`;

/** Swaps one generated command for the other; a command the project changed stays. */
export function swapCheckScript(
  pkg: PackageJson,
  from: string,
  to: string,
): void {
  if (pkg.scripts?.[CHECK_SCRIPT] === from) pkg.scripts[CHECK_SCRIPT] = to;
}
