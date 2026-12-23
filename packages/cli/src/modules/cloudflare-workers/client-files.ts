import type { Ctx } from "@anbase/scaffold";
import { CLIENT_DIR, CLIENT_NEXT_CONFIG, OPENNEXT_PACKAGE } from "../paths";
import { MODULE_WARNING_CODE, warn } from "../warnings";
import { appendOnce, WRANGLER_GITIGNORE_BLOCK } from "../workers";

const DEV_VARS = `${CLIENT_DIR}/.dev.vars`;
const HEADERS = `${CLIENT_DIR}/public/_headers`;
const CLIENT_GITIGNORE = `${CLIENT_DIR}/.gitignore`;

const DEV_VARS_LINE = "NEXTJS_ENV=development";

const HEADERS_BLOCK = `# https://developers.cloudflare.com/workers/static-assets/headers
# https://opennext.js.org/cloudflare/caching#static-assets-caching
/_next/static/*
  Cache-Control: public,max-age=31536000,immutable
`;

const GITIGNORE_BLOCK = `# OpenNext
.open-next

${WRANGLER_GITIGNORE_BLOCK}`;

const DEV_HOOK = `import('${OPENNEXT_PACKAGE}').then(m => m.initOpenNextCloudflareForDev());`;

const SUPPORTED_NEXT = ">=15.5.24 <16 || >=16.3.3";

export async function warnOnUnsupportedNext(ctx: Ctx): Promise<void> {
  const pkg = JSON.parse(await ctx.read(`${CLIENT_DIR}/package.json`)) as {
    dependencies?: Record<string, string>;
  };
  const declared = pkg.dependencies?.next;
  const version = declared?.replace(/^[\^~]/, "");
  if (version && !Bun.semver.satisfies(version, SUPPORTED_NEXT)) {
    warn(
      ctx,
      MODULE_WARNING_CODE.UNSUPPORTED_VERSION,
      `${OPENNEXT_PACKAGE} supports next ${SUPPORTED_NEXT}; ${CLIENT_DIR} has ${declared}.`,
    );
  }
}

/**
 * `.dev.vars`, static-asset cache headers, the ignores and the dev-mode hook
 * in next.config.ts, each appended once. They stay on revert: each is
 * harmless without the adapter and may carry the project's own edits.
 */
export async function appendClientFiles(ctx: Ctx): Promise<void> {
  await appendOnce(ctx, DEV_VARS, `${DEV_VARS_LINE}\n`, "NEXTJS_ENV");
  await appendOnce(ctx, HEADERS, HEADERS_BLOCK, "/_next/static/*");
  await appendOnce(ctx, CLIENT_GITIGNORE, GITIGNORE_BLOCK, ".open-next");
  await appendOnce(
    ctx,
    CLIENT_NEXT_CONFIG,
    `${DEV_HOOK}\n`,
    "initOpenNextCloudflareForDev",
  );
}
