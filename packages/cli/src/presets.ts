import { CLI_COMMAND } from "./contract/commands";
import { cliLine } from "./contract/spelling";
import type { BuiltInModuleId } from "./module-ids";

export const PRESET_IDS = ["empty", "api", "web", "full"] as const;

export type PresetId = (typeof PRESET_IDS)[number];

export interface Preset {
  id: PresetId;
  name: string;
  description: string;
  /** Module ids included in this preset by default. */
  modules: readonly BuiltInModuleId[];
  /** True once the preset is fully implemented. */
  available: boolean;
  /**
   * Rough wall-clock estimate displayed in the pre-apply summary so users know
   * what they're signing up for. Hand-curated per preset (the dominant cost is
   * tools we can't time precisely - bun install against a registry, upstream
   * CLI generators).
   */
  estDuration?: string;
}

const API_MODULES = [
  "base",
  "biome",
  "anbase",
  "shared",
  "db",
  "backend",
  "compose",
  "turborepo",
] as const;

const WEB_MODULES = [
  "base",
  "biome",
  "anbase",
  "client",
  "ui",
  "query",
  "forms",
  "theme",
  "i18n",
  "turborepo",
] as const;

// The modules that only make sense once both halves are present.
const FULL_ONLY_MODULES = ["eden", "auth"] as const;

/** Order matters (the runner topo-sorts, but a stable list keeps diffs readable). */
function union(
  ...lists: readonly (readonly BuiltInModuleId[])[]
): readonly BuiltInModuleId[] {
  return [...new Set(lists.flat())];
}

export const PRESETS: Record<PresetId, Preset> = {
  empty: {
    id: "empty",
    name: "Empty",
    description: `Bun workspace + Biome. Add everything else later via \`${cliLine(CLI_COMMAND.add)}\`.`,
    modules: ["base", "biome"],
    available: true,
    estDuration: "~10 seconds",
  },
  api: {
    id: "api",
    name: "API (Elysia + Drizzle on anbase)",
    description:
      "Elysia backend on @anbase/elysia + @anbase/logger, Drizzle db on @anbase/db, typed env config via @anbase/env, Postgres compose service.",
    modules: API_MODULES,
    available: true,
    estDuration: "~1 minute",
  },
  web: {
    id: "web",
    name: "Web (Next.js on anbase)",
    description:
      "Next.js App Router client with @anbase/ui design tokens, @anbase/components, @anbase/query data fetching, @anbase/forms, theme switching, and en/ar i18n. No backend.",
    modules: WEB_MODULES,
    available: true,
    estDuration: "~2 minutes",
  },
  full: {
    id: "full",
    name: "Full (Web + API)",
    description:
      "Everything in web and api, joined by an Eden Treaty client typed off the backend's own routes and Better Auth wired across both.",
    // Composed, not copied: the description promises the union of web and api,
    // so a module added to either must reach this preset without a second edit.
    modules: union(API_MODULES, WEB_MODULES, FULL_ONLY_MODULES),
    available: true,
    estDuration: "~4 minutes",
  },
};

export function getPreset(id: string): Preset | undefined {
  return id in PRESETS ? PRESETS[id as PresetId] : undefined;
}

export function listPresets(): ReadonlyArray<Preset> {
  return Object.values(PRESETS);
}
