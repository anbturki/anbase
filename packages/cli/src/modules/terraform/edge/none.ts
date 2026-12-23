import { ruleTargets } from "../bucket-answers";
import { TERRAFORM_MODULE_ID } from "../constants";
import { NO_PARTS } from "../parts";
import type { EdgeAdapter } from "./edge-port";

/** No edge resources: the Workers, if any, are created by whoever deploys them. */
export const noEdge: EdgeAdapter = {
  summary: "no edge resource",
  tokenJobs: [],
  parts: [],
  providers: {},
  regionTargets: {},
  moduleOf: (part) => part,
  destroyable: () => false,
  retained: () => NO_PARTS,
  tfEnvironment: () => [],
  importTarget: (_plan, _environment, part) => {
    throw new Error(`terraform: no part ${part} to import.`);
  },
  environmentRoot: (settings) => {
    const asked = settings.r2.buckets.length || ruleTargets(settings.r2).length;
    if (asked) {
      throw new Error(
        `${TERRAFORM_MODULE_ID}: r2Buckets or a bucket rule answer names buckets, but edge is none, which creates no bucket; set them to empty, or edge to cloudflare.`,
      );
    }
    return { parts: NO_PARTS, rendered: [], synced: [], warnings: [] };
  },
  modules: () => new Map(),
  bootstrap(settings) {
    const asked =
      settings.tokens?.length ||
      settings.extraTokens.length ||
      settings.tokenPolicies.length;
    if (asked) {
      throw new Error(
        `${TERRAFORM_MODULE_ID}: tokens, extraTokens or tokenPolicies names token jobs, but edge is none, which issues no tokens; set them to empty.`,
      );
    }
    return undefined;
  },
};
