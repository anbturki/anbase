import type { AnswerSpec } from "../../answers";
import { BINDING_NAME_FORMAT, BINDING_NAME_PATTERN } from "../workers";
import {
  NO_WORKFLOW_SCHEDULES,
  WORKFLOW_SCHEDULES_FORMAT,
  WORKFLOW_SCHEDULES_PATTERN,
} from "./workflow-schedules";
import { NO_WORKFLOWS, WORKFLOWS_FORMAT, WORKFLOWS_PATTERN } from "./workflows";

// durableWorkflow has no static default: without it, the first workflows
// binding is the target, so reordering workflows moves it.
export const WORKFLOW_ANSWER_SPECS: Readonly<Record<string, AnswerSpec>> = {
  workflows: {
    kind: "text",
    pattern: WORKFLOWS_PATTERN,
    format: WORKFLOWS_FORMAT,
    description:
      "Cloudflare Workflows the backend Worker runs durable jobs on: <BINDING>=<workflow>#<Class>, comma-separated. Each gets a wrangler workflows entry, a WorkflowBindingLike field on WorkerBindings, a generated <Class> calling runDurableJob and a durableOn.<BINDING> executor in src/lib/durable.ts; each environment binds <workflow>-<env> unless <env>:<BINDING>=<workflow> names its own (default: none).",
    default: NO_WORKFLOWS,
  },
  workflowSchedules: {
    kind: "text",
    pattern: WORKFLOW_SCHEDULES_PATTERN,
    format: WORKFLOW_SCHEDULES_FORMAT,
    description:
      "Cron schedules per Workflow, ;-separated <BINDING>=<cron> entries: bare ones apply to the top-level Worker and every environment; an environment with its own <env>:<BINDING>=<cron> entries (or <env>:<BINDING>=off) gets only those (default: none).",
    default: NO_WORKFLOW_SCHEDULES,
  },
  durableWorkflow: {
    kind: "text",
    pattern: BINDING_NAME_PATTERN,
    format: `one of workflows' bindings (${BINDING_NAME_FORMAT})`,
    description:
      "The Workflow binding the durable executor in src/lib/durable.ts starts jobs on; durableOn.<BINDING> reaches any of them (default: the first workflows binding).",
  },
};
