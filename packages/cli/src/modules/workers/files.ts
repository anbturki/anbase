import type { Ctx } from "@anbase/scaffold";
import { modulePackages } from "../external-packages";
import { WRANGLER_PACKAGE } from "../paths";

/** Appends `block` unless `marker` is already in the file, creating it when absent. */
export async function appendOnce(
  ctx: Ctx,
  path: string,
  block: string,
  marker: string,
): Promise<void> {
  if (!(await ctx.exists(path))) {
    await ctx.write(path, block);
    return;
  }
  const current = await ctx.read(path);
  if (current.includes(marker)) return;
  const separator = current.endsWith("\n") ? "\n" : "\n\n";
  await ctx.write(path, `${current}${separator}${block}`, { overwrite: true });
}

export const WRANGLER_CONFIG_FILE = "wrangler.jsonc";

// wrangler 4 turns resource provisioning on by default (the hidden global
// --experimental-provision flag, wrangler-dist/cli.js createCLIParser), so a
// deploy or upload creates any R2 bucket, KV namespace or D1 database a
// binding names that the account lacks, even a bucket named by bucket_name
// (runProvisioningFlow). Off, a missing resource fails the deploy instead.
export const NO_PROVISION_FLAG = "--experimental-provision=false";

export const WRANGLER_EXTERNAL_PACKAGES = modulePackages([WRANGLER_PACKAGE]);

// wrangler's own ignores (wrangler-dist/cli.js, the .gitignore it writes).
export const WRANGLER_GITIGNORE_BLOCK = `# wrangler files
.wrangler
.dev.vars*
!.dev.vars.example
`;
