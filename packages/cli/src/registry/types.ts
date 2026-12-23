import type { BuiltInModuleId } from "../module-ids";

export const REGISTRY_ITEM_IDS = [
  "sonner",
  "drawer",
  "input-otp",
  "command",
  "calendar",
  "resizable",
  "carousel",
  "chart",
  "phone-input",
  "combobox",
  "sign-in-form",
  "sign-up-form",
  "magic-link-form",
  "otp-request-form",
  "otp-verify-form",
  "oauth-provider-row",
  "passkey-sign-in-button",
  "passkey-manager",
] as const;

export type RegistryItemId = (typeof REGISTRY_ITEM_IDS)[number];

export interface RegistryFile {
  /** Relative to `CLIENT_DIR`, e.g. "src/components/ui/sonner.tsx". */
  readonly target: string;
  readonly content: string;
}

export interface RegistryItem {
  readonly id: RegistryItemId;
  readonly name: string;
  readonly description: string;
  /** Plain npm packages this item's copied source imports. Never `@anbase/*` - use `anbaseSpec()` in `dependencies` if that's ever needed. */
  readonly dependencies: readonly string[];
  /** Other registry items this one's copied source imports from (e.g. combobox importing "./command"). Added automatically if missing. */
  readonly requires?: readonly RegistryItemId[];
  /**
   * CLI modules (beyond `ui`, always required) whose wiring this item's copied
   * source calls into - e.g. an auth screen calling `useAuthPort()` needs the
   * `auth` module's generated adapter to exist. Checked before install, same
   * shape as the `ui` check every item already gets.
   */
  readonly requiresModules?: readonly BuiltInModuleId[];
  readonly files: readonly RegistryFile[];
}
