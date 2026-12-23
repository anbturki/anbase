import type { Answers, DeepReadonly, Manifest } from "@anbase/scaffold";
import type { BuiltInModuleId } from "../../module-ids";
import { ANBASE_MODULE_ID } from "../anbase";
import { AUDIT_MODULE_ID } from "../audit/ci-test-values";
import { BIOME_MODULE_ID } from "../biome";
import { DB_MODULE_ID } from "../db/worker";
import { STORAGE_MODULE_ID } from "../storage/worker";
import { TERRAFORM_MODULE_ID } from "../terraform/contract";
import { TURBOREPO_MODULE_ID } from "../turborepo";
import {
  BACKEND_WORKERS_MODULE_ID,
  CLOUDFLARE_WORKERS_MODULE_ID,
} from "../workers/module-id";

export const TERRAFORM_ID = TERRAFORM_MODULE_ID;

/** The modules whose answers shape the workflows; they are re-rendered whenever one is applied or removed. */
export const GITHUB_ACTIONS_OBSERVES = [
  ANBASE_MODULE_ID,
  BIOME_MODULE_ID,
  TURBOREPO_MODULE_ID,
  DB_MODULE_ID,
  TERRAFORM_ID,
  BACKEND_WORKERS_MODULE_ID,
  CLOUDFLARE_WORKERS_MODULE_ID,
  AUDIT_MODULE_ID,
  STORAGE_MODULE_ID,
] as const satisfies readonly BuiltInModuleId[];
export type ObservedModule = (typeof GITHUB_ACTIONS_OBSERVES)[number];

export function isObserved(id: string): id is ObservedModule {
  return GITHUB_ACTIONS_OBSERVES.some((observed) => observed === id);
}

/** Each applied observed module's answers. */
export type SiblingAnswers = Readonly<Partial<Record<ObservedModule, Answers>>>;

/** A change the render must see before the manifest does: a sibling being removed, or its previous answers. */
export interface SiblingChange {
  readonly id: ObservedModule;
  readonly answers: Answers | undefined;
}

export function siblingAnswers(
  manifest: DeepReadonly<Manifest>,
  change?: SiblingChange,
): SiblingAnswers {
  const out: Partial<Record<ObservedModule, Answers>> = {};
  for (const id of GITHUB_ACTIONS_OBSERVES) {
    const entry = manifest.modules[id];
    if (entry) out[id] = entry.answers ?? {};
  }
  if (change === undefined) return out;
  if (change.answers === undefined) delete out[change.id];
  else out[change.id] = change.answers;
  return out;
}
