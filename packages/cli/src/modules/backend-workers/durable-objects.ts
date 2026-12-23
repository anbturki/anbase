import type { Manifest } from "@anbase/scaffold";
import { BINDING_NAME_SOURCE } from "../workers";
import {
  DURABLE_OBJECT_ROUTE_AUTH,
  DURABLE_OBJECT_ROUTE_AUTH_VALUES,
  DURABLE_OBJECT_STORAGE,
  DURABLE_OBJECT_STORAGE_VALUES,
  type DurableObjectSpec,
  RESERVED_DURABLE_OBJECT_NAMES,
} from "./durable-object-kinds";
import {
  type BindingOptions,
  bindingOptionsFormat,
  bindingOptionsPattern,
  optionFor,
  parseBindingOptions,
} from "./durable-object-options";
import { checkRouteAuth, checkRoutes } from "./durable-object-route-checks";

const STORAGE_VALUES = DURABLE_OBJECT_STORAGE_VALUES;
const ROUTE_AUTH_VALUES = DURABLE_OBJECT_ROUTE_AUTH_VALUES;

const HIBERNATION = { on: "true", off: "false" } as const;
const HIBERNATION_VALUES = Object.values(HIBERNATION);

export const DURABLE_OBJECT_DEFAULTS = {
  durableObjects: "",
  durableObjectStorage: DURABLE_OBJECT_STORAGE.sqlite,
  durableObjectRoutes: "",
  durableObjectRouteAuth: DURABLE_OBJECT_ROUTE_AUTH.session,
  durableObjectHibernation: HIBERNATION.on,
  durableObjectsDir: "objects",
  durableObjectNameMaxLength: 128,
  durableObjectRouteScopes: "",
} as const;

/** The longest object name a route may set as durableObjectNameMaxLength. */
export const NAME_MAX_LENGTH_LIMIT = 1024;

// PascalCase and at most 40 characters, like a Workflow class, so generated
// lines fit biome's width.
const CLASS_SOURCE = "[A-Z][A-Za-z0-9]{0,39}";
// Bounded so the generated accessor's line fits biome's width too.
const MAX_BINDING_LENGTH = 40;
const OBJECT_ENTRY = `${BINDING_NAME_SOURCE}=${CLASS_SOURCE}`;
const ONE_OBJECT = new RegExp(`^(${BINDING_NAME_SOURCE})=(${CLASS_SOURCE})$`);
export const DURABLE_OBJECTS_PATTERN = new RegExp(
  `^(?:${OBJECT_ENTRY}(?:,${OBJECT_ENTRY})*)?$`,
);
export const DURABLE_OBJECTS_FORMAT =
  "a comma-separated list of <BINDING>=<Class> (Class in PascalCase), or empty for none";

const ROUTE_SOURCE = String.raw`(?:\/[a-z0-9._-]+)+`;
const ROUTE_ENTRY = `${BINDING_NAME_SOURCE}=${ROUTE_SOURCE}`;
export const ROUTES_PATTERN = new RegExp(
  `^(?:${ROUTE_ENTRY}(?:,${ROUTE_ENTRY})*)?$`,
);
export const ROUTES_FORMAT =
  "a comma-separated list of <BINDING>=<path prefix> (lowercase, such as /documents), or empty for none";

export const STORAGE_OPTION = {
  pattern: bindingOptionsPattern(STORAGE_VALUES.join("|")),
  format: bindingOptionsFormat(STORAGE_VALUES.join("|")),
};
export const ROUTE_AUTH_OPTION = {
  pattern: bindingOptionsPattern(ROUTE_AUTH_VALUES.join("|")),
  format: bindingOptionsFormat(ROUTE_AUTH_VALUES.join("|")),
};
export const HIBERNATION_OPTION = {
  pattern: bindingOptionsPattern(HIBERNATION_VALUES.join("|")),
  format: bindingOptionsFormat(HIBERNATION_VALUES.join("|")),
};

const SCOPE_SOURCE = "[A-Za-z0-9:._-]+";
export const ROUTE_SCOPES_PATTERN = new RegExp(
  `^(?:${SCOPE_SOURCE}(?:,${SCOPE_SOURCE})*)?$`,
);
export const ROUTE_SCOPES_FORMAT =
  "a comma-separated list of scopes from auth.mcpScopes, or empty for all of them";

function routeScopesOf(label: string, raw: unknown): string[] | undefined {
  const value = raw ?? DURABLE_OBJECT_DEFAULTS.durableObjectRouteScopes;
  if (typeof value !== "string" || !ROUTE_SCOPES_PATTERN.test(value)) {
    throw new Error(
      `${label}: durableObjectRouteScopes must be ${ROUTE_SCOPES_FORMAT}, not ${String(raw)}.`,
    );
  }
  return value === "" ? undefined : value.split(",");
}

const DIRECTORY = /^[a-z][a-z0-9-]{0,62}$/;
export const DIRECTORY_FORMAT =
  "a lowercase directory name under src (letters, digits and -, starting with a letter)";
export const DIRECTORY_PATTERN = DIRECTORY;

export interface DurableObjectPlan {
  readonly objects: readonly DurableObjectSpec[];
  /** The directory under src the classes are seeded in. */
  readonly dir: string;
  /** The longest name a route answers for. */
  readonly nameMaxLength: number;
  /** The scopes an mcp-token route requires; undefined: every scope auth.mcpScopes lists. */
  readonly routeScopes: readonly string[] | undefined;
}

/** `strict` checks routes against the project's mounts and auth module; a recorded plan is read without it. */
export interface ParseOptions {
  readonly manifest: Manifest | undefined;
  readonly strict: boolean;
}

type Answers = Readonly<Record<string, unknown>>;

function parseObjects(label: string, raw: unknown): [string, string][] {
  const value = raw ?? DURABLE_OBJECT_DEFAULTS.durableObjects;
  if (typeof value !== "string" || !DURABLE_OBJECTS_PATTERN.test(value)) {
    throw new Error(
      `${label}: durableObjects must be ${DURABLE_OBJECTS_FORMAT}, not ${String(raw)}.`,
    );
  }
  const pairs: [string, string][] = [];
  const seen = new Set<string>();
  for (const entry of value === "" ? [] : value.split(",")) {
    const [, binding = "", className = ""] = entry.match(ONE_OBJECT) ?? [];
    if (binding.length > MAX_BINDING_LENGTH) {
      throw new Error(
        `${label}: durableObjects binding ${binding} is longer than ${MAX_BINDING_LENGTH} characters.`,
      );
    }
    for (const name of [binding, `class ${className}`]) {
      if (seen.has(name)) {
        throw new Error(`${label}: durableObjects lists ${name} twice.`);
      }
      seen.add(name);
    }
    if (RESERVED_DURABLE_OBJECT_NAMES.includes(className)) {
      throw new Error(
        `${label}: durableObjects class ${className} is a name the generated files already use; pick one other than ${RESERVED_DURABLE_OBJECT_NAMES.join(", ")}.`,
      );
    }
    pairs.push([binding, className]);
  }
  return pairs;
}

function narrow<T extends string>(values: readonly T[], value: string): T {
  const found = values.find((candidate) => candidate === value);
  if (found === undefined) {
    throw new Error(`${value} is not one of ${values.join(", ")}.`);
  }
  return found;
}

function directoryOf(label: string, raw: unknown): string {
  const value = raw ?? DURABLE_OBJECT_DEFAULTS.durableObjectsDir;
  if (typeof value !== "string" || !DIRECTORY.test(value)) {
    throw new Error(
      `${label}: durableObjectsDir must be ${DIRECTORY_FORMAT}, not ${String(raw)}.`,
    );
  }
  return value;
}

function nameMaxLengthOf(label: string, raw: unknown): number {
  const value = raw ?? DURABLE_OBJECT_DEFAULTS.durableObjectNameMaxLength;
  const valid =
    typeof value === "number" &&
    Number.isInteger(value) &&
    value >= 1 &&
    value <= NAME_MAX_LENGTH_LIMIT;
  if (!valid) {
    throw new Error(
      `${label}: durableObjectNameMaxLength must be a whole number from 1 to ${NAME_MAX_LENGTH_LIMIT}, not ${String(raw)}.`,
    );
  }
  return value;
}

type Defaults = typeof DURABLE_OBJECT_DEFAULTS;

// The answers with a text default: the per-binding options among them.
type OptionAnswer = {
  [K in keyof Defaults]: Defaults[K] extends string ? K : never;
}[keyof Defaults];

/** Every Durable Object answer parsed and checked. */
export function parseDurableObjects(
  label: string,
  answers: Answers,
  { manifest, strict }: ParseOptions,
): DurableObjectPlan {
  const pairs = parseObjects(label, answers.durableObjects);
  const bindings = pairs.map(([binding]) => binding);
  const option = (
    key: OptionAnswer,
    spec: { pattern: RegExp; format: string },
  ) =>
    parseBindingOptions(
      `${label}: ${key}`,
      answers[key],
      { ...spec, fallback: DURABLE_OBJECT_DEFAULTS[key] },
      bindings,
    );
  const storage = option("durableObjectStorage", STORAGE_OPTION);
  const routes = option("durableObjectRoutes", {
    pattern: ROUTES_PATTERN,
    format: ROUTES_FORMAT,
  });
  const auth = option("durableObjectRouteAuth", ROUTE_AUTH_OPTION);
  const hibernation = option("durableObjectHibernation", HIBERNATION_OPTION);
  const options = { storage, routes, auth, hibernation };
  const objects = pairs.map((pair) => objectSpec(pair, options));
  const routeScopes = routeScopesOf(label, answers.durableObjectRouteScopes);
  if (strict) {
    checkRoutes(label, routes, manifest);
    checkRouteAuth(label, objects, manifest, routeScopes);
  }
  return {
    objects,
    dir: directoryOf(label, answers.durableObjectsDir),
    nameMaxLength: nameMaxLengthOf(label, answers.durableObjectNameMaxLength),
    routeScopes,
  };
}

interface ObjectOptions {
  readonly storage: BindingOptions;
  readonly routes: BindingOptions;
  readonly auth: BindingOptions;
  readonly hibernation: BindingOptions;
}

function objectSpec(
  [binding, className]: [string, string],
  options: ObjectOptions,
): DurableObjectSpec {
  const prefix = options.routes.overrides.get(binding);
  const auth = narrow(ROUTE_AUTH_VALUES, optionFor(options.auth, binding));
  return {
    binding,
    className,
    storage: narrow(STORAGE_VALUES, optionFor(options.storage, binding)),
    hibernation: optionFor(options.hibernation, binding) === HIBERNATION.on,
    route: prefix === undefined ? undefined : { prefix, auth },
  };
}

export function hasDurableObjects(
  plan: DurableObjectPlan | undefined,
): boolean {
  return plan !== undefined && plan.objects.length > 0;
}

export function routedObjects(plan: DurableObjectPlan): DurableObjectSpec[] {
  return plan.objects.filter((spec) => spec.route !== undefined);
}
