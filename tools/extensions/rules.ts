import { HOOK_PHASES, ON_ERROR } from "../../packages/extend/src/hook-types";

/**
 * Packages that must pass every contract rule. It only grows: a package joins
 * when it declares its extension points, and the check reports the rest as
 * pending until this names every package.
 */
export const ENFORCED_PACKAGES = [
  "analytics",
  "audit",
  "cache",
  "durable",
  "email",
  "rate-limit",
  "resource",
  "reverse-proxy",
  "storage",
  "tool-provider",
] as const;

/** Packages whose contract includes a plugins input. */
export const PLUGIN_PACKAGES = [
  "audit",
  "auth",
  "elysia",
  "email",
  "mcp",
] as const;

export const CONTRACT_TEST_PATH = "tests/extension-contract.test.ts";
export const CONTRACT_KIT = "extensionContractCases";
export const SKILL_SECTION = "## Extension points";
export const SKILLS_DIR = "plugins/anbase-kit/skills";
export const DECLARATION_DIST = "dist/index.js";

/** `before<Op>`, `after<Op>` (Op in PascalCase) or `onError`. */
export const HOOK_NAME = new RegExp(
  `^(?:(${HOOK_PHASES.join("|")})([A-Z][A-Za-z0-9]*)|${ON_ERROR})$`,
);
