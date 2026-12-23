import type { DurableObjectPlan } from "./durable-objects";

/**
 * A class anbase created a migration for stays: dropping or renaming it,
 * or moving it to another storage backend, is a migration Cloudflare runs
 * once and that deletes or moves the class's stored data, so it is written
 * by hand. A binding may still be renamed.
 */
export function checkRecordedClassesKept(
  label: string,
  recorded: { readonly durableObjects: DurableObjectPlan } | undefined,
  next: DurableObjectPlan,
): void {
  for (const before of recorded?.durableObjects.objects ?? []) {
    const after = next.objects.find(
      ({ className }) => className === before.className,
    );
    if (after === undefined) {
      throw new Error(
        `${label}: durableObjects drops ${before.className}, whose class wrangler.jsonc already has a migration for. Removing a Durable Object class deletes every object's stored data, so anbase does not write it: keep ${before.className} in durableObjects, or remove it by hand: a deleted_classes migration and the binding in wrangler.jsonc, the class file, and its entry in durableObjects in .anbase/manifest.json.`,
      );
    }
    if (after.storage !== before.storage) {
      throw new Error(
        `${label}: durableObjectStorage moves ${before.className} from ${before.storage} to ${after.storage}; a class keeps the storage backend it was created with. Add a new class for the other backend instead.`,
      );
    }
  }
}
