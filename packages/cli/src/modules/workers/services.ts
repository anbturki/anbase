import type { AnswerSpec } from "../../answers";
import { type ServiceBinding, serviceForEnvironment } from "./bindings";
import { checkWorkerName, WORKER_NAME_SOURCE } from "./name";
import {
  BINDING_NAME_SOURCE,
  checkKnownEnvironments,
  environmentEntrySource,
  splitEntry,
} from "./per-environment";

const ENTRYPOINT = "[A-Za-z_$][A-Za-z0-9_$]*";
const SERVICE = `${BINDING_NAME_SOURCE}=${WORKER_NAME_SOURCE}(?:#${ENTRYPOINT})?`;
const ONE_SERVICE = new RegExp(
  `^(${BINDING_NAME_SOURCE})=(${WORKER_NAME_SOURCE})(?:#(${ENTRYPOINT}))?$`,
);
const ENTRY = environmentEntrySource(SERVICE);

export const NO_SERVICES = "";

export const SERVICES_PATTERN = new RegExp(`^(?:${ENTRY}(?:,${ENTRY})*)?$`);

export const SERVICES_FORMAT =
  "a comma-separated list of <BINDING>=<worker>[#<entrypoint>], each optionally overridden in one environment by <env>:<BINDING>=<worker>[#<entrypoint>], or empty for none";

/** The `services` answer both Workers targets take. */
export const SERVICES_ANSWER_SPEC: AnswerSpec = {
  kind: "text",
  pattern: SERVICES_PATTERN,
  format: SERVICES_FORMAT,
  description:
    "Service bindings, <BINDING>=<worker>[#<entrypoint>] comma-separated; each environment binds <worker>-<env> unless an <env>:<BINDING>=<worker>[#<entrypoint>] entry names its own (default: none).",
  default: NO_SERVICES,
};

/** What one environment binds instead of `<worker>-<env>`. */
interface ServiceOverride {
  readonly service: string;
  readonly entrypoint?: string;
}

export interface ParsedServices {
  readonly topLevel: readonly ServiceBinding[];
  /** Environment, then binding name, to its override. */
  readonly overrides: ReadonlyMap<string, ReadonlyMap<string, ServiceOverride>>;
}

const NO_PARSED_SERVICES: ParsedServices = {
  topLevel: [],
  overrides: new Map(),
};

/** One environment's services: its override, else `<worker>-<env>`; an override without an entrypoint keeps the top-level one. */
export function servicesIn(
  services: ParsedServices,
  environment: string,
): readonly ServiceBinding[] {
  const overrides = services.overrides.get(environment);
  return services.topLevel.map((service) => {
    const override = overrides?.get(service.binding);
    if (!override) return serviceForEnvironment(service, environment);
    return {
      binding: service.binding,
      service: override.service,
      entrypoint: override.entrypoint ?? service.entrypoint,
    };
  });
}

function parseService(entry: string): ServiceBinding {
  const [, binding = "", service = "", entrypoint] =
    entry.match(ONE_SERVICE) ?? [];
  return { binding, service, entrypoint };
}

function checkUnique(label: string, seen: Set<string>, key: string): void {
  if (seen.has(key)) throw new Error(`${label} lists ${key} twice.`);
  seen.add(key);
}

function checkOverridesBound(label: string, services: ParsedServices): void {
  const bound = new Set(services.topLevel.map(({ binding }) => binding));
  for (const [environment, overrides] of services.overrides) {
    for (const binding of overrides.keys()) {
      if (!bound.has(binding)) {
        throw new Error(
          `${label} overrides ${binding} in ${environment}, but has no ${binding}=<worker> entry to override.`,
        );
      }
    }
  }
}

/** Parses the `services` answer; every Worker name an environment binds must be valid too. */
export function parseServices(
  label: string,
  raw: unknown,
  environments: readonly string[],
): ParsedServices {
  const value = raw ?? NO_SERVICES;
  if (typeof value !== "string" || !SERVICES_PATTERN.test(value)) {
    throw new Error(`${label} must be ${SERVICES_FORMAT}, not ${String(raw)}.`);
  }
  if (value === NO_SERVICES) return NO_PARSED_SERVICES;
  const topLevel: ServiceBinding[] = [];
  const overrides = new Map<string, Map<string, ServiceOverride>>();
  const seen = new Set<string>();
  for (const entry of value.split(",")) {
    const [environment, spec] = splitEntry(entry);
    const service = parseService(spec);
    if (environment === undefined) {
      checkUnique(label, seen, service.binding);
      topLevel.push(service);
      continue;
    }
    checkUnique(label, seen, `${environment}:${service.binding}`);
    const forEnvironment = overrides.get(environment) ?? new Map();
    forEnvironment.set(service.binding, {
      service: service.service,
      entrypoint: service.entrypoint,
    });
    overrides.set(environment, forEnvironment);
  }
  const services: ParsedServices = { topLevel, overrides };
  checkOverridesBound(label, services);
  checkKnownEnvironments(label, overrides.keys(), environments);
  for (const environment of environments) {
    for (const { binding, service } of servicesIn(services, environment)) {
      checkWorkerName(`${label} (${binding} in ${environment})`, service);
    }
  }
  return services;
}
