import { dbPackage, sharedConfigSpecifier, WEB_APP_URL_ENV } from "../paths";
import {
  accessPluginSpreads,
  adminImport,
  EXTENSION_IMPORT,
  signUpImport,
} from "./access-wiring";
import { AUTH_API_KEYS_FILE } from "./api-keys";
import { type AuthConfigOptions, sendsPublishedLinks } from "./config-options";
import { disabledPathsField } from "./disabled-paths";
import { emailLimitImport, emailLimitSpread } from "./email-limit";
import {
  type EmailPlugin,
  inlineEmailPlugins,
  publishedLinkFor,
} from "./email-plugins";
import { isCombined } from "./email-sign-in";
import { AUTH_SIGN_IN_EMAIL_FILE } from "./email-sign-in-source";
import { AUTH_CONFIG_FILE } from "./files";
import {
  mcpOAuthConfigImports,
  mcpOAuthDisabledPathSpreads,
  mcpOAuthPluginSpread,
} from "./mcp-oauth-wiring";
import { AUTH_METHOD } from "./methods";
import { AUTH_ORGANIZATION_FILE } from "./organization-files";
import { passkeyConfigImport, passkeyPluginSpread } from "./passkey-wiring";
import { coreModelOptions } from "./schema-names-source";
import { AUTH_SECURITY_FILE } from "./security-source";
import {
  GOOGLE_PROVIDER,
  oauthCallbackInternalPath,
  SENT_LINK_KEYS,
  sentLinksSpecifier,
} from "./sent-links";
import { signInSecretsImport, signInSecretsSpread } from "./sign-in-secrets";
import { includeIf } from "./source";

function envSetup(options: AuthConfigOptions): string {
  const googleFields = includeIf(
    options.methods.has(AUTH_METHOD.google),
    `
    GOOGLE_CLIENT_ID: z.string().default(""),
    GOOGLE_CLIENT_SECRET: z.string().default(""),`,
  );
  const webAppUrlField = includeIf(
    sendsPublishedLinks(options),
    `
    ${WEB_APP_URL_ENV}: z.string().default("${options.urls.web}"),`,
  );
  return `
const env = loadEnv(
  z.object({${googleFields}${webAppUrlField}
  }),
);
`;
}

function googleSetup(options: AuthConfigOptions): string {
  // Unset (the default), better-auth derives the OAuth redirect from its own
  // baseURL - the api's own origin. A provider's redirectURI overrides both
  // the authorize URL and the token exchange (@better-auth/core
  // oauth2/create-authorization-url.mjs, validate-authorization-code.mjs).
  const googleRedirectUri = includeIf(
    options.publishedLinks,
    `
          redirectURI: publishedUrl(
            "${SENT_LINK_KEYS.oauthCallback}",
            "${oauthCallbackInternalPath(GOOGLE_PROVIDER)}",
            env.${WEB_APP_URL_ENV},
          ),`,
  );

  return `
// Only wired once real credentials are set - an empty clientId/clientSecret
// is not a valid provider config.
function socialProviders() {
  return env.GOOGLE_CLIENT_ID && env.GOOGLE_CLIENT_SECRET
    ? {
        google: {
          clientId: env.GOOGLE_CLIENT_ID,
          clientSecret: env.GOOGLE_CLIENT_SECRET,${googleRedirectUri}
        },
      }
    : {};
}
`;
}

// The organization and API key plugins live in their own generated files, so
// turning either on or off never needs this project-owned file rewritten.
function spreadPlugins(options: AuthConfigOptions): string {
  const signInEmail = includeIf(
    isCombined(options.emailSignIn),
    `    ...${AUTH_SIGN_IN_EMAIL_FILE.exported}(${publishedLinkFor(options)}),\n`,
  );
  const organizations = includeIf(
    options.organizations !== null,
    `    ...${AUTH_ORGANIZATION_FILE.exported},\n`,
  );
  const apiKeys = includeIf(
    options.apiKeys !== null,
    `    ...${AUTH_API_KEYS_FILE.exported},\n`,
  );
  const mcpOAuth = mcpOAuthPluginSpread(options.mcpOAuth);
  const passkey = passkeyPluginSpread(options.passkey);
  const access = accessPluginSpreads(options);
  const secrets = signInSecretsSpread(options.signInRevocation);
  const emailLimit = emailLimitSpread(options.emailLimit);
  return `${signInEmail}${secrets}${emailLimit}${organizations}${apiKeys}${mcpOAuth}${passkey}${access}`;
}

function pluginsField(
  plugins: readonly EmailPlugin[],
  options: AuthConfigOptions,
): string {
  const entries =
    plugins.map((plugin) => plugin.serverEntry(options)).join("") +
    spreadPlugins(options);
  return `  plugins: [
${entries}  ],
`;
}

function pluginsImport(plugins: readonly EmailPlugin[]): string {
  if (!plugins.length) return "";
  const names = plugins.map((plugin) => plugin.server).join(", ");
  return `import { ${names} } from "better-auth/plugins";
`;
}

// Combined, the sign-in email file reads the storage constants itself.
function securityImport(
  options: AuthConfigOptions,
  combinedEmail: boolean,
): string {
  const { methods } = options;
  const names: string[] = [AUTH_SECURITY_FILE.exported];
  if (methods.has(AUTH_METHOD.emailLink) && !combinedEmail) {
    names.push(AUTH_SECURITY_FILE.magicLinkStorage);
  }
  if (methods.has(AUTH_METHOD.emailCode) && !combinedEmail) {
    names.push(AUTH_SECURITY_FILE.otpStorage);
  }
  return `import { ${names.join(", ")} } from "./${AUTH_SECURITY_FILE.file}";\n`;
}

/**
 * The drizzle adapter's options. Without `transaction: true` its
 * adapter.transaction runs each write on its own, with no BEGIN or rollback
 * (@better-auth/drizzle-adapter 1.7.6, createAsIsTransaction); the generated
 * client is postgres.js, whose drizzle driver runs real transactions.
 */
export const AUTH_ADAPTER_OPTIONS = {
  provider: "pg",
  transaction: true,
} as const;

const ADAPTER_LINES = `  // Real transactions: every multi-row write commits or rolls back whole.
  database: drizzleAdapter(database.db, {
    provider: "${AUTH_ADAPTER_OPTIONS.provider}",
    transaction: ${AUTH_ADAPTER_OPTIONS.transaction},
  }),
`;

// betterAuth reads BETTER_AUTH_SECRET and BETTER_AUTH_URL from the
// environment itself (better-auth.com/docs/installation), so neither is
// plumbed through here. `database.db`, not `database`: the adapter finds the
// tables on the drizzle instance's own `_.fullSchema`, which the
// { db, queryClient } wrapper does not have.
export function authConfig(options: AuthConfigOptions): string {
  const { scope } = options;
  const google = options.methods.has(AUTH_METHOD.google);
  const plugins = inlineEmailPlugins(options);
  const combinedEmail = isCombined(options.emailSignIn);
  const password = options.methods.has(AUTH_METHOD.password);
  const readsEnv = google || sendsPublishedLinks(options);
  const envImport = includeIf(
    readsEnv,
    `import { loadEnv } from "@anbase/env";\n`,
  );
  const sentLinksImport = includeIf(
    sendsPublishedLinks(options),
    `import { pageUrl, publishedUrl } from "${sentLinksSpecifier(scope)}";\n`,
  );
  const zodImport = includeIf(readsEnv, `import { z } from "zod";\n`);
  const sendEmailImport = includeIf(
    plugins.length > 0,
    `import { sendAuthEmail } from "./auth-email";\n`,
  );
  const apiKeysImport = includeIf(
    options.apiKeys !== null,
    `import { ${AUTH_API_KEYS_FILE.exported} } from "./${AUTH_API_KEYS_FILE.file}";\n`,
  );
  const organizationImport = includeIf(
    options.organizations !== null,
    `import { ${AUTH_ORGANIZATION_FILE.exported} } from "./${AUTH_ORGANIZATION_FILE.file}";\n`,
  );
  const mcpOAuthImport = mcpOAuthConfigImports(options.mcpOAuth);
  const disabled = disabledPathsField(
    options.methods,
    combinedEmail,
    mcpOAuthDisabledPathSpreads(options.mcpOAuth),
  );
  const signInEmailImport = includeIf(
    combinedEmail,
    `import { ${AUTH_SIGN_IN_EMAIL_FILE.exported} } from "./${AUTH_SIGN_IN_EMAIL_FILE.file}";\n`,
  );
  const envBlock = includeIf(readsEnv, envSetup(options));
  const googleBlock = includeIf(google, googleSetup(options));
  const socialField = includeIf(
    google,
    "  socialProviders: socialProviders(),\n",
  );
  // Unset, a failed OAuth callback lands on better-auth's own <baseURL>/error:
  // the api origin, under /api (oauth2/state.mjs, api/routes/callback.mjs).
  const errorField = includeIf(
    sendsPublishedLinks(options),
    `  onAPIError: {
    errorURL: pageUrl("${SENT_LINK_KEYS.errorPage}", env.${WEB_APP_URL_ENV}),
  },
`,
  );

  return `import { database } from "${dbPackage(scope)}";
import { config } from "${sharedConfigSpecifier(scope)}";
${sentLinksImport}${envImport}import { betterAuth } from "better-auth";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
${pluginsImport(plugins)}${zodImport}${adminImport(options)}${apiKeysImport}${sendEmailImport}${emailLimitImport(options.emailLimit)}${EXTENSION_IMPORT}${organizationImport}${passkeyConfigImport(options.passkey)}${securityImport(options, combinedEmail)}${signInEmailImport}${signInSecretsImport(options.signInRevocation)}${signUpImport(options)}${mcpOAuthImport}${envBlock}${googleBlock}
export const ${AUTH_CONFIG_FILE.exported} = betterAuth({
${ADAPTER_LINES}${coreModelOptions(options.names)}  emailAndPassword: { enabled: ${password} },
${disabled}  trustedOrigins: config.cors.origins,
  ...${AUTH_SECURITY_FILE.exported},
${errorField}${socialField}${pluginsField(plugins, options)}});

export type Auth = typeof ${AUTH_CONFIG_FILE.exported};
`;
}
