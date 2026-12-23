import { posix } from "node:path";
import type { Ctx } from "@anbase/scaffold";

/** Bun's isolated linker installs into the member, the hoisted one at the root. */
export function nodeModulesCandidates(memberDir: string): readonly string[] {
  return [`${memberDir}/node_modules`, "node_modules"];
}

const WRANGLER_SCHEMA_FILE = "wrangler/config-schema.json";

/**
 * The `$schema` path, relative to the member's wrangler.jsonc, of whichever
 * install wrangler resolves from; the member's own when neither is there yet.
 */
export async function wranglerSchemaPath(
  ctx: Ctx,
  memberDir: string,
): Promise<string> {
  const candidates = nodeModulesCandidates(memberDir).map(
    (nodeModules) => `${nodeModules}/${WRANGLER_SCHEMA_FILE}`,
  );
  let found = candidates[0] ?? WRANGLER_SCHEMA_FILE;
  for (const candidate of candidates) {
    if (await ctx.exists(candidate)) {
      found = candidate;
      break;
    }
  }
  return posix.relative(memberDir, found);
}
