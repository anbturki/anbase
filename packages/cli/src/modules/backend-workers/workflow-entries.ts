import type { WorkflowBindingEntry } from "../workers";
import { type ParsedWorkflows, workflowNameIn } from "./workflows";

// An environment with entries of its own for a binding takes only those.
function schedulesIn(
  workflows: ParsedWorkflows,
  binding: string,
  environment: string | undefined,
): readonly string[] | undefined {
  const topLevel = workflows.schedules.topLevel.get(binding);
  if (environment === undefined) return topLevel;
  const own = workflows.schedules.environments.get(environment)?.get(binding);
  return own ?? topLevel;
}

/** The `workflows` entries of the top-level Worker (`environment` undefined) or of `env.<environment>`. */
export function workflowEntries(
  workflows: ParsedWorkflows,
  environment: string | undefined,
): WorkflowBindingEntry[] {
  return workflows.topLevel.map((spec) => {
    const name =
      environment === undefined
        ? spec.name
        : workflowNameIn(workflows, spec, environment);
    const schedules = schedulesIn(workflows, spec.binding, environment);
    return {
      binding: spec.binding,
      name,
      class_name: spec.className,
      schedules: schedules?.length ? schedules : undefined,
    };
  });
}
