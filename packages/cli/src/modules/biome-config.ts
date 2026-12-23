import type { Ctx } from "@anbase/scaffold";

export const BIOME_CONFIG_PATH = "biome.json";

export interface BiomeConfig {
  files?: { includes?: string[] };
  css?: { parser?: { tailwindDirectives?: boolean } };
}

/** Edits the project's biome.json in place; a no-op when the biome module is absent. */
export async function patchBiomeConfig(
  ctx: Ctx,
  edit: (config: BiomeConfig) => void,
): Promise<void> {
  if (!(await ctx.exists(BIOME_CONFIG_PATH))) return;
  const config = JSON.parse(await ctx.read(BIOME_CONFIG_PATH)) as BiomeConfig;
  const before = JSON.stringify(config);
  edit(config);
  if (JSON.stringify(config) === before) return;
  await ctx.write(BIOME_CONFIG_PATH, `${JSON.stringify(config, null, 2)}\n`, {
    overwrite: true,
  });
}

export function addBiomeIgnore(pattern: string): (config: BiomeConfig) => void {
  const entry = `!${pattern}`;
  return (config) => {
    config.files ??= {};
    config.files.includes ??= ["**"];
    if (!config.files.includes.includes(entry))
      config.files.includes.push(entry);
  };
}

export function removeBiomeIgnore(
  pattern: string,
): (config: BiomeConfig) => void {
  const entry = `!${pattern}`;
  return (config) => {
    const includes = config.files?.includes;
    if (!includes) return;
    config.files = {
      ...config.files,
      includes: includes.filter((item) => item !== entry),
    };
  };
}
