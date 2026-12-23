import { RESOLUTION } from "./patch";
import type { ResolutionTarget } from "./resolutions";
import type { DroppedPlan } from "./upgrade-dropped";

function isWholeFileKeep(target: ResolutionTarget): boolean {
  return target.resolution === RESOLUTION.keep && target.key === undefined;
}

/** The paths `--keep <path>` names; `<path>:<key>` never keeps a whole file. */
export function wholeFileKeeps(
  targets: readonly ResolutionTarget[],
): Set<string> {
  return new Set(targets.filter(isWholeFileKeep).map((t) => t.path));
}

/** `targets` without the `--keep <path>` ones an owned file anbase no longer generates answered. */
export function withoutKeptDrops(
  targets: readonly ResolutionTarget[],
  plan: DroppedPlan,
): ResolutionTarget[] {
  const answered = new Set([
    ...plan.dropped.map((f) => f.path),
    ...plan.outsideFilter.map((f) => f.path),
    ...plan.keepNoops,
  ]);
  return targets.filter((t) => !(isWholeFileKeep(t) && answered.has(t.path)));
}
