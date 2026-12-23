import type {
  UPSTREAM_DELIVERY,
  UpstreamDelivery,
  UpstreamStep,
} from "../constants";
import type { SourceCheckout } from "../source";

/** A project's change to one package, staged on top of the commit it was ejected from. */
export interface UpstreamChange {
  packageName: string;
  version: string;
  /** The checkout with the change staged: the base commit plus the project's copy. */
  checkout: SourceCheckout;
  patch: string;
}

/** One step of a delivery, as the user would run it. */
export interface UpstreamPlanStep {
  step: UpstreamStep;
  command: string;
}

/** Where a delivery sends the change, resolved from flags and the recorded source. */
export type UpstreamTarget =
  | {
      delivery: typeof UPSTREAM_DELIVERY.githubPr;
      repo: string;
      pushRepo: string;
      branch: string;
      baseBranch: string;
    }
  | { delivery: typeof UPSTREAM_DELIVERY.githubIssue; repo: string }
  | {
      delivery: typeof UPSTREAM_DELIVERY.patchFile;
      /** Relative to the project root. */
      path: string;
    };

export interface UpstreamDeliveryPort {
  readonly kind: UpstreamDelivery;
  readonly target: UpstreamTarget;
  /** What `deliver` would do, one step each, for a dry run. */
  plan(change: UpstreamChange): UpstreamPlanStep[];
  /** Delivers the change and returns where it went (a URL or a path). */
  deliver(change: UpstreamChange): Promise<string>;
}
