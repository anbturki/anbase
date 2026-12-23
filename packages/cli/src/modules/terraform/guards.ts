import type { Answers } from "@anbase/scaffold";
import { AnswerError } from "../../answers";
import { ROOT_DIRS, TERRAFORM_MODULE_ID } from "./constants";
import { KEPT_ANSWERS, keptEntries } from "./kept";
import { valueIn } from "./per-environment";
import { SCRIPT_NAMES } from "./scripts";
import { resolveTerraformSettings, type TerraformSettings } from "./settings";
import { isolatedStateEnvironments, ownStateBucket } from "./state-scope";
import { partAddress, type TerraformTree } from "./tree";

function entry(environment: string, part: string): string {
  return `${environment}:${part}`;
}

/**
 * Kept parts that were only let go of and now get destroyed: their
 * environment lost its guard. Each must be named in `release` by the same
 * command, so a destroy is never a side effect of turning a guard off.
 */
export function checkNewDestroys(
  previous: TerraformTree,
  next: TerraformTree,
  answers: Answers,
): void {
  const released = keptEntries(answers, KEPT_ANSWERS.release);
  const unnamed: string[] = [];
  for (const [environment, parts] of next.destroying) {
    const keptBefore = previous.retained.get(environment);
    const destroyedBefore = previous.destroying.get(environment);
    for (const part of parts) {
      const wasLetGo =
        keptBefore?.has(part) === true && destroyedBefore?.has(part) !== true;
      const named = released.includes(entry(environment, part));
      if (wasLetGo && !named) unnamed.push(entry(environment, part));
    }
  }
  if (!unnamed.length) return;
  const addresses = unnamed
    .map(
      (kept) => `${partAddress(kept.slice(kept.indexOf(":") + 1))} (${kept})`,
    )
    .join(", ");
  const release = [...new Set([...released, ...unnamed])].join(",");
  throw new AnswerError(
    `${TERRAFORM_MODULE_ID}: turning preventDestroy off makes the next apply destroy ${addresses}, which terraform.${KEPT_ANSWERS.retained} keeps only to let go of. To destroy them, pass --answer ${TERRAFORM_MODULE_ID}.${KEPT_ANSWERS.release}=${release} in the same command; to keep them, leave preventDestroy on there until that apply has run and the entries are gone from terraform.${KEPT_ANSWERS.retained}.`,
  );
}

function guardNote(
  settings: TerraformSettings,
  environment: string,
  tf: string,
): string {
  const root = `${settings.dir}/${settings.envsDir}/${environment}`;
  return `${TERRAFORM_MODULE_ID}: preventDestroy changed for ${environment}, so ${root} now sources the other copy of its guarded modules; run bash ${tf} -chdir=${root} init before its next plan.`;
}

function stateMoveNote(
  settings: TerraformSettings,
  environment: string,
  tf: string,
): string {
  const root = `${settings.dir}/${settings.envsDir}/${environment}`;
  const run = `bash ${tf} -chdir=${root}`;
  const bucket = ownStateBucket(settings.stateBucket, environment);
  return `${TERRAFORM_MODULE_ID}: ${environment} now keeps its state in ${bucket}, with keys of its own. Before --apply, save the state: ${run} state pull > ${environment}.tfstate. After it, apply bootstrap and run bin/write-token-keys, then ${run} init -reconfigure and ${run} state push ${environment}.tfstate; delete the old object from ${settings.stateBucket} once the push is done.`;
}

/**
 * What the owner runs after a change anbase cannot carry out: re-initialising
 * a root that now sources the other copy of its guarded modules, and moving
 * a root's state into its own bucket.
 */
export function ownerNotes(
  appName: string,
  previous: Answers | undefined,
  next: Answers,
): string[] {
  if (previous === undefined) return [];
  const before = resolveTerraformSettings(appName, previous);
  const after = resolveTerraformSettings(appName, next);
  const tf = `${after.dir}/${ROOT_DIRS.bin}/${SCRIPT_NAMES.tf}`;
  const kept = after.environments.filter((environment) =>
    before.environments.includes(environment),
  );
  const isolatedBefore = isolatedStateEnvironments(before);
  const guards = kept
    .filter(
      (environment) =>
        valueIn(before.preventDestroy, environment) !==
        valueIn(after.preventDestroy, environment),
    )
    .map((environment) => guardNote(after, environment, tf));
  const moves = isolatedStateEnvironments(after)
    .filter((environment) => kept.includes(environment))
    .filter((environment) => !isolatedBefore.includes(environment))
    .map((environment) => stateMoveNote(after, environment, tf));
  return [...guards, ...moves];
}
