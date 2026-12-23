import { WORKFLOW } from "../../constants";
import type { CiPlan } from "../../plan";
import type { CiProviderAdapter } from "../ci-provider-port";
import { ciWorkflow } from "./ci-workflow";
import { deployWorkflow } from "./deploy-workflow";
import { setupScript } from "./setup-script";
import { workflowPath } from "./steps";
import { syncScript, syncScriptPath } from "./sync-script";
import { tfApplyWorkflow, tfPlanWorkflow } from "./terraform-workflows";
import { setupScriptPath, validate } from "./validate";

function render(plan: CiPlan): ReadonlyMap<string, string> {
  const files = new Map<string, string>();
  for (const kind of plan.workflows) {
    const content = workflow(plan, kind);
    if (content !== undefined) files.set(workflowPath(plan, kind), content);
  }
  files.set(setupScriptPath(plan), setupScript(plan));
  const sync = syncScript(plan, [...files.keys()]);
  if (sync !== undefined) files.set(syncScriptPath(plan), sync);
  return files;
}

function workflow(
  plan: CiPlan,
  kind: CiPlan["workflows"][number],
): string | undefined {
  switch (kind) {
    case WORKFLOW.ci:
      return ciWorkflow(plan);
    case WORKFLOW.tfPlan:
      return plan.terraform && tfPlanWorkflow(plan, plan.terraform);
    case WORKFLOW.tfApply:
      return plan.terraform && tfApplyWorkflow(plan, plan.terraform);
    case WORKFLOW.deploy:
      return plan.deploy && deployWorkflow(plan, plan.deploy);
  }
}

/** GitHub Actions: one workflow file per kind, plus a gh script that sets up environments, secrets and variables. */
export const githubProvider: CiProviderAdapter = { validate, render };
