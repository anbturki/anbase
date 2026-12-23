import type { Manifest } from "./manifest";
import type { Answers } from "./module";

export interface MergeRecordedAnswersOptions {
  /** Stands in for a module the manifest records without answers (an older manifest); none by default. */
  unrecorded?: (moduleId: string) => Answers;
}

/**
 * Each module in `passed` that the manifest records, with the passed answers
 * merged over its recorded ones: a passed key replaces only that key, and
 * every other recorded answer stays. Modules the manifest does not record
 * are left out.
 */
export function mergeRecordedAnswers(
  manifest: Manifest,
  passed: Readonly<Record<string, Answers>>,
  options: MergeRecordedAnswersOptions = {},
): Record<string, Answers> {
  const merged: Record<string, Answers> = {};
  for (const [id, answers] of Object.entries(passed)) {
    const entry = manifest.modules[id];
    if (!entry) continue;
    const recorded = entry.answers ?? options.unrecorded?.(id);
    merged[id] = { ...recorded, ...answers };
  }
  return merged;
}
