import type { Manifest } from "@anbase/scaffold";
import type { AnswerableModule } from "./answers";

function takesAnswers(module: AnswerableModule): boolean {
  return Object.keys(module.answerSpecs ?? {}).length > 0;
}

/**
 * An older CLI recorded no `answers` for a module applied with none. For a
 * module that takes no answers that entry means exactly `{}`: its render is
 * the same either way. So the upgrade treats it as recorded (the recorded
 * render can then serve as a missing base's ancestor) and `--apply` writes
 * `{}`. A module that takes answers keeps needing them passed once.
 */
export function withAnswerlessRecorded(
  manifest: Manifest,
  modules: readonly AnswerableModule[],
): Manifest {
  const entries = { ...manifest.modules };
  for (const module of modules) {
    const entry = entries[module.id];
    if (!entry || entry.answers !== undefined || takesAnswers(module)) continue;
    entries[module.id] = { ...entry, answers: {} };
  }
  return { ...manifest, modules: entries };
}
