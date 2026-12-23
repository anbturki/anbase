import type { AnswerSpec } from "../../answers";
import { OPENNEXT_PACKAGE } from "../paths";
import {
  BINDING_NAME_FORMAT,
  BINDING_NAME_SOURCE,
  type ParsedServices,
  parseServices,
  type ServiceBinding,
} from "../workers";
import { API_FETCH_PATH, NO_API_BINDING } from "./api-fetch";
import { OPENNEXT_ENV_NAMES } from "./opennext-env";

export const API_BINDING_SPEC: AnswerSpec = {
  kind: "text",
  pattern: new RegExp(`^(?:${BINDING_NAME_SOURCE})?$`),
  format: `a binding name from services (${BINDING_NAME_FORMAT}), or empty`,
  description: `The service binding apiFetch (${API_FETCH_PATH}) sends server-side API calls through on Workers; under next dev it uses the network. Must be one of services' bindings; empty writes no helper (default: none).`,
  default: NO_API_BINDING,
};

export interface ClientServices {
  readonly services: ParsedServices;
  /** The binding apiFetch uses, or undefined for no helper. */
  readonly apiBinding: string | undefined;
}

function checkNotOpenNext(label: string, services: ParsedServices): void {
  for (const { binding } of services.topLevel) {
    if (OPENNEXT_ENV_NAMES.some((name) => name === binding)) {
      throw new Error(
        `${label}: services binds ${binding}, which ${OPENNEXT_PACKAGE} uses itself; pick another name.`,
      );
    }
  }
}

function apiBindingOf(
  label: string,
  raw: unknown,
  services: ParsedServices,
): string | undefined {
  const value = raw ?? NO_API_BINDING;
  if (value === NO_API_BINDING) return undefined;
  const bound = services.topLevel.map(({ binding }) => binding);
  if (typeof value !== "string" || !bound.includes(value)) {
    throw new Error(
      `${label}: apiBinding must be one of services' bindings (${bound.join(", ") || "none"}), not ${String(raw)}; add it with --answer ${label}.services=${String(raw)}=<worker>.`,
    );
  }
  return value;
}

export function resolveClientServices(
  label: string,
  answers: Readonly<Record<string, unknown>>,
  environments: readonly string[],
): ClientServices {
  const services = parseServices(
    `${label}: services`,
    answers.services,
    environments,
  );
  checkNotOpenNext(label, services);
  return {
    services,
    apiBinding: apiBindingOf(label, answers.apiBinding, services),
  };
}

const TEMPLATE_SERVICES = /(\n\t"services": \[[\s\S]*?\n\t\t\})(\n\t\],)/;

function serviceEntry(service: ServiceBinding): string {
  const lines = JSON.stringify(service, null, "\t").split("\n");
  return lines.map((line) => `\t\t${line}`).join("\n");
}

/** The template's services list with the answer's entries after its own; null when the list is not where the template had it. */
export function withTemplateServices(
  config: string,
  services: readonly ServiceBinding[],
): string | null {
  if (!services.length) return config;
  if (!TEMPLATE_SERVICES.test(config)) return null;
  const entries = services.map(serviceEntry).join(",\n");
  return config.replace(TEMPLATE_SERVICES, `$1,\n${entries}$2`);
}
