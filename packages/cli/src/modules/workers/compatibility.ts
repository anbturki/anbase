import { realpath } from "node:fs/promises";
import { join } from "node:path";
import type { Ctx } from "@anbase/scaffold";
import { nodeModulesCandidates } from "./installed";

// @opennextjs/cloudflare 1.20's own fallback when it cannot reach npm.
const FALLBACK_COMPATIBILITY_DATE = "2026-08-01";

// "For compatibility dates of 2026-08-04 or later, Workers enables both
// nodejs_compat and nodejs_compat_v2 by default"
// (developers.cloudflare.com/workers/configuration/compatibility-flags/).
const NODEJS_COMPAT_DEFAULT_DATE = "2026-08-04";

// The generated backend reads process.env and Node's AsyncLocalStorage, so
// an older date needs the whole of nodejs_compat, not only nodejs_als.
export const NODEJS_COMPAT_FLAGS: readonly string[] = ["nodejs_compat"];

export const COMPATIBILITY_DATE_PATTERN =
  /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;

export const COMPATIBILITY_DATE_FORMAT = "a date as YYYY-MM-DD";

function hasVersion(value: unknown): value is { version: string } {
  return (
    typeof value === "object" &&
    value !== null &&
    "version" in value &&
    typeof value.version === "string"
  );
}

// workerd is wrangler's dependency, so under Bun's isolated linker it sits
// next to wrangler's real directory, not in the member's node_modules.
async function workerdVersion(
  ctx: Ctx,
  memberDir: string,
): Promise<string | undefined> {
  for (const nodeModules of nodeModulesCandidates(memberDir)) {
    const wrangler = ctx.resolve(nodeModules, "wrangler");
    const manifest = Bun.file(
      join(
        await realpath(wrangler).catch(() => wrangler),
        "..",
        "workerd",
        "package.json",
      ),
    );
    if (!(await manifest.exists())) continue;
    const parsed: unknown = await manifest.json();
    if (hasVersion(parsed)) return parsed.version;
  }
  return undefined;
}

// workerd versions are major.yyyymmdd.patch; the installed runtime's date is
// the newest compatibility date it honours.
export async function installedCompatibilityDate(
  ctx: Ctx,
  memberDir: string,
): Promise<string> {
  const version = await workerdVersion(ctx, memberDir);
  const match = version?.match(/^\d+\.(\d{4})(\d{2})(\d{2})\./);
  if (!match) return FALLBACK_COMPATIBILITY_DATE;
  return `${match[1]}-${match[2]}-${match[3]}`;
}

export function compatibilityFlags(date: string): readonly string[] {
  return date >= NODEJS_COMPAT_DEFAULT_DATE ? [] : NODEJS_COMPAT_FLAGS;
}
