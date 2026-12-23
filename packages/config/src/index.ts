export const PRESET_KINDS = ["tsconfig", "biome"] as const;

export type PresetKind = (typeof PRESET_KINDS)[number];

export const PRESET_FILES: Record<PresetKind, string> = {
  tsconfig: "tsconfig/base.json",
  biome: "biome/base.json",
};

export function presetPath(kind: PresetKind): string {
  return new URL(`../${PRESET_FILES[kind]}`, import.meta.url).pathname;
}
