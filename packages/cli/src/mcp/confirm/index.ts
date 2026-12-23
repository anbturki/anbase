import {
  CONFIRMATION_KIND,
  type ConfirmationGate,
  type ConfirmationKind,
} from "./gate";
import { tokenConfirmationGate } from "./token";

export * from "./gate";
export { CONFIRM_ARG, canonicalJson, tokenConfirmationGate } from "./token";

export interface ConfirmationSettings {
  kind: ConfirmationKind;
  ttlSeconds: number;
}

/** The gate the settings name; a new kind is a new adapter file and one case here. */
export function createConfirmationGate(
  settings: ConfirmationSettings,
): ConfirmationGate {
  switch (settings.kind) {
    case CONFIRMATION_KIND.token:
      return tokenConfirmationGate(settings.ttlSeconds);
  }
}
