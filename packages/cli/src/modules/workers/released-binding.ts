import type { Answers, Ctx } from "@anbase/scaffold";
import { WRANGLER_CONFIG } from "../backend-workers/files";
import { editWranglerConfig } from "./config-file";
import { type NamedBindingList, withoutNamedEntry } from "./named-lists";
import {
  backendWorkerEnvironments,
  NO_VALUES,
  splitEntry,
} from "./per-environment";

/** The entry a module's answers place in a binding list, and whether the top-level Worker has it. */
export interface BindingPlacement {
  readonly name: string;
  readonly topLevel: boolean;
}

/**
 * Which answers name a module's binding and, when its entry follows them,
 * the per-environment values it binds. Without `values` the entry is placed
 * in the top level and every environment whenever its binding is named.
 */
export interface PlacementKeys {
  readonly binding: string;
  readonly defaultBinding: string;
  readonly values?: string;
}

/**
 * The entry `answers` place, read leniently so a hand-edited recorded answer
 * never blocks the edit that drops it; undefined when they place none.
 */
export function bindingPlacement(
  answers: Answers,
  keys: PlacementKeys,
): BindingPlacement | undefined {
  const binding = answers[keys.binding];
  const name = typeof binding === "string" ? binding : keys.defaultBinding;
  if (keys.values === undefined) {
    if (name === "") return undefined;
    return { name, topLevel: true };
  }
  const values = answers[keys.values];
  if (typeof values !== "string" || values === NO_VALUES) return undefined;
  const entries = values.split(",").map((entry) => splitEntry(entry));
  const topLevel = entries.some(([environment]) => environment === undefined);
  return { name, topLevel };
}

/**
 * Removes from the backend Worker's `list` the entry `recorded` placed where
 * `next` no longer places it: everywhere when it is renamed or gone, the top
 * level alone when only that loses it. Entries under any other name, and
 * `env` blocks backend-workers does not list, are the project's and stay.
 */
export async function dropReleasedBinding(
  ctx: Ctx,
  owner: string,
  list: NamedBindingList,
  recorded: BindingPlacement | undefined,
  next: BindingPlacement | undefined,
): Promise<void> {
  const environments = backendWorkerEnvironments(ctx);
  if (recorded === undefined || environments === undefined) return;
  const released = next === undefined || next.name !== recorded.name;
  const leavesTopLevel = recorded.topLevel && next?.topLevel !== true;
  if (!released && !leavesTopLevel) return;
  const blocks = released ? environments : [];
  await editWranglerConfig(ctx, WRANGLER_CONFIG, owner, (fields) =>
    withoutNamedEntry(fields, list, recorded.name, blocks),
  );
}
