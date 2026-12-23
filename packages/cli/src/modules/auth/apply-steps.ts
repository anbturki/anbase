import type { Ctx } from "@anbase/scaffold";
import { anbaseSpec } from "../../versions";
import { externalSpecs, modulePackages } from "../external-packages";
import {
  BACKEND_DIR,
  BACKEND_ROUTES_DIR,
  BETTER_AUTH_URL_ENV,
  CLIENT_DIR,
  dbPackage,
  workspaceSpec,
} from "../paths";
import { localUrl, projectPorts } from "../ports";
import { mountOnRoutesBarrel } from "../routes-barrel";
import {
  resolveAdmin,
  resolveSentLinkTransport,
  resolveSignUp,
} from "./access-answers";
import { checkAccessAnswers, writeAccessFiles } from "./access-files";
import { resolveApiKeys, resolveOrganizations } from "./answers";
import { authClientSource } from "./auth-client-source";
import { authConfig } from "./auth-config-source";
import {
  sendsInvitations,
  wireAuthEmail,
  writeSignInEmail,
} from "./auth-email-wiring";
import { authPortAdapter } from "./auth-port-source";
import { betterAuthSpec } from "./better-auth";
import {
  AUTH_PORT_PROVIDER,
  AUTH_PORT_PROVIDER_PATH,
  CLIENT_AUTH_CONFIG_PATH,
  clientAuthConfigSource,
} from "./client-config-source";
import { warnIfFramable } from "./client-pages";
import { usesSameOriginApiProxy } from "./client-proxy";
import { warnCodeLengthDrift } from "./code-length-drift";
import {
  type AuthConfigOptions,
  confirmsPublishedLinks,
  type LocalUrls,
  sendsPublishedLinks,
} from "./config-options";
import { limitsEmailSecrets } from "./email-limit";
import { resolveEmailSignIn } from "./email-sign-in";
import {
  AUTH_COOKIE_DOMAIN_ENV,
  BETTER_AUTH_SECRET_ENV,
  GOOGLE_CLIENT_ID_ENV,
  GOOGLE_CLIENT_SECRET_ENV,
} from "./env";
import {
  AUTH_CLIENT_PATH,
  AUTH_CONFIG_PATH,
  AUTH_PORT_PATH,
  AUTH_ROUTE_FILE,
} from "./files";
import { writeMcpOAuth } from "./mcp-oauth";
import { checkMcpOAuth, runsOnWorkers } from "./mcp-oauth-checks";
import { resolveMcpOAuth, usesClientMetadataDocuments } from "./mcp-oauth-plan";
import { AUTH_METHOD, enabledMethods } from "./methods";
import {
  type AuthAnswers,
  checkPrefixClearOfHealthPath,
  publishedPrefix,
  recordedAnswers,
} from "./module-answers";
import {
  addOptionalPackages,
  writeApiKeyFiles,
  writeOrganizationFiles,
} from "./optional-files";
import { resolvePasskey } from "./passkey-answers";
import { finishPasskeys, writePasskeyFiles } from "./passkey-files";
import {
  addWebAppUrlEnv,
  writePublishedLinks,
  writeSentLinksTable,
} from "./published-link-files";
import { authRoutesSource } from "./routes-source";
import { resolveAuthSchemaNames } from "./schema-names-plan";
import { retireFilesFor } from "./schema-sync";
import type { SecurityPlan } from "./security";
import { resolveSecurity } from "./security";
import {
  AUTH_SECURITY_FILE,
  authSecuritySource,
  BACKGROUND_PACKAGE,
} from "./security-source";
import type { SentLinksOptions } from "./sent-links";
import {
  resolveSignInRevocation,
  type SignInRevocation,
  writeSignInSecrets,
} from "./sign-in-secrets";
import { writeUnlessCustomised } from "./write-once";

export const AUTH_SCHEMA_EXTERNAL_PACKAGES = modulePackages(["zod"]);

// Its default page classes live in its dist, so Tailwind must scan it.
export const AUTH_UI_PACKAGE = "@anbase/auth-ui";

export const AUTH_ROUTES_PATH = `${BACKEND_ROUTES_DIR}/${AUTH_ROUTE_FILE.file}.ts`;

export const AUTH_SECURITY_PATH = `${BACKEND_DIR}/src/lib/${AUTH_SECURITY_FILE.file}.ts`;

/** Everything one apply renders from, resolved and checked before anything is written. */
export interface AuthPlan {
  readonly options: AuthConfigOptions;
  readonly security: SecurityPlan;
  readonly prefix: string;
}

export async function resolveAuthPlan(
  ctx: Ctx,
  answers: AuthAnswers,
): Promise<AuthPlan> {
  await checkAccessAnswers(ctx, answers);
  const methods = enabledMethods(answers);
  const security = resolveSecurity(answers, methods);
  const prefix = publishedPrefix(answers);
  checkPrefixClearOfHealthPath(ctx, prefix);
  const publishedLinks = usesSameOriginApiProxy(ctx);
  const mcpOAuth = resolveMcpOAuth(answers);
  checkMcpOAuth(mcpOAuth, {
    proxied: publishedLinks,
    cookieSameSite: security.cookieSameSite,
    workers: runsOnWorkers(ctx.manifest),
  });
  const ports = projectPorts(ctx);
  const linked = {
    publishedLinks,
    methods,
    scope: ctx.scope,
    urls: { web: localUrl(ctx, ports.web), api: localUrl(ctx, ports.api) },
    organizations: resolveOrganizations(answers),
    apiKeys: resolveApiKeys(answers, ctx.appName),
    emailSignIn: resolveEmailSignIn(answers, methods),
    names: resolveAuthSchemaNames(answers, ctx.appName),
    mcpOAuth,
    signUp: resolveSignUp(answers),
    admin: resolveAdmin(answers),
    passkey: resolvePasskey(answers, ctx.appName),
  };
  const options: AuthConfigOptions = {
    ...linked,
    signInRevocation: signInRevocationOf(ctx, answers),
    emailLimit: limitsEmailSecrets(answers),
  };
  return { options, security, prefix };
}

/**
 * The revocation for `answers` as the project stands: its default follows the
 * client module's sameOriginApiProxy, so it is resolved again whenever that
 * module is re-applied.
 */
export function signInRevocationOf(
  ctx: Pick<Ctx, "manifest">,
  answers: AuthAnswers,
): SignInRevocation | null {
  const methods = enabledMethods(answers);
  const links = {
    publishedLinks: usesSameOriginApiProxy(ctx),
    methods,
    mcpOAuth: resolveMcpOAuth(answers),
    emailSignIn: resolveEmailSignIn(answers, methods),
  };
  return resolveSignInRevocation(
    answers,
    methods,
    confirmsPublishedLinks(links),
  );
}

export async function installAuthPackages(
  ctx: Ctx,
  options: AuthConfigOptions,
): Promise<void> {
  await ctx.bunAdd(BACKEND_DIR, [
    workspaceSpec(dbPackage(ctx.scope)),
    anbaseSpec("@anbase/env"),
    betterAuthSpec(),
    ...(await externalSpecs(ctx, BACKEND_DIR, AUTH_SCHEMA_EXTERNAL_PACKAGES)),
  ]);
  await ctx.bunAdd(CLIENT_DIR, [betterAuthSpec(), anbaseSpec(AUTH_UI_PACKAGE)]);
  await addOptionalPackages(ctx, options);
}

async function writeBackendFiles(
  ctx: Ctx,
  plan: AuthPlan,
  answers: AuthAnswers,
): Promise<void> {
  const { options } = plan;
  // Written before the CLI runs: generate introspects this file to decide
  // which tables to emit - including a project's own edits to it.
  await writeUnlessCustomised(ctx, AUTH_CONFIG_PATH, authConfig(options));
  if (plan.security.backgroundTasks) {
    await ctx.bunAdd(BACKEND_DIR, [anbaseSpec(BACKGROUND_PACKAGE)]);
  }
  await writeUnlessCustomised(
    ctx,
    AUTH_SECURITY_PATH,
    authSecuritySource(plan.security, ctx.scope, options.names),
  );
  await writeOrganizationFiles(ctx, options, plan.prefix);
  await writeApiKeyFiles(ctx, options.apiKeys, options.names);
  await writeAccessFiles(ctx, {
    answers,
    organizations: options.organizations,
    writeOnce: writeUnlessCustomised,
  });
  await writePasskeyFiles(ctx, options.passkey, recordedAnswers(ctx));
  await writeSignInEmail(ctx, options.emailSignIn);
  await writeSignInSecrets(ctx, options.signInRevocation);
  await retireFilesFor(ctx, answers);
  await wireAuthEmail(ctx, answers);
  await writeUnlessCustomised(
    ctx,
    AUTH_ROUTES_PATH,
    authRoutesSource(ctx.scope),
  );
}

async function writeClientFiles(
  ctx: Ctx,
  options: AuthConfigOptions,
): Promise<void> {
  await writeUnlessCustomised(ctx, AUTH_CLIENT_PATH, authClientSource(options));
  await writeUnlessCustomised(ctx, AUTH_PORT_PATH, authPortAdapter(options));
  await writeUnlessCustomised(
    ctx,
    CLIENT_AUTH_CONFIG_PATH,
    clientAuthConfigSource(options.emailSignIn.codeLength),
  );
  await writeUnlessCustomised(ctx, AUTH_PORT_PROVIDER_PATH, AUTH_PORT_PROVIDER);
}

export async function writeAuthFiles(
  ctx: Ctx,
  plan: AuthPlan,
  answers: AuthAnswers,
): Promise<void> {
  await writeBackendFiles(ctx, plan, answers);
  await writeClientFiles(ctx, plan.options);
  const { codeLength } = plan.options.emailSignIn;
  await warnCodeLengthDrift(ctx, codeLength, {
    server: authConfig(plan.options),
    client: clientAuthConfigSource(codeLength),
  });
}

export async function mountRoutesBarrel(ctx: Ctx): Promise<void> {
  await mountOnRoutesBarrel(ctx, AUTH_ROUTE_FILE);
}

export async function addAuthEnv(ctx: Ctx, urls: LocalUrls): Promise<void> {
  await ctx.addEnv({
    [BETTER_AUTH_SECRET_ENV]: {
      description: "32+ character random string signing sessions and tokens",
      required: true,
      value: "",
    },
    [BETTER_AUTH_URL_ENV]: {
      description: "Public URL of the backend, used as better-auth's baseURL",
      value: urls.api,
    },
    [AUTH_COOKIE_DOMAIN_ENV]: {
      description:
        "Domain the auth cookies are set on, such as example.com to share them with every subdomain; empty keeps them on the backend's host",
      value: "",
    },
  });
}

async function addGoogleEnv(ctx: Ctx): Promise<void> {
  await ctx.addEnv({
    [GOOGLE_CLIENT_ID_ENV]: {
      description:
        "Google OAuth client ID (console.cloud.google.com). Leave empty to skip Google sign-in.",
      value: "",
    },
    [GOOGLE_CLIENT_SECRET_ENV]: {
      description: `Google OAuth client secret, paired with ${GOOGLE_CLIENT_ID_ENV}.`,
      value: "",
    },
  });
}

async function writeSentLinks(
  ctx: Ctx,
  plan: AuthPlan,
  answers: AuthAnswers,
  links: SentLinksOptions,
): Promise<void> {
  const { options, prefix } = plan;
  if (options.publishedLinks || links.invitation) {
    await addWebAppUrlEnv(ctx, options.urls.web);
  }
  if (sendsPublishedLinks(options) || links.invitation) {
    await writeSentLinksTable(ctx, prefix, links, options.mcpOAuth);
  }
  if (!sendsPublishedLinks(options)) return;
  await writePublishedLinks(ctx, prefix, options.urls.api, {
    ...links,
    transport: resolveSentLinkTransport(answers, ctx),
    cors: options.mcpOAuth?.cors ?? null,
  });
}

/** Passkeys, Google, sent links and MCP OAuth: the parts that follow the answers. */
export async function writeOptionalParts(
  ctx: Ctx,
  plan: AuthPlan,
  answers: AuthAnswers,
): Promise<void> {
  const { options, prefix } = plan;
  await finishPasskeys(ctx, options.passkey, options.methods);
  if (options.methods.has(AUTH_METHOD.google)) await addGoogleEnv(ctx);
  const links: SentLinksOptions = {
    invitation: sendsInvitations(options.organizations),
    magicLinkConfirm: confirmsPublishedLinks(options),
  };
  await writeSentLinks(ctx, plan, answers, links);
  if (options.mcpOAuth !== null) {
    await writeMcpOAuth(ctx, {
      plan: options.mcpOAuth,
      prefix,
      webUrl: options.urls.web,
      apiUrl: options.urls.api,
      names: options.names,
      apiKeys: options.apiKeys !== null,
      writeOnce: writeUnlessCustomised,
      hadClientMetadataDocuments: usesClientMetadataDocuments(
        recordedAnswers(ctx),
      ),
    });
  }
  await warnIfFramable(ctx, {
    confirmPage: links.magicLinkConfirm,
    cookieSameSite: plan.security.cookieSameSite,
    prefix,
  });
}
