import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  type Ctx,
  type CtxOptions,
  createCtx,
  createLogger,
} from "@anbase/scaffold";

export const OPENNEXT_TEMPLATES =
  "apps/client/node_modules/@opennextjs/cloudflare/templates";

// @opennextjs/cloudflare 1.20.6's templates/wrangler.jsonc, verbatim.
export const OPENNEXT_WRANGLER = `{
	"$schema": "node_modules/wrangler/config-schema.json",
	"main": ".open-next/worker.js",
	"name": "<WORKER_NAME>",
	"compatibility_date": "<COMPATIBILITY_DATE>",
	"compatibility_flags": ["nodejs_compat", "global_fetch_strictly_public"],
	"assets": {
		"directory": ".open-next/assets",
		"binding": "ASSETS"
	},
	"services": [
		{
			// Self-reference service binding, the service name must match the worker name
			// see https://opennext.js.org/cloudflare/caching
			"binding": "WORKER_SELF_REFERENCE",
			"service": "<WORKER_NAME>"
		}
	],
	"r2_buckets": [
		// Use R2 incremental cache
		// See https://opennext.js.org/cloudflare/caching
		{
			"binding": "NEXT_INC_CACHE_R2_BUCKET",
			// Create the bucket before deploying
			// You can change the bucket name if you want
			// See https://developers.cloudflare.com/workers/wrangler/commands/#r2-bucket-create
			"bucket_name": "<WORKER_NAME>-opennext-cache"
		}
	],
	"images": {
		// Enable image optimization
		// see https://opennext.js.org/cloudflare/howtos/image
		"binding": "IMAGES"
	}
}
`;

const OPENNEXT_CONFIG =
  'import r2IncrementalCache from "@opennextjs/cloudflare/overrides/incremental-cache/r2-incremental-cache";\n{\n\tincrementalCache: r2IncrementalCache,\n}\n';

/**
 * A ctx over a temp dir holding a Next client and OpenNext's templates: a
 * render by default; `overrides` can make it a disk ctx with a stub exec.
 */
export async function openNextClientCtx(
  prefix: string,
  overrides: Pick<CtxOptions, "target" | "exec"> = {},
): Promise<{
  dir: string;
  ctx: Ctx;
}> {
  const dir = mkdtempSync(join(tmpdir(), prefix));
  const ctx = await createCtx({
    cwd: dir,
    scope: "@demo",
    appName: "demo",
    preset: "web",
    target: "render",
    log: createLogger({ quiet: true }),
    ...overrides,
  });
  await ctx.write(
    "apps/client/package.json",
    JSON.stringify({ name: "@demo/client", dependencies: { next: "16.3.6" } }),
  );
  await ctx.write("apps/client/next.config.ts", "export default {};\n");
  await ctx.write(`${OPENNEXT_TEMPLATES}/wrangler.jsonc`, OPENNEXT_WRANGLER);
  await ctx.write(`${OPENNEXT_TEMPLATES}/open-next.config.ts`, OPENNEXT_CONFIG);
  return { dir, ctx };
}
