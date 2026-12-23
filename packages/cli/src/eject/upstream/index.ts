import { UPSTREAM_DELIVERY, type UpstreamDelivery } from "../constants";
import { githubIssueDelivery } from "./adapters/github-issue";
import { githubPrDelivery } from "./adapters/github-pr";
import { patchFileDelivery } from "./adapters/patch-file";
import type { UpstreamConfig } from "./config";
import type { UpstreamDeliveryPort } from "./port";

export type { UpstreamConfig } from "./config";
export type {
  UpstreamChange,
  UpstreamDeliveryPort,
  UpstreamPlanStep,
  UpstreamTarget,
} from "./port";

export function createUpstreamDelivery(
  kind: UpstreamDelivery,
  config: UpstreamConfig,
): UpstreamDeliveryPort {
  switch (kind) {
    case UPSTREAM_DELIVERY.githubPr:
      return githubPrDelivery(config);
    case UPSTREAM_DELIVERY.githubIssue:
      return githubIssueDelivery(config);
    case UPSTREAM_DELIVERY.patchFile:
      return patchFileDelivery(config);
  }
}
