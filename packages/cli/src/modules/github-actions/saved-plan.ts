import { AnswerError } from "../../answers";
import { APPLY_MODE, WORKFLOW, type WorkflowKind } from "./constants";
import type { CiSavedPlan } from "./plan-types";
import { label, secretRef } from "./refs";
import type { ActionsSettings } from "./settings";

/** The secret the saved plans are encrypted with, before secretPrefix and secretNames. */
export const PLAN_PASSPHRASE_SECRET = "TF_PLAN_PASSPHRASE";

/** How tf-apply finds a saved plan: it applies the one tf-plan saved, so tf-plan must exist beside it. */
export function savedPlan(
  settings: ActionsSettings,
  workflows: readonly WorkflowKind[],
): CiSavedPlan | undefined {
  const saved = settings.applyMode === APPLY_MODE.saved;
  if (!saved || !workflows.includes(WORKFLOW.tfApply)) return undefined;
  if (!workflows.includes(WORKFLOW.tfPlan)) {
    throw new AnswerError(
      `${label("applyMode")} ${APPLY_MODE.saved} applies the plan tf-plan saves, so workflows must list both ${WORKFLOW.tfPlan} and ${WORKFLOW.tfApply}.`,
    );
  }
  return {
    passphrase: secretRef(settings, PLAN_PASSPHRASE_SECRET),
    retentionDays: settings.planRetentionDays,
  };
}
