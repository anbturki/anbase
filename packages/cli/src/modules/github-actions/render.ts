import type { Answers } from "@anbase/scaffold";
import { ciPlan } from "./plan";
import { ciProviderAdapter } from "./providers";
import type { SiblingAnswers } from "./siblings";

export interface CiRender {
  /** Contents by path from the project root. */
  readonly files: ReadonlyMap<string, string>;
  readonly warnings: readonly string[];
}

/** Every file the module generates, from its answers and the observed modules' answers. Throws on an invalid answer. */
export function renderCi(
  appName: string,
  answers: Answers,
  siblings: SiblingAnswers,
): CiRender {
  const plan = ciPlan(appName, answers, siblings);
  const adapter = ciProviderAdapter(plan.provider);
  adapter.validate(plan);
  return {
    files: adapter.render(plan),
    warnings: plan.warnings,
  };
}
