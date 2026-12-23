import { label, list, splitPair } from "./answer-text";
import { REGION_TARGETS } from "./catalog";
import { STATE_REGION_TARGET } from "./constants";
import { type PerEnvironment, parsePerEnvironment } from "./per-environment";

function checkRegionValue(
  target: string,
  value: string,
  allowed?: readonly string[],
) {
  if (allowed === undefined || allowed.includes(value)) return;
  throw new Error(
    `${label("region")} ${target} must be one of ${allowed.join(", ")}, not ${value}.`,
  );
}

export interface Regions {
  readonly state: string | undefined;
  readonly targets: Map<string, PerEnvironment<string | undefined>>;
}

export function regions(
  value: string,
  environments: readonly string[],
  stateValues: readonly string[] | undefined,
): Regions {
  const byTarget = new Map<string, string[]>();
  for (const entry of list(value)) {
    const [target, rest] = splitPair(entry);
    byTarget.set(target, [...(byTarget.get(target) ?? []), rest]);
  }
  const stateEntries = byTarget.get(STATE_REGION_TARGET) ?? [];
  byTarget.delete(STATE_REGION_TARGET);
  if (stateEntries.length > 1) {
    throw new Error(`${label("region")} lists ${STATE_REGION_TARGET} twice.`);
  }
  const [state] = stateEntries;
  if (state !== undefined)
    checkRegionValue(STATE_REGION_TARGET, state, stateValues);
  const targets = new Map<string, PerEnvironment<string | undefined>>();
  for (const [target, entries] of byTarget) {
    const allowed = REGION_TARGETS[target];
    const parsed = parsePerEnvironment<string | undefined>(
      `${label("region")} ${target}`,
      entries,
      undefined,
      environments,
      (region) => {
        checkRegionValue(target, region, allowed);
        return region;
      },
    );
    targets.set(target, parsed);
  }
  return { state, targets };
}
