/** The packages each `--preset` of `anbase init` installs. */
export const PRESETS = {
  empty: [],
  api: ["cli", "db", "elysia", "env", "errors", "logger"],
  web: ["cli", "components", "forms", "next", "query", "ui"],
  full: [
    "auth-ui",
    "cli",
    "components",
    "db",
    "elysia",
    "env",
    "errors",
    "forms",
    "logger",
    "next",
    "query",
    "rate-limit",
    "ui",
  ],
} as const satisfies Record<string, readonly string[]>;

export type PresetId = keyof typeof PRESETS;
export const PRESET_IDS = Object.keys(PRESETS) as PresetId[];
