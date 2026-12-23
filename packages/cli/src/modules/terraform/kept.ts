import type { Answers } from "@anbase/scaffold";
import { TERRAFORM_DEFAULTS, type TerraformAnswerKey } from "./answers";
import type { TerraformTree } from "./tree";

export const KEPT_ANSWERS = {
  retained: "retained",
  release: "release",
  retainedState: "retainedState",
} as const satisfies Record<string, TerraformAnswerKey>;

type KeptAnswer = (typeof KEPT_ANSWERS)[keyof typeof KEPT_ANSWERS];

function list(value: unknown): string[] {
  return typeof value === "string" && value !== "" ? value.split(",") : [];
}

export function keptEntries(answers: Answers, key: KeptAnswer): string[] {
  return list(answers[key]);
}

function setEntries(
  answers: Answers,
  key: KeptAnswer,
  entries: Iterable<string>,
): void {
  answers[key] = [...new Set(entries)].join(",");
}

function environmentOf(entry: string): string {
  return entry.slice(0, entry.indexOf(":"));
}

function partOf(entry: string): string {
  return entry.slice(entry.indexOf(":") + 1);
}

/**
 * Before anbase records answers itself: drops entries of environments no
 * longer listed (their roots keep their files as they are) and releases of
 * parts no longer kept, so neither comes back later with a destroy.
 */
export function tidyKept(answers: Answers): void {
  const listed = list(answers.environments ?? TERRAFORM_DEFAULTS.environments);
  const inListed = (entry: string) => listed.includes(environmentOf(entry));
  const retained = keptEntries(answers, KEPT_ANSWERS.retained).filter(inListed);
  const release = keptEntries(answers, KEPT_ANSWERS.release).filter(
    (entry) => inListed(entry) && retained.includes(entry),
  );
  setEntries(answers, KEPT_ANSWERS.retained, retained);
  setEntries(answers, KEPT_ANSWERS.release, release);
}

/** `<env>:<part>` for each part an environment rendered before and now neither renders nor keeps. */
export function droppedParts(
  previous: TerraformTree,
  next: TerraformTree,
): string[] {
  const dropped: string[] = [];
  for (const [environment, parts] of previous.rendered) {
    const rendered = next.rendered.get(environment);
    if (rendered === undefined) continue;
    const kept = next.retained.get(environment) ?? new Set<string>();
    for (const part of parts) {
      if (!rendered.has(part) && !kept.has(part)) {
        dropped.push(`${environment}:${part}`);
      }
    }
  }
  return dropped;
}

/** Kept entries whose part an environment renders again: its module call is back. */
export function renderedAgain(answers: Answers, next: TerraformTree): string[] {
  return keptEntries(answers, KEPT_ANSWERS.retained).filter(
    (entry) =>
      next.rendered.get(environmentOf(entry))?.has(partOf(entry)) === true,
  );
}

/** Records dropped parts as kept, and forgets parts that came back, with any release of them. */
export function recordKept(
  answers: Answers,
  dropped: readonly string[],
  back: readonly string[],
): void {
  const retained = [...keptEntries(answers, KEPT_ANSWERS.retained), ...dropped];
  setEntries(
    answers,
    KEPT_ANSWERS.retained,
    retained.filter((entry) => !back.includes(entry)),
  );
  setEntries(
    answers,
    KEPT_ANSWERS.release,
    keptEntries(answers, KEPT_ANSWERS.release).filter(
      (entry) => !back.includes(entry),
    ),
  );
}

/** Environments whose own state bucket bootstrap created before and now neither creates nor lets go of. */
export function droppedStateBuckets(
  previous: TerraformTree,
  next: TerraformTree,
): string[] {
  return [...previous.stateBuckets].filter(
    (environment) =>
      !next.stateBuckets.has(environment) &&
      !next.retainedState.has(environment),
  );
}

/** Recorded retained state buckets that bootstrap creates again. */
export function stateBucketsBack(
  answers: Answers,
  next: TerraformTree,
): string[] {
  return keptEntries(answers, KEPT_ANSWERS.retainedState).filter(
    (environment) => next.stateBuckets.has(environment),
  );
}

/** Records state buckets that left bootstrap, and forgets those it creates again. */
export function recordRetainedState(
  answers: Answers,
  dropped: readonly string[],
  back: readonly string[],
): void {
  const recorded = keptEntries(answers, KEPT_ANSWERS.retainedState);
  setEntries(
    answers,
    KEPT_ANSWERS.retainedState,
    [...recorded, ...dropped].filter(
      (environment) => !back.includes(environment),
    ),
  );
}

export function splitEntry(entry: string): readonly [string, string] {
  return [environmentOf(entry), partOf(entry)];
}
