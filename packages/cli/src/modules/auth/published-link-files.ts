import type { Ctx } from "@anbase/scaffold";
import { anbaseSpec } from "../../versions";
import { answeredApiBinding } from "../cloudflare-workers/api-fetch";
import {
  CLIENT_DIR,
  REVERSE_PROXY_PACKAGE,
  SHARED_DIR,
  sharedPackage,
  WEB_APP_URL_ENV,
  workspaceSpec,
} from "../paths";
import { CLOUDFLARE_WORKERS_MODULE_ID } from "../workers/module-id";
import {
  AUTH_ERROR_NOTICE,
  AUTH_ERROR_NOTICE_PATH,
  ERROR_PAGE,
  SIGN_IN_LINK_CONFIRM,
  SIGN_IN_LINK_CONFIRM_PATH,
  signInLinkPagePath,
  signInLinkPageSource,
} from "./client-pages";
import { mcpOAuthTableLinks } from "./mcp-oauth";
import type { McpCorsPlan } from "./mcp-oauth-cors";
import type { McpOAuthPlan } from "./mcp-oauth-plan";
import { sentLinkProxySource } from "./sent-link-proxy-source";
import {
  errorPagePath,
  invitationPagePath,
  SENT_LINK_PROXY_PATH,
  SENT_LINKS_ENTRY,
  SENT_LINKS_EXPORT,
  SENT_LINKS_PACKAGE,
  SENT_LINKS_PATH,
  type SentLinksOptions,
  sentLinkRoutePath,
  sentLinkRouteSource,
  sentLinksSource,
} from "./sent-links";
import type { SentLinkTransport } from "./sets";
import { writeUnlessCustomised } from "./write-once";

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export async function addWebAppUrlEnv(ctx: Ctx, webUrl: string): Promise<void> {
  await ctx.addEnv({
    [WEB_APP_URL_ENV]: {
      description:
        "Public URL of the web app: the origin of sent links, the OAuth redirect and the auth client, so the browser stays on this domain instead of the backend's",
      value: webUrl,
    },
  });
}

async function addSentLinksExport(ctx: Ctx): Promise<void> {
  await ctx.patchPkg(SHARED_DIR, (pkg) => {
    const exports = isRecord(pkg.exports) ? pkg.exports : {};
    pkg.exports = { ...exports, [SENT_LINKS_EXPORT]: SENT_LINKS_ENTRY };
  });
}

async function removeSentLinksExport(ctx: Ctx): Promise<void> {
  if (!(await ctx.exists(`${SHARED_DIR}/package.json`))) return;
  await ctx.patchPkg(SHARED_DIR, (pkg) => {
    const exports = isRecord(pkg.exports) ? pkg.exports : undefined;
    if (exports) delete exports[SENT_LINKS_EXPORT];
  });
}

/**
 * The web origin serves every published path by forwarding it to better-auth,
 * off the table generated into the shared package - the project's own data.
 */
export async function writeSentLinksTable(
  ctx: Ctx,
  prefix: string,
  links: SentLinksOptions,
  mcpOAuth: McpOAuthPlan | null,
): Promise<void> {
  await writeUnlessCustomised(
    ctx,
    SENT_LINKS_PATH,
    sentLinksSource(prefix, links, mcpOAuthTableLinks(mcpOAuth, prefix)),
  );
  await ctx.bunAdd(SHARED_DIR, [anbaseSpec(SENT_LINKS_PACKAGE)]);
  await addSentLinksExport(ctx);
}

export interface PublishedLinkOptions extends SentLinksOptions {
  readonly transport: SentLinkTransport;
  readonly cors: McpCorsPlan | null;
}

export async function writePublishedLinks(
  ctx: Ctx,
  prefix: string,
  apiUrl: string,
  links: PublishedLinkOptions,
): Promise<void> {
  const workers = ctx.manifest.modules[CLOUDFLARE_WORKERS_MODULE_ID]?.answers;
  await ctx.bunAdd(CLIENT_DIR, [
    workspaceSpec(sharedPackage(ctx.scope)),
    anbaseSpec(SENT_LINKS_PACKAGE),
    anbaseSpec(REVERSE_PROXY_PACKAGE),
  ]);
  await writeUnlessCustomised(
    ctx,
    SENT_LINK_PROXY_PATH,
    sentLinkProxySource({
      scope: ctx.scope,
      apiUrl,
      transport: links.transport,
      binding: answeredApiBinding(workers ?? {}),
      cors: links.cors,
    }),
  );
  await writeUnlessCustomised(
    ctx,
    sentLinkRoutePath(prefix),
    sentLinkRouteSource(links.cors !== null),
  );
  await writeUnlessCustomised(ctx, errorPagePath(prefix), ERROR_PAGE);
  await writeUnlessCustomised(ctx, AUTH_ERROR_NOTICE_PATH, AUTH_ERROR_NOTICE);
  if (!links.magicLinkConfirm) return;
  await writeUnlessCustomised(
    ctx,
    signInLinkPagePath(prefix),
    signInLinkPageSource(ctx.scope),
  );
  await writeUnlessCustomised(
    ctx,
    SIGN_IN_LINK_CONFIRM_PATH,
    SIGN_IN_LINK_CONFIRM,
  );
}

export async function removePublishedLinks(
  ctx: Ctx,
  prefix: string,
): Promise<void> {
  if (!(await ctx.exists(SENT_LINKS_PATH))) return;
  await ctx.bunRemove(CLIENT_DIR, [
    sharedPackage(ctx.scope),
    SENT_LINKS_PACKAGE,
    REVERSE_PROXY_PACKAGE,
  ]);
  await ctx.bunRemove(SHARED_DIR, [SENT_LINKS_PACKAGE]);
  await ctx.deleteFile(sentLinkRoutePath(prefix));
  await ctx.deleteFile(invitationPagePath(prefix));
  await ctx.deleteFile(errorPagePath(prefix));
  await ctx.deleteFile(AUTH_ERROR_NOTICE_PATH);
  await ctx.deleteFile(signInLinkPagePath(prefix));
  await ctx.deleteFile(SIGN_IN_LINK_CONFIRM_PATH);
  await ctx.deleteFile(SENT_LINK_PROXY_PATH);
  await ctx.deleteFile(SENT_LINKS_PATH);
  await removeSentLinksExport(ctx);
}
