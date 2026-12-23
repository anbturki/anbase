import { rangeFloor, specName, specRange } from "@anbase/scaffold";
import { flagSpelling } from "../contract/spelling";
import { VALUE_FLAG } from "./flags";

export const DEPENDENCY_FLAG = flagSpelling(VALUE_FLAG.dependency);

/**
 * Overrides that name no package this run installs, name one a second time,
 * or carry no single semver range (an exact version, or `^`, `~`, `>=`, `=`
 * before a full version).
 */
export function unusableOverrides(
  dependencies: readonly string[],
  overrides: readonly string[],
): string[] {
  const installed = new Set(dependencies.map(specName));
  const seen = new Set<string>();
  return overrides.filter((entry) => {
    const name = specName(entry);
    const isRepeat = seen.has(name);
    seen.add(name);
    // `rangeFloor` trims before matching, so a range padded with whitespace
    // would pass validation here and still reach `bun add` untrimmed.
    const range = specRange(entry) ?? "";
    const hasSemverRange = range === range.trim() && rangeFloor(range) !== null;
    return isRepeat || !hasSemverRange || !installed.has(name);
  });
}

/** What a run's `--dependency` overrides the installs of, as its refusal names them. */
export const OVERRIDE_SUBJECTS = ["components", "modules"] as const;
export type OverrideSubject = (typeof OVERRIDE_SUBJECTS)[number];
export const OVERRIDE_SUBJECT = {
  components: "components",
  modules: "modules",
} as const satisfies Record<OverrideSubject, OverrideSubject>;

export interface OverrideProblem {
  readonly message: string;
  readonly hint: string;
}

/** Why `--dependency` was refused, and the packages it may name. */
export function overrideProblem(
  unusable: readonly string[],
  installable: readonly string[],
  subject: OverrideSubject,
): OverrideProblem {
  const names = [...new Set(installable.map(specName))];
  const hint = names.length
    ? `Pass ${DEPENDENCY_FLAG} <name>@<range> once per package these ${subject} install (${names.join(", ")}), with an exact version or a ^, ~, >= or = range.`
    : `These ${subject} install no package ${DEPENDENCY_FLAG} can name; drop the flag.`;
  return {
    message: `${DEPENDENCY_FLAG} ${unusable.join(", ")} names no package these ${subject} install, names one twice, or has no semver range.`,
    hint,
  };
}
