import {
  BINDING_NAME_SOURCE,
  checkKnownEnvironments,
  environmentEntrySource,
  splitEntry,
} from "../workers";
import {
  parseWorkflowSchedules,
  type WorkflowSchedules,
} from "./workflow-schedules";
import { RESERVED_CLASS_NAMES } from "./workflow-sources";

// wrangler-dist/cli.js workflowNameFormatMessage: 1-64 characters, starting
// with a letter, digit or underscore, then letters, digits, _ and -.
const WORKFLOW_NAME_SOURCE = "[A-Za-z0-9_][A-Za-z0-9_-]{0,63}";
const WORKFLOW_NAME = new RegExp(`^${WORKFLOW_NAME_SOURCE}$`);
// PascalCase, so it is an identifier no generated export or keyword takes;
// at most 40 characters, so the generated class line fits biome's width.
const CLASS_SOURCE = "[A-Z][A-Za-z0-9]{0,39}";

const TOP_LEVEL = `${BINDING_NAME_SOURCE}=${WORKFLOW_NAME_SOURCE}#${CLASS_SOURCE}`;
const ONE_TOP_LEVEL = new RegExp(
  `^(${BINDING_NAME_SOURCE})=(${WORKFLOW_NAME_SOURCE})#(${CLASS_SOURCE})$`,
);
const OVERRIDE = `${BINDING_NAME_SOURCE}=${WORKFLOW_NAME_SOURCE}`;
const ENTRY = `(?:${TOP_LEVEL}|${environmentEntrySource(OVERRIDE)})`;

export const NO_WORKFLOWS = "";

export const WORKFLOWS_PATTERN = new RegExp(`^(?:${ENTRY}(?:,${ENTRY})*)?$`);

export const WORKFLOWS_FORMAT =
  "a comma-separated list of <BINDING>=<workflow>#<Class> (Class in PascalCase), each optionally renamed in one environment by <env>:<BINDING>=<workflow>, or empty for none";

export interface WorkflowSpec {
  readonly binding: string;
  readonly name: string;
  readonly className: string;
}

export interface ParsedWorkflows {
  readonly topLevel: readonly WorkflowSpec[];
  /** Environment, then binding, to the Workflow name it uses there. */
  readonly names: ReadonlyMap<string, ReadonlyMap<string, string>>;
  readonly schedules: WorkflowSchedules;
  /** The Workflow `durable` starts jobs on: the `durableWorkflow` answer, else the first. */
  readonly target: WorkflowSpec | undefined;
}

export const NO_PARSED_WORKFLOWS: ParsedWorkflows = {
  topLevel: [],
  names: new Map(),
  schedules: { topLevel: new Map(), environments: new Map() },
  target: undefined,
};

function checkUnique(label: string, seen: Set<string>, what: string): void {
  if (seen.has(what)) throw new Error(`${label} lists ${what} twice.`);
  seen.add(what);
}

function parseTopLevel(label: string, spec: string): WorkflowSpec {
  const [, binding = "", name = "", className = ""] =
    spec.match(ONE_TOP_LEVEL) ?? [];
  if (binding === "") {
    throw new Error(
      `${label}: ${spec} needs a class, <BINDING>=<workflow>#<Class>.`,
    );
  }
  if (RESERVED_CLASS_NAMES.includes(className)) {
    throw new Error(
      `${label}: workflows class ${className} is a name the generated src/lib/workflows.ts already uses; pick one other than ${RESERVED_CLASS_NAMES.join(", ")}.`,
    );
  }
  return { binding, name, className };
}

export function workflowNameIn(
  workflows: ParsedWorkflows,
  spec: WorkflowSpec,
  environment: string,
): string {
  const renamed = workflows.names.get(environment)?.get(spec.binding);
  return renamed ?? `${spec.name}-${environment}`;
}

function checkNames(
  label: string,
  workflows: ParsedWorkflows,
  environments: readonly string[],
): void {
  for (const environment of environments) {
    for (const spec of workflows.topLevel) {
      const name = workflowNameIn(workflows, spec, environment);
      if (!WORKFLOW_NAME.test(name)) {
        throw new Error(
          `${label}: ${spec.binding} in ${environment} would be named ${name}, longer than a Workflow name may be (64 characters); name it with ${environment}:${spec.binding}=<workflow>.`,
        );
      }
    }
  }
}

function durableTarget(
  label: string,
  raw: unknown,
  topLevel: readonly WorkflowSpec[],
): WorkflowSpec | undefined {
  const [first] = topLevel;
  if (raw === undefined || raw === null) return first;
  const target = topLevel.find(({ binding }) => binding === raw);
  if (target === undefined) {
    const bound = topLevel.map(({ binding }) => binding).join(", ") || "none";
    throw new Error(
      `${label}: durableWorkflow must be one of workflows' bindings (${bound}), not ${String(raw)}.`,
    );
  }
  return target;
}

/** Parses the three answers; every reference must name a listed binding and environment. */
export function parseWorkflows(
  label: string,
  answers: Readonly<Record<string, unknown>>,
  environments: readonly string[],
): ParsedWorkflows {
  const raw = answers.workflows ?? NO_WORKFLOWS;
  if (typeof raw !== "string" || !WORKFLOWS_PATTERN.test(raw)) {
    throw new Error(
      `${label}: workflows must be ${WORKFLOWS_FORMAT}, not ${String(answers.workflows)}.`,
    );
  }
  const topLevel: WorkflowSpec[] = [];
  const names = new Map<string, Map<string, string>>();
  const seen = new Set<string>();
  const entries = raw === NO_WORKFLOWS ? [] : raw.split(",");
  for (const entry of entries) {
    const [environment, spec] = splitEntry(entry);
    if (environment === undefined) {
      const parsed = parseTopLevel(label, spec);
      checkUnique(`${label}: workflows`, seen, parsed.binding);
      checkUnique(`${label}: workflows`, seen, `class ${parsed.className}`);
      topLevel.push(parsed);
      continue;
    }
    const [binding = "", name = ""] = spec.split("=");
    checkUnique(`${label}: workflows`, seen, `${environment}:${binding}`);
    const forEnvironment = names.get(environment) ?? new Map();
    forEnvironment.set(binding, name);
    names.set(environment, forEnvironment);
  }
  const bound = topLevel.map(({ binding }) => binding);
  for (const [environment, renamed] of names) {
    for (const binding of renamed.keys()) {
      if (!bound.includes(binding)) {
        throw new Error(
          `${label}: workflows renames ${binding} in ${environment}, but has no ${binding}=<workflow>#<Class> entry.`,
        );
      }
    }
  }
  checkKnownEnvironments(`${label}: workflows`, names.keys(), environments);
  const schedules = parseWorkflowSchedules(
    label,
    answers.workflowSchedules,
    bound,
    environments,
  );
  const target = durableTarget(label, answers.durableWorkflow, topLevel);
  const workflows = { topLevel, names, schedules, target };
  checkNames(label, workflows, environments);
  return workflows;
}
