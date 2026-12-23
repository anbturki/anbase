import type { AnswerSpec } from "../../answers";
import { AUTH_DEFAULTS } from "./defaults";
import {
  API_KEY_ORG_BINDING,
  API_KEY_ORG_BINDINGS,
  type ApiKeyOrgBinding,
} from "./sets";

export const API_KEY_ORG_BINDING_SPEC: AnswerSpec = {
  kind: "choice",
  values: API_KEY_ORG_BINDINGS,
  description:
    "What an organization key acts for: organization (the organization, whoever made it) or member (the user who made it, within that organization; refused once they leave it). Needs apiKeyOrgScoped for member (default: organization).",
  default: AUTH_DEFAULTS.apiKeyOrgBinding,
};

function isBinding(value: unknown): value is ApiKeyOrgBinding {
  return API_KEY_ORG_BINDINGS.some((binding) => binding === value);
}

export function resolveApiKeyOrgBinding(
  value: unknown,
  orgScoped: boolean,
): ApiKeyOrgBinding {
  const binding = value ?? AUTH_DEFAULTS.apiKeyOrgBinding;
  if (!isBinding(binding)) {
    throw new Error(
      `auth: apiKeyOrgBinding must be one of ${API_KEY_ORG_BINDINGS.join(", ")}, not ${String(value)}.`,
    );
  }
  if (binding === API_KEY_ORG_BINDING.member && !orgScoped) {
    throw new Error(
      "auth: apiKeyOrgBinding=member needs apiKeyOrgScoped=true: only an organization key is bound to a member.",
    );
  }
  return binding;
}
