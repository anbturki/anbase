import type { Ctx } from "@anbase/scaffold";
import { anbaseSpec } from "../../versions";
import { BACKEND_DIR, BACKEND_ROUTES_DIR, CLIENT_DIR } from "../paths";
import { mountOnRoutesBarrel } from "../routes-barrel";
import { type AnsweredPackage, removeIfUnused } from "../unused-package";
import { MODULE_WARNING_CODE, warn } from "../warnings";
import {
  CIMD_PACKAGE,
  MCP_PACKAGE,
  OAUTH_PROVIDER_PACKAGE,
} from "./better-auth";
import {
  addLockstepPlugins,
  type LockstepPlugin,
} from "./better-auth-lockstep";
import { frameHeadersGap } from "./frame-headers";
import { MCP_AUTH_FILE, MCP_AUTH_SOURCE } from "./mcp-auth-source";
import {
  AUTH_MCP_CLIENTS_FILE,
  authMcpClientsSource,
} from "./mcp-oauth-clients-source";
import { OAUTH_CONSENT } from "./mcp-oauth-consent-source";
import {
  consentPagePath,
  continuePagePath,
  mcpOAuthLinks,
  type ResolvedSentLink,
  serverMetadataRoutePath,
} from "./mcp-oauth-links";
import {
  CONSENT_PAGE,
  continuePageSource,
  FRAME_GUARD,
  FRAME_GUARD_PATH,
  OAUTH_CONSENT_PATH,
  OAUTH_CONTINUE,
  OAUTH_CONTINUE_PATH,
  serverMetadataRouteSource,
} from "./mcp-oauth-pages";
import {
  type McpOAuthPlan,
  usesClientMetadataDocuments,
} from "./mcp-oauth-plan";
import {
  AUTH_MCP_FILE,
  authMcpSource,
  MCP_RESOURCE_URL_ENV,
} from "./mcp-oauth-source";
import {
  MCP_GUARD_FILE,
  MCP_GUARD_SOURCE,
  MCP_RESOURCE_ROUTE_FILE,
  MCP_RESOURCE_ROUTE_SOURCE,
} from "./mcp-resource-source";
import type { SchemaNames } from "./schema-names";
import { AUTH_MOUNT } from "./sent-links";

const LIB = `${BACKEND_DIR}/src/lib`;
export const AUTH_MCP_PATH = `${LIB}/${AUTH_MCP_FILE.file}.ts`;
const AUTH_MCP_CLIENTS_PATH = `${LIB}/${AUTH_MCP_CLIENTS_FILE.file}.ts`;
const MCP_GUARD_PATH = `${LIB}/${MCP_GUARD_FILE.file}.ts`;
export const MCP_AUTH_PATH = `${LIB}/${MCP_AUTH_FILE.file}.ts`;
const MCP_RESOURCE_ROUTE_PATH = `${BACKEND_ROUTES_DIR}/${MCP_RESOURCE_ROUTE_FILE.file}.ts`;
const AUTH_PACKAGE = "@anbase/auth";

type WriteOnce = (ctx: Ctx, path: string, contents: string) => Promise<void>;

export interface McpOAuthWiring {
  readonly plan: McpOAuthPlan;
  readonly prefix: string;
  readonly webUrl: string;
  readonly apiUrl: string;
  readonly names: SchemaNames;
  /** auth.apiKeys is on too: the endpoint check that takes either credential is written. */
  readonly apiKeys: boolean;
  /** Writes a file only while absent or unchanged, as every other auth file. */
  readonly writeOnce: WriteOnce;
  /** The recorded answers turned client metadata documents on before this apply. */
  readonly hadClientMetadataDocuments: boolean;
}

/** `anbase upgrade` renders without uninstalling, so its plan hook removes this once the answer drops it. */
export const CIMD_INSTALL: AnsweredPackage = {
  workspace: BACKEND_DIR,
  name: CIMD_PACKAGE,
  installs: usesClientMetadataDocuments,
};

/** The SENT_LINKS entries MCP OAuth adds, or none while it is off. */
export function mcpOAuthTableLinks(
  plan: McpOAuthPlan | null,
  prefix: string,
): Readonly<Record<string, ResolvedSentLink>> {
  if (plan === null) return {};
  return mcpOAuthLinks(prefix, AUTH_MOUNT, plan.registration);
}

function generatedFiles(prefix: string): readonly string[] {
  return [
    AUTH_MCP_PATH,
    AUTH_MCP_CLIENTS_PATH,
    MCP_GUARD_PATH,
    MCP_AUTH_PATH,
    MCP_RESOURCE_ROUTE_PATH,
    serverMetadataRoutePath(prefix),
    continuePagePath(prefix),
    OAUTH_CONTINUE_PATH,
    consentPagePath(prefix),
    OAUTH_CONSENT_PATH,
    FRAME_GUARD_PATH,
  ];
}

async function mountResourceRoutes(ctx: Ctx): Promise<void> {
  await mountOnRoutesBarrel(ctx, MCP_RESOURCE_ROUTE_FILE);
}

async function writeBackend(ctx: Ctx, wiring: McpOAuthWiring): Promise<void> {
  const { plan, writeOnce } = wiring;
  const source = authMcpSource({
    plan,
    prefix: wiring.prefix,
    scope: ctx.scope,
    webUrl: wiring.webUrl,
    apiUrl: wiring.apiUrl,
    names: wiring.names,
  });
  await writeOnce(ctx, AUTH_MCP_PATH, source);
  await writeOnce(ctx, AUTH_MCP_CLIENTS_PATH, authMcpClientsSource(plan));
  await writeOnce(ctx, MCP_GUARD_PATH, MCP_GUARD_SOURCE);
  if (wiring.apiKeys) await writeOnce(ctx, MCP_AUTH_PATH, MCP_AUTH_SOURCE);
  await writeOnce(ctx, MCP_RESOURCE_ROUTE_PATH, MCP_RESOURCE_ROUTE_SOURCE);
  await mountResourceRoutes(ctx);
}

async function writeClient(ctx: Ctx, wiring: McpOAuthWiring): Promise<void> {
  const { plan, prefix, writeOnce } = wiring;
  await writeOnce(
    ctx,
    serverMetadataRoutePath(prefix),
    serverMetadataRouteSource(plan.cors !== null),
  );
  await writeOnce(ctx, FRAME_GUARD_PATH, FRAME_GUARD);
  await writeOnce(
    ctx,
    continuePagePath(prefix),
    continuePageSource(plan.signInPath),
  );
  await writeOnce(ctx, OAUTH_CONTINUE_PATH, OAUTH_CONTINUE);
  await writeOnce(ctx, consentPagePath(prefix), CONSENT_PAGE);
  await writeOnce(ctx, OAUTH_CONSENT_PATH, OAUTH_CONSENT);
}

function backendPlugins(plan: McpOAuthPlan): LockstepPlugin[] {
  const plugins: LockstepPlugin[] = [MCP_PACKAGE, OAUTH_PROVIDER_PACKAGE];
  if (plan.clientMetadataDocuments) plugins.push(CIMD_PACKAGE);
  return plugins;
}

export async function writeMcpOAuth(
  ctx: Ctx,
  wiring: McpOAuthWiring,
): Promise<void> {
  const auth = [anbaseSpec(AUTH_PACKAGE)];
  await addLockstepPlugins(ctx, [
    {
      workspace: BACKEND_DIR,
      plugins: backendPlugins(wiring.plan),
      with: auth,
    },
    { workspace: CLIENT_DIR, plugins: [OAUTH_PROVIDER_PACKAGE], with: auth },
  ]);
  await writeBackend(ctx, wiring);
  await writeClient(ctx, wiring);
  if (
    wiring.hadClientMetadataDocuments &&
    !wiring.plan.clientMetadataDocuments
  ) {
    await removeIfUnused(ctx, BACKEND_DIR, CIMD_PACKAGE);
  }
  await ctx.addEnv({
    [MCP_RESOURCE_URL_ENV]: {
      description:
        "The MCP endpoint's public URL, exactly as users add it to their MCP client: the resource its access tokens are issued for",
      value: `${wiring.apiUrl}${wiring.plan.resourcePath}`,
    },
  });
  const gap = await frameHeadersGap(ctx, `${wiring.prefix}/oauth/:path*`);
  if (gap === null) return;
  warn(
    ctx,
    gap.code,
    `auth: the consent pages refuse a framed load in the page only; ${gap.reason}.`,
    gap.hint,
  );
}

export async function removeMcpOAuth(ctx: Ctx, prefix: string): Promise<void> {
  if (!(await ctx.exists(AUTH_MCP_PATH))) return;
  await ctx.bunRemove(BACKEND_DIR, [
    MCP_PACKAGE,
    OAUTH_PROVIDER_PACKAGE,
    CIMD_PACKAGE,
  ]);
  await ctx.bunRemove(CLIENT_DIR, [OAUTH_PROVIDER_PACKAGE, AUTH_PACKAGE]);
  for (const path of generatedFiles(prefix)) await ctx.deleteFile(path);
  await ctx.removeEnv([MCP_RESOURCE_URL_ENV]);
  warn(
    ctx,
    MODULE_WARNING_CODE.DATA_KEPT,
    "auth: removed MCP OAuth; its clients, tokens and consents stay in the database until a migration drops their tables, and the routes barrel still imports mcp-resource until you remove that line.",
  );
}
