import { RESOURCE_EXTERNAL_PACKAGES } from "../generators/resource/packages";
import type { BuiltInModuleId } from "../module-ids";
import { AUDIT_EXTERNAL_PACKAGES } from "./audit";
import { AUTH_SCHEMA_EXTERNAL_PACKAGES } from "./auth/apply-steps";
import { AUTH_MODULE_EXTERNAL_PACKAGES } from "./auth/better-auth";
import { BACKEND_EXTERNAL_PACKAGES } from "./backend";
import { CONTAINERS_EXTERNAL_PACKAGES } from "./backend-workers/container-kinds";
import { BASE_EXTERNAL_PACKAGES } from "./base";
import { BIOME_EXTERNAL_PACKAGES } from "./biome";
import { CACHE_EXTERNAL_PACKAGES } from "./cache";
import { CLOUDFLARE_WORKERS_EXTERNAL_PACKAGES } from "./cloudflare-workers";
import { DB_EXTERNAL_PACKAGES } from "./db";
import { EDEN_EXTERNAL_PACKAGES } from "./eden";
import { EMAIL_EXTERNAL_PACKAGES } from "./email";
import { isExternalPackage, type ModulePackage } from "./external-packages";
import { FORMS_EXTERNAL_PACKAGES } from "./forms";
import { ACTION_PINS } from "./github-actions/pins";
import { I18N_EXTERNAL_PACKAGES } from "./i18n";
import { MCP_EXTERNAL_PACKAGES } from "./mcp";
import { OPENAPI_EXTERNAL_PACKAGES } from "./openapi";
import { POLAR_EXTERNAL_PACKAGES } from "./polar";
import { POSTHOG_EXTERNAL_PACKAGES } from "./posthog";
import { QUERY_EXTERNAL_PACKAGES } from "./query";
import { RATE_LIMIT_EXTERNAL_PACKAGES } from "./rate-limit";
import { SHARED_EXTERNAL_PACKAGES } from "./shared";
import { STORAGE_EXTERNAL_PACKAGES } from "./storage";
import { STRIPE_EXTERNAL_PACKAGES } from "./stripe";
import { PROVIDER_DEFAULTS } from "./terraform/catalog";
import { THEME_EXTERNAL_PACKAGES } from "./theme";
import { TURBOREPO_EXTERNAL_PACKAGES } from "./turborepo";
import { UI_EXTERNAL_PACKAGES } from "./ui";
import { WRANGLER_EXTERNAL_PACKAGES } from "./workers";

export type { ModulePackage } from "./external-packages";

export interface ModuleActionPin {
  /** `owner/repo`. */
  readonly repository: string;
  readonly version: string;
  readonly sha: string;
}

export interface ModuleProvider {
  /** `[hostname/]namespace/type`. */
  readonly source: string;
  readonly version: string;
}

/** Third-party code a module puts into a consumer project from its own code, by kind. */
export interface ModuleThirdParty {
  readonly module: BuiltInModuleId;
  /** What in the module installs it, when more specific than the module. */
  readonly part?: string;
  readonly packages?: readonly ModulePackage[];
  readonly actions?: readonly ModuleActionPin[];
  readonly providers?: readonly ModuleProvider[];
}

/**
 * Everything built-in modules install, pin or require that a manifest does
 * not show. The repo's dependency trust check reads this list, so a module
 * that adds one adds an entry here.
 */
export const MODULE_THIRD_PARTY: readonly ModuleThirdParty[] = [
  { module: "base", packages: BASE_EXTERNAL_PACKAGES },
  { module: "biome", packages: BIOME_EXTERNAL_PACKAGES },
  { module: "shared", packages: SHARED_EXTERNAL_PACKAGES },
  { module: "db", packages: DB_EXTERNAL_PACKAGES },
  { module: "backend", packages: BACKEND_EXTERNAL_PACKAGES },
  {
    module: "backend",
    part: "generate resource",
    packages: RESOURCE_EXTERNAL_PACKAGES,
  },
  { module: "ui", packages: UI_EXTERNAL_PACKAGES },
  { module: "query", packages: QUERY_EXTERNAL_PACKAGES },
  { module: "forms", packages: FORMS_EXTERNAL_PACKAGES },
  { module: "theme", packages: THEME_EXTERNAL_PACKAGES },
  { module: "i18n", packages: I18N_EXTERNAL_PACKAGES },
  { module: "eden", packages: EDEN_EXTERNAL_PACKAGES },
  { module: "auth", packages: AUTH_MODULE_EXTERNAL_PACKAGES },
  {
    module: "auth",
    part: "apply-steps.ts",
    packages: AUTH_SCHEMA_EXTERNAL_PACKAGES,
  },
  { module: "cache", packages: CACHE_EXTERNAL_PACKAGES },
  { module: "storage", packages: STORAGE_EXTERNAL_PACKAGES },
  { module: "email", packages: EMAIL_EXTERNAL_PACKAGES },
  { module: "posthog", packages: POSTHOG_EXTERNAL_PACKAGES },
  { module: "stripe", packages: STRIPE_EXTERNAL_PACKAGES },
  { module: "polar", packages: POLAR_EXTERNAL_PACKAGES },
  { module: "turborepo", packages: TURBOREPO_EXTERNAL_PACKAGES },
  {
    module: "cloudflare-workers",
    packages: CLOUDFLARE_WORKERS_EXTERNAL_PACKAGES,
  },
  {
    module: "cloudflare-workers",
    part: "wrangler",
    packages: WRANGLER_EXTERNAL_PACKAGES,
  },
  {
    module: "backend-workers",
    part: "wrangler",
    packages: WRANGLER_EXTERNAL_PACKAGES,
  },
  {
    module: "backend-workers",
    part: "containers",
    packages: CONTAINERS_EXTERNAL_PACKAGES,
  },
  { module: "audit", packages: AUDIT_EXTERNAL_PACKAGES },
  { module: "rate-limit", packages: RATE_LIMIT_EXTERNAL_PACKAGES },
  { module: "mcp", packages: MCP_EXTERNAL_PACKAGES },
  { module: "openapi", packages: OPENAPI_EXTERNAL_PACKAGES },
  {
    module: "github-actions",
    part: "pins.ts",
    actions: Object.values(ACTION_PINS),
  },
  { module: "terraform", providers: Object.values(PROVIDER_DEFAULTS) },
];

/**
 * Packages a version override cannot honour yet: their generated config
 * (not just the install) hardcodes the exact version `EXTERNAL_PACKAGE_RANGES`
 * names, so moving the install alone would render a config the installed
 * version rejects (biome's `$schema` and `rules.preset` shape, which 2.4.x
 * does not understand).
 */
const CONFIG_VERSION_COUPLED_PACKAGES: ReadonlySet<string> = new Set([
  "@biomejs/biome",
]);

/**
 * `name@range` of each package a run applying `moduleIds` installs from
 * `EXTERNAL_PACKAGE_RANGES`: the ones `--dependency` may override. The
 * lockstep families (better-auth, containers) keep their own ranges, and
 * `CONFIG_VERSION_COUPLED_PACKAGES` keeps theirs until their generated config
 * also follows the override.
 */
export function overridableSpecs(moduleIds: readonly string[]): string[] {
  const applying = new Set(moduleIds);
  const specs = MODULE_THIRD_PARTY.filter(({ module }) => applying.has(module))
    .flatMap(({ packages }) => packages ?? [])
    .filter(
      ({ name }) =>
        isExternalPackage(name) && !CONFIG_VERSION_COUPLED_PACKAGES.has(name),
    )
    .map(({ name, range }) => `${name}@${range}`);
  return [...new Set(specs)];
}
