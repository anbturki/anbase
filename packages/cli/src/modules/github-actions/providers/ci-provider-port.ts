import type { CiPlan } from "../plan";

/** Renders a provider-neutral plan into one CI provider's files. */
export interface CiProviderAdapter {
  /** Throws on what the provider would refuse, before anything is rendered. */
  validate(plan: CiPlan): void;
  /** Contents by path from the project root. */
  render(plan: CiPlan): ReadonlyMap<string, string>;
}
