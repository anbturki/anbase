import type { Answers } from "@anbase/scaffold";
import { label, list, splitPair, text } from "./answer-text";
import type { TextAnswer } from "./answers";

export interface KeptParts {
  /** Parts each environment keeps provider configuration for after their resources left. */
  readonly retained: ReadonlyMap<string, ReadonlySet<string>>;
  /** Kept parts to destroy rather than leave in place. */
  readonly release: ReadonlyMap<string, ReadonlySet<string>>;
}

// An entry for an environment that is not listed would come back with it,
// release and all, so it is refused: anbase drops such entries when it
// records answers itself; an upgrade names them for the project to drop.
function partEntries(
  key: TextAnswer,
  value: string,
  environments: readonly string[],
): Map<string, Set<string>> {
  const out = new Map<string, Set<string>>();
  for (const entry of list(value)) {
    const [environment, part] = splitPair(entry);
    if (!environments.includes(environment)) {
      throw new Error(
        `${label(key)} names ${entry}, whose environment is not one of terraform.environments (${environments.join(", ")}); drop the entry.`,
      );
    }
    const parts = out.get(environment) ?? new Set<string>();
    parts.add(part);
    out.set(environment, parts);
  }
  return out;
}

function checkReleased(
  retained: ReadonlyMap<string, ReadonlySet<string>>,
  release: ReadonlyMap<string, ReadonlySet<string>>,
): void {
  for (const [environment, parts] of release) {
    for (const part of parts) {
      if (retained.get(environment)?.has(part)) continue;
      throw new Error(
        `${label("release")} names ${environment}:${part}, which terraform.retained does not list; a release applies only to a kept part, so drop the entry.`,
      );
    }
  }
}

export function keptParts(
  answers: Answers,
  environments: readonly string[],
): KeptParts {
  const retained = partEntries(
    "retained",
    text(answers, "retained"),
    environments,
  );
  const release = partEntries(
    "release",
    text(answers, "release"),
    environments,
  );
  checkReleased(retained, release);
  return { retained, release };
}
