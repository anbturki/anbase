import type { Answers, Module } from "@anbase/scaffold";
import type { AnswerSpecs, RenderCheck } from "./answers";

/**
 * The CLI's own bundled modules. `@anbase/scaffold` deliberately types
 * `Module.id` as a bare `string` - a third-party module discovered from
 * node_modules cannot be in any set this repo knows - but the bundled set is
 * closed, and every `requires`/`observes`/`conflicts`/preset entry is a
 * *reference* into it. Naming it once turns a typo in any of those from a
 * runtime "Unknown module" into a compile error, and gives the set one grep
 * target. `built-in-modules.test.ts` pins it against the real registry.
 */
export const BUILT_IN_MODULE_IDS = [
  "base",
  "biome",
  "anbase",
  "shared",
  "db",
  "backend",
  "compose",
  "client",
  "ui",
  "query",
  "forms",
  "theme",
  "i18n",
  "eden",
  "auth",
  "cache",
  "storage",
  "email",
  "posthog",
  "stripe",
  "polar",
  "turborepo",
  "cloudflare-workers",
  "backend-workers",
  "audit",
  "rate-limit",
  "mcp",
  "openapi",
  "dev-mcp",
  "terraform",
  "github-actions",
] as const;

export type BuiltInModuleId = (typeof BUILT_IN_MODULE_IDS)[number];

/**
 * A `Module` whose id and cross-module references are drawn from the closed
 * bundled set. Narrowing readonly fields only, so it stays assignable wherever
 * a plain `Module` is expected.
 */
export type BuiltInModule<A extends Answers = Answers> = Module<A> & {
  readonly id: BuiltInModuleId;
  readonly requires?: readonly BuiltInModuleId[];
  readonly conflicts?: readonly BuiltInModuleId[];
  readonly observes?: readonly BuiltInModuleId[];
  /** The answers `--answer <id>.<key>=<value>` may set; keys match `A`'s. */
  readonly answerSpecs?: AnswerSpecs;
  /** See `AnswerableModule.checkRender`. */
  readonly checkRender?: (check: RenderCheck) => void | Promise<void>;
};
