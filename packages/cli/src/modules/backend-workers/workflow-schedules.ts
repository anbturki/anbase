import {
  BINDING_NAME_SOURCE,
  checkKnownEnvironments,
  environmentEntrySource,
  splitEntry,
} from "../workers";

// Cloudflare's cron fields, each with its own characters
// (developers.cloudflare.com/workers/configuration/cron-triggers/#supported-cron-expressions):
// minute and hour take digits and * , - /; day of month adds L and W;
// month adds JAN-DEC; day of week adds L, # and SUN-SAT.
const MONTH_NAMES = [
  "JAN",
  "FEB",
  "MAR",
  "APR",
  "MAY",
  "JUN",
  "JUL",
  "AUG",
  "SEP",
  "OCT",
  "NOV",
  "DEC",
] as const;
const DAY_NAMES = ["SUN", "MON", "TUE", "WED", "THU", "FRI", "SAT"] as const;

function cronField(characters: string, names: readonly string[] = []): string {
  return `(?:[0-9*,/${characters}-]${names.map((name) => `|${name}`).join("")})+`;
}

const CRON = [
  cronField(""),
  cronField(""),
  cronField("LW"),
  cronField("", MONTH_NAMES),
  cronField("L#", DAY_NAMES),
].join(" ");
/** Written as an environment's only entry for a binding: no schedule there. */
const NO_SCHEDULE = "off";
const SCHEDULE_ENTRY = environmentEntrySource(
  `${BINDING_NAME_SOURCE}=(?:${CRON}|${NO_SCHEDULE})`,
);

export const NO_WORKFLOW_SCHEDULES = "";

export const WORKFLOW_SCHEDULES_PATTERN = new RegExp(
  `^(?:${SCHEDULE_ENTRY}(?:;${SCHEDULE_ENTRY})*)?$`,
);

export const WORKFLOW_SCHEDULES_FORMAT = `a ;-separated list of <BINDING>=<cron> (five fields: minute and hour of digits and * , - /, day of month adding L W, month adding JAN-DEC, day of week adding L # SUN-SAT), each optionally for one environment as <env>:<BINDING>=<cron> or <env>:<BINDING>=${NO_SCHEDULE}, or empty for none`;

/** Binding to its crons, at the top level and per environment. */
export interface WorkflowSchedules {
  readonly topLevel: ReadonlyMap<string, readonly string[]>;
  readonly environments: ReadonlyMap<
    string,
    ReadonlyMap<string, readonly string[]>
  >;
}

function add(
  crons: Map<string, string[]>,
  binding: string,
  cron: string,
): void {
  const list = crons.get(binding) ?? [];
  if (!list.includes(cron)) list.push(cron);
  crons.set(binding, list);
}

function checkOff(
  label: string,
  environments: ReadonlyMap<string, ReadonlyMap<string, readonly string[]>>,
): void {
  for (const [environment, crons] of environments) {
    for (const [binding, list] of crons) {
      const mixed = list.includes(NO_SCHEDULE) && list.length > 1;
      if (mixed) {
        throw new Error(
          `${label}: workflowSchedules gives ${binding} in ${environment} both ${NO_SCHEDULE} and a cron; keep one.`,
        );
      }
    }
  }
}

function withoutOff(
  environments: Map<string, Map<string, string[]>>,
): Map<string, Map<string, string[]>> {
  for (const crons of environments.values()) {
    for (const [binding, list] of crons) {
      crons.set(
        binding,
        list.filter((cron) => cron !== NO_SCHEDULE),
      );
    }
  }
  return environments;
}

export function parseWorkflowSchedules(
  label: string,
  raw: unknown,
  bindings: readonly string[],
  environments: readonly string[],
): WorkflowSchedules {
  const value = raw ?? NO_WORKFLOW_SCHEDULES;
  if (typeof value !== "string" || !WORKFLOW_SCHEDULES_PATTERN.test(value)) {
    throw new Error(
      `${label}: workflowSchedules must be ${WORKFLOW_SCHEDULES_FORMAT}, not ${String(raw)}.`,
    );
  }
  const topLevel = new Map<string, string[]>();
  const perEnvironment = new Map<string, Map<string, string[]>>();
  const entries = value === NO_WORKFLOW_SCHEDULES ? [] : value.split(";");
  for (const entry of entries) {
    const [environment, spec] = splitEntry(entry);
    const at = spec.indexOf("=");
    const binding = spec.slice(0, at);
    const cron = spec.slice(at + 1);
    if (!bindings.includes(binding)) {
      throw new Error(
        `${label}: workflowSchedules names ${binding}, which is not one of workflows' bindings (${bindings.join(", ") || "none"}).`,
      );
    }
    if (environment === undefined) {
      if (cron === NO_SCHEDULE) {
        throw new Error(
          `${label}: workflowSchedules takes ${NO_SCHEDULE} only for one environment, as <env>:${binding}=${NO_SCHEDULE}.`,
        );
      }
      add(topLevel, binding, cron);
      continue;
    }
    const crons = perEnvironment.get(environment) ?? new Map();
    add(crons, binding, cron);
    perEnvironment.set(environment, crons);
  }
  checkKnownEnvironments(
    `${label}: workflowSchedules`,
    perEnvironment.keys(),
    environments,
  );
  checkOff(label, perEnvironment);
  return { topLevel, environments: withoutOff(perEnvironment) };
}
