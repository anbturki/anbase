import { BINDING_NAME_SOURCE } from "../workers";
import {
  CONTAINER_INSTANCE_TYPES,
  type ContainerInstanceType,
  type ContainerPlan,
  type ContainerSpec,
  NO_CONTAINERS,
} from "./container-kinds";
import { defaultImage, MAX_DONE_EVENT_LENGTH } from "./container-names";
import { DURABLE_OBJECT_STORAGE } from "./durable-object-kinds";
import {
  type BindingOptions,
  bindingOptionsPattern,
  optionFor,
  parseBindingOptions,
} from "./durable-object-options";
import type { DurableObjectPlan } from "./durable-objects";
import type { ParsedWorkflows } from "./workflows";

const INTERNET = { on: "true", off: "false" } as const;

export const CONTAINER_DEFAULTS = {
  containers: "",
  containerImages: "",
  containerBuildContexts: "",
  containerInstanceTypes: "lite",
  // wrangler's own default (developers.cloudflare.com/workers/wrangler/configuration/#containers).
  containerMaxInstances: "20",
  // @cloudflare/containers 0.3.7's DEFAULT_SLEEP_AFTER.
  containerSleepAfter: "10m",
  containerInternet: INTERNET.off,
  containerAllowedHosts: "",
  containerReportHost: "jobs.internal",
  containerDoneEvent: "container-done",
  containerEnvPrefix: "JOB_",
  containersDir: "containers",
} as const;

type Defaults = typeof CONTAINER_DEFAULTS;
type Answers = Readonly<Record<string, unknown>>;

const LIST = (entry: string) => new RegExp(`^(?:${entry}(?:,${entry})*)?$`);

export const CONTAINERS_PATTERN = LIST(BINDING_NAME_SOURCE);
export const CONTAINERS_FORMAT =
  "a comma-separated list of durableObjects bindings whose class is a container, or empty for none";

// A Dockerfile path, a directory holding one, or an image reference; no
// spaces or quotes, so it stays one JSON string and one shell word.
const IMAGE_SOURCE = "[A-Za-z0-9._/:@-]{1,200}";
const DURATION_SOURCE = "[1-9][0-9]{0,5}[smh]";
const MAX_INSTANCES_SOURCE = "[1-9][0-9]{0,4}";

function option(values: string, what: string) {
  return {
    pattern: bindingOptionsPattern(values),
    format: `${what} for every container, and/or <BINDING>=<${what}> for one, comma-separated`,
  };
}

export const IMAGE_OPTION = option(IMAGE_SOURCE, "image");
// A directory relative to the backend, kept to the characters a path needs.
const BUILD_CONTEXT_SOURCE = "[A-Za-z0-9._/-]{1,200}";
export const BUILD_CONTEXT_OPTION = option(BUILD_CONTEXT_SOURCE, "directory");
export const INSTANCE_TYPE_OPTION = option(
  CONTAINER_INSTANCE_TYPES.join("|"),
  CONTAINER_INSTANCE_TYPES.join("|"),
);
export const MAX_INSTANCES_OPTION = option(
  MAX_INSTANCES_SOURCE,
  "a whole number from 1",
);
export const SLEEP_AFTER_OPTION = option(
  DURATION_SOURCE,
  "a duration such as 30s, 10m or 2h",
);
export const INTERNET_OPTION = option(
  Object.values(INTERNET).join("|"),
  "true|false",
);

const HOST_SOURCE = String.raw`(?:\*\.)?[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)*`;
const ALLOWED_HOST_ENTRY = `(?:${BINDING_NAME_SOURCE}:)?${HOST_SOURCE}`;
export const ALLOWED_HOSTS_PATTERN = LIST(ALLOWED_HOST_ENTRY);
export const ALLOWED_HOSTS_FORMAT =
  "a comma-separated list of <host> (every container) or <BINDING>:<host> (one), each a lowercase host name optionally starting *., or empty for no allowlist";
const ONE_ALLOWED_HOST = new RegExp(
  `^(?:(${BINDING_NAME_SOURCE}):)?(${HOST_SOURCE})$`,
);

// At most 50 characters, so the generated report URL constant stays on one line.
const MAX_REPORT_HOST_LENGTH = 50;
export const REPORT_HOST_PATTERN = new RegExp(
  `^(?=.{1,${MAX_REPORT_HOST_LENGTH}}$)${HOST_SOURCE}$`,
);
export const REPORT_HOST_FORMAT = `a lowercase host name of at most ${MAX_REPORT_HOST_LENGTH} characters, such as jobs.internal (no scheme, port or path)`;

export const DONE_EVENT_PATTERN = new RegExp(
  `^[a-zA-Z0-9_][a-zA-Z0-9-_]{0,${MAX_DONE_EVENT_LENGTH - 1}}$`,
);
export const DONE_EVENT_FORMAT = `letters, digits, - and _, starting with a letter, digit or _, at most ${MAX_DONE_EVENT_LENGTH} characters`;

export const ENV_PREFIX_PATTERN = /^[A-Z][A-Z0-9_]{0,30}$/;
export const ENV_PREFIX_FORMAT =
  "an environment variable prefix in capitals, such as JOB_";

export const CONTAINERS_DIR_PATTERN = /^[a-z][a-z0-9-]{0,62}$/;
export const CONTAINERS_DIR_FORMAT =
  "a lowercase directory name under the backend (letters, digits and -, starting with a letter)";

function text(
  label: string,
  key: keyof Defaults,
  raw: unknown,
  rule: { readonly pattern: RegExp; readonly format: string },
): string {
  const value = raw ?? CONTAINER_DEFAULTS[key];
  if (typeof value !== "string" || !rule.pattern.test(value)) {
    throw new Error(
      `${label}: ${key} must be ${rule.format}, not ${String(raw)}.`,
    );
  }
  return value;
}

function parseBindings(
  label: string,
  raw: unknown,
  objects: DurableObjectPlan,
): string[] {
  const value = text(label, "containers", raw, {
    pattern: CONTAINERS_PATTERN,
    format: CONTAINERS_FORMAT,
  });
  const bindings = value === "" ? [] : value.split(",");
  const seen = new Set<string>();
  for (const binding of bindings) {
    if (seen.has(binding)) {
      throw new Error(`${label}: containers lists ${binding} twice.`);
    }
    seen.add(binding);
    checkContainerObject(label, binding, objects);
  }
  return bindings;
}

// A container class is a SQLite-backed Durable Object: @cloudflare/containers
// creates its schedule table through ctx.storage.sql when it starts.
function checkContainerObject(
  label: string,
  binding: string,
  objects: DurableObjectPlan,
): void {
  const spec = objects.objects.find((object) => object.binding === binding);
  if (spec === undefined) {
    throw new Error(
      `${label}: containers names ${binding}, which is not one of durableObjects' bindings; declare it there first (--answer backend-workers.durableObjects=${binding}=<Class>).`,
    );
  }
  if (spec.storage !== DURABLE_OBJECT_STORAGE.sqlite) {
    throw new Error(
      `${label}: container ${binding} needs SQLite storage; its durableObjectStorage is ${spec.storage}.`,
    );
  }
  if (spec.route !== undefined) {
    throw new Error(
      `${label}: container ${binding} cannot have a durableObjectRoutes route; start it with its job helper instead.`,
    );
  }
}

function parseAllowedHosts(
  label: string,
  raw: unknown,
  bindings: readonly string[],
): ReadonlyMap<string, readonly string[]> {
  const value = text(label, "containerAllowedHosts", raw, {
    pattern: ALLOWED_HOSTS_PATTERN,
    format: ALLOWED_HOSTS_FORMAT,
  });
  const hosts = new Map<string, string[]>();
  for (const entry of value === "" ? [] : value.split(",")) {
    const [, binding, host = ""] = entry.match(ONE_ALLOWED_HOST) ?? [];
    for (const target of hostTargets(label, binding, bindings)) {
      const list = hosts.get(target) ?? [];
      if (!list.includes(host)) list.push(host);
      hosts.set(target, list);
    }
  }
  return hosts;
}

// A bare host is every container's; <BINDING>:<host> is one container's.
function hostTargets(
  label: string,
  binding: string | undefined,
  bindings: readonly string[],
): readonly string[] {
  if (binding === undefined) return bindings;
  if (bindings.includes(binding)) return [binding];
  throw new Error(
    `${label}: containerAllowedHosts names ${binding}, which is not one of containers' bindings (${bindings.join(", ") || "none"}).`,
  );
}

function narrow<T extends string>(values: readonly T[], value: string): T {
  const found = values.find((candidate) => candidate === value);
  if (found === undefined) {
    throw new Error(`${value} is not one of ${values.join(", ")}.`);
  }
  return found;
}

interface SpecOptions {
  readonly dir: string;
  readonly image: BindingOptions;
  readonly buildContext: BindingOptions;
  readonly instanceType: BindingOptions;
  readonly maxInstances: BindingOptions;
  readonly sleepAfter: BindingOptions;
  readonly internet: BindingOptions;
  readonly allowedHosts: ReadonlyMap<string, readonly string[]>;
}

function containerSpec(
  binding: string,
  className: string,
  options: SpecOptions,
): ContainerSpec {
  const seededImage = defaultImage(options.dir, className);
  const image = optionFor(options.image, binding) || seededImage;
  return {
    binding,
    className,
    image,
    seeded: image === seededImage,
    buildContext: optionFor(options.buildContext, binding) || undefined,
    instanceType: narrow<ContainerInstanceType>(
      CONTAINER_INSTANCE_TYPES,
      optionFor(options.instanceType, binding),
    ),
    maxInstances: Number(optionFor(options.maxInstances, binding)),
    sleepAfter: optionFor(options.sleepAfter, binding),
    internet: optionFor(options.internet, binding) === INTERNET.on,
    allowedHosts: options.allowedHosts.get(binding) ?? [],
  };
}

type OptionKey =
  | "containerImages"
  | "containerBuildContexts"
  | "containerInstanceTypes"
  | "containerMaxInstances"
  | "containerSleepAfter"
  | "containerInternet";

function specOptions(
  label: string,
  answers: Answers,
  bindings: readonly string[],
): SpecOptions {
  const parse = (key: OptionKey, rule: { pattern: RegExp; format: string }) =>
    parseBindingOptions(
      `${label}: ${key}`,
      answers[key],
      { ...rule, fallback: CONTAINER_DEFAULTS[key] },
      bindings,
      "containers",
    );
  return {
    dir: text(label, "containersDir", answers.containersDir, {
      pattern: CONTAINERS_DIR_PATTERN,
      format: CONTAINERS_DIR_FORMAT,
    }),
    image: parse("containerImages", IMAGE_OPTION),
    buildContext: parse("containerBuildContexts", BUILD_CONTEXT_OPTION),
    instanceType: parse("containerInstanceTypes", INSTANCE_TYPE_OPTION),
    maxInstances: parse("containerMaxInstances", MAX_INSTANCES_OPTION),
    sleepAfter: parse("containerSleepAfter", SLEEP_AFTER_OPTION),
    internet: parse("containerInternet", INTERNET_OPTION),
    allowedHosts: parseAllowedHosts(
      label,
      answers.containerAllowedHosts,
      bindings,
    ),
  };
}

// The first Workflow is the one `durable` starts jobs on, so a job helper
// reports to it unless told another.
function reportWorkflows(label: string, workflows: ParsedWorkflows): string[] {
  const names = workflows.topLevel.map(({ binding }) => binding);
  if (!names.length) {
    throw new Error(
      `${label}: containers report back to a Workflow, and workflows declares none; add one (--answer backend-workers.workflows=<BINDING>=<workflow>#<Class>).`,
    );
  }
  const target = workflows.target?.binding;
  if (target === undefined) return names;
  return [target, ...names.filter((name) => name !== target)];
}

/** Every container answer parsed and checked against the Durable Objects and Workflows they build on. */
export function parseContainers(
  label: string,
  answers: Answers,
  objects: DurableObjectPlan,
  workflows: ParsedWorkflows,
): ContainerPlan {
  const bindings = parseBindings(label, answers.containers, objects);
  if (!bindings.length) return NO_CONTAINERS;
  const options = specOptions(label, answers, bindings);
  const containers = bindings.map((binding) => {
    const object = objects.objects.find((spec) => spec.binding === binding);
    return containerSpec(binding, object?.className ?? "", options);
  });
  return {
    containers,
    dir: options.dir,
    reportHost: text(
      label,
      "containerReportHost",
      answers.containerReportHost,
      {
        pattern: REPORT_HOST_PATTERN,
        format: REPORT_HOST_FORMAT,
      },
    ),
    doneEvent: text(label, "containerDoneEvent", answers.containerDoneEvent, {
      pattern: DONE_EVENT_PATTERN,
      format: DONE_EVENT_FORMAT,
    }),
    envPrefix: text(label, "containerEnvPrefix", answers.containerEnvPrefix, {
      pattern: ENV_PREFIX_PATTERN,
      format: ENV_PREFIX_FORMAT,
    }),
    workflows: reportWorkflows(label, workflows),
  };
}
