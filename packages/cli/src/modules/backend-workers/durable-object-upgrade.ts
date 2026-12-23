import { type Answers, type ProjectView, readManifest } from "@anbase/scaffold";
import { checkRecordedClassesKept } from "./durable-object-changes";
import { type DurableObjectPlan, parseDurableObjects } from "./durable-objects";
import { MODULE_ID } from "./plan";

function recordedObjects(answers: Answers): DurableObjectPlan | undefined {
  try {
    return parseDurableObjects(MODULE_ID, answers, {
      manifest: undefined,
      strict: false,
    });
  } catch {
    return undefined;
  }
}

/**
 * `anbase upgrade` renders in a scratch project that has no wrangler.jsonc,
 * so it refuses here, before anything is written, an answer that drops a
 * class or moves its storage, as `add` does.
 */
export async function planDurableObjectUpgrade(
  project: ProjectView,
  answers: Answers,
): Promise<readonly string[]> {
  const recorded = await readManifest(project.cwd);
  const entry = recorded?.modules[MODULE_ID];
  if (recorded === null || entry === undefined) return [];
  const before = recordedObjects(entry.answers ?? {});
  const after = parseDurableObjects(MODULE_ID, answers, {
    manifest: recorded,
    strict: true,
  });
  if (before !== undefined) {
    checkRecordedClassesKept(MODULE_ID, { durableObjects: before }, after);
  }
  return [];
}
