import { sharedConfigSpecifier } from "../paths";
import { EMAIL_PROVIDER } from "./env";

export const RUN_WITH_EMAIL_BINDING = "runWithEmailBinding";

const LOGGING_BRANCH = `  z.object({ EMAIL_PROVIDER: z.literal("${EMAIL_PROVIDER.logging}").default("${EMAIL_PROVIDER.logging}") }),
  z.object({
    EMAIL_PROVIDER: z.literal("${EMAIL_PROVIDER.cloudflare}"),
    ...sender,
    CLOUDFLARE_ACCOUNT_ID: required,
    CLOUDFLARE_EMAIL_API_TOKEN: required,
    EMAIL_TIMEOUT_MS: blankAsUnset(z.coerce.number().int().positive()),
  }),`;

const BINDING_BRANCH = `
  z.object({ EMAIL_PROVIDER: z.literal("${EMAIL_PROVIDER.cloudflareBinding}"), ...sender }),`;

// Each provider's settings are required only when it is the one chosen, so a
// half-configured provider fails at startup rather than on the first send.
function schemaDeclarations(branches: string): string {
  return `const required = z.string().trim().min(1);

const sender = {
  EMAIL_FROM_ADDRESS: required,
  EMAIL_FROM_NAME: blankAsUnset(z.string()),
};

const envSchema = z.discriminatedUnion("EMAIL_PROVIDER", [
${branches}
]);`;
}

function schema(branches: string): string {
  return `${schemaDeclarations(branches)}

const env = loadEnv(envSchema);`;
}

const CLOUDFLARE_CASES = `    case "${EMAIL_PROVIDER.logging}":
      return { provider: env.EMAIL_PROVIDER };
    case "${EMAIL_PROVIDER.cloudflare}":
      return {
        provider: env.EMAIL_PROVIDER,
        config: {
          accountId: env.CLOUDFLARE_ACCOUNT_ID,
          apiToken: env.CLOUDFLARE_EMAIL_API_TOKEN,
          fromAddress: env.EMAIL_FROM_ADDRESS,
          fromName: env.EMAIL_FROM_NAME,
          timeoutMs: env.EMAIL_TIMEOUT_MS,
        },
      };`;

const BINDING_CASE = `    case "${EMAIL_PROVIDER.cloudflareBinding}":
      if (binding === undefined) {
        throw new Error(
          "EMAIL_PROVIDER=${EMAIL_PROVIDER.cloudflareBinding} sends only inside a backend Worker request; use ${EMAIL_PROVIDER.cloudflare} or ${EMAIL_PROVIDER.logging} here.",
        );
      }
      return {
        provider: env.EMAIL_PROVIDER,
        config: {
          binding,
          fromAddress: env.EMAIL_FROM_ADDRESS,
          fromName: env.EMAIL_FROM_NAME,
        },
      };`;

const LOGGER = `const logger = createLogger({ name: "email", level: config.log.level });`;

// The provider is resolved here, once, from the project's own environment:
// @anbase/email never reads process.env itself.
export function emailClient(scope: string): string {
  return `import { createEmailPort, type EmailConfig } from "@anbase/email";
import { blankAsUnset, loadEnv } from "@anbase/env";
import { createLogger } from "@anbase/logger";
import { config } from "${sharedConfigSpecifier(scope)}";
import { z } from "zod";

${schema(LOGGING_BRANCH)}

function emailConfig(): EmailConfig {
  switch (env.EMAIL_PROVIDER) {
${CLOUDFLARE_CASES}
  }
}

${LOGGER}

export const email = createEmailPort(emailConfig(), logger);
`;
}

// A send_email binding exists only inside a Worker request, so with
// cloudflare-binding each request scopes its own port; the Bun entry, which
// has no binding, refuses that provider at startup.
export function workerEmailClient(scope: string): string {
  return `import { createEmailPort, type EmailConfig, type SendEmailBinding } from "@anbase/email";
import { createRequestScopedEmailPort } from "@anbase/email/request-scope";
import { blankAsUnset, loadEnv } from "@anbase/env";
import { createLogger } from "@anbase/logger";
import { config } from "${sharedConfigSpecifier(scope)}";
import { z } from "zod";

${schema(`${LOGGING_BRANCH}${BINDING_BRANCH}`)}

function emailConfig(binding: SendEmailBinding | undefined): EmailConfig {
  switch (env.EMAIL_PROVIDER) {
${CLOUDFLARE_CASES}
${BINDING_CASE}
  }
}

${LOGGER}

const scoped = createRequestScopedEmailPort({
  fallback: () => createEmailPort(emailConfig(undefined), logger),
});

export const email = scoped.port;

if (typeof Bun !== "undefined") emailConfig(undefined);

/** Runs \`fn\` with the Worker request's send_email binding when EMAIL_PROVIDER selects it. */
export function ${RUN_WITH_EMAIL_BINDING}<T>(fn: () => T, binding: SendEmailBinding): T {
  if (env.EMAIL_PROVIDER !== "${EMAIL_PROVIDER.cloudflareBinding}") return fn();
  return scoped.runWithPort(createEmailPort(emailConfig(binding), logger), fn);
}
`;
}

export interface EmailClientExtension {
  readonly file: string;
  readonly exported: string;
}

const PROVIDER_SCHEMA = `const providerSchema = z.object({ EMAIL_PROVIDER: z.string().trim().optional() });`;

function extensionImports(
  extension: EmailClientExtension,
  scope: string,
): string {
  return `import { blankAsUnset, loadEnv } from "@anbase/env";
import { createLogger } from "@anbase/logger";
import { config } from "${sharedConfigSpecifier(scope)}";
import { z } from "zod";
import { ${extension.exported} } from "./${extension.file}";`;
}

// An EMAIL_PROVIDER the extension file's adapters name selects that adapter;
// any other value is parsed against the built-in providers, as before.
export function extendedEmailClient(
  scope: string,
  extension: EmailClientExtension,
): string {
  const app = extension.exported;
  return `import {
  createEmailPort,
  type EmailConfig,
  type EmailPort,
  extendEmailPort,
  projectEmailAdapter,
} from "@anbase/email";
${extensionImports(extension, scope)}

${schemaDeclarations(LOGGING_BRANCH)}

${PROVIDER_SCHEMA}

function emailConfig(env: z.infer<typeof envSchema>): EmailConfig {
  switch (env.EMAIL_PROVIDER) {
${CLOUDFLARE_CASES}
  }
}

${LOGGER}

function emailPort(): EmailPort {
  const provider = loadEnv(providerSchema).EMAIL_PROVIDER ?? null;
  const adapter = projectEmailAdapter(${app}.adapters, provider);
  if (adapter !== undefined) return extendEmailPort(adapter(logger), ${app}, { provider });
  return createEmailPort(emailConfig(loadEnv(envSchema)), logger, ${app});
}

export const email = emailPort();
`;
}

export function extendedWorkerEmailClient(
  scope: string,
  extension: EmailClientExtension,
): string {
  const app = extension.exported;
  return `import {
  createEmailPort,
  type EmailConfig,
  type EmailPort,
  extendEmailPort,
  projectEmailAdapter,
  type SendEmailBinding,
} from "@anbase/email";
import { createRequestScopedEmailPort } from "@anbase/email/request-scope";
${extensionImports(extension, scope)}

${schemaDeclarations(`${LOGGING_BRANCH}${BINDING_BRANCH}`)}

type EmailEnv = z.infer<typeof envSchema>;

${PROVIDER_SCHEMA}

function emailConfig(env: EmailEnv, binding: SendEmailBinding | undefined): EmailConfig {
  switch (env.EMAIL_PROVIDER) {
${CLOUDFLARE_CASES}
${BINDING_CASE}
  }
}

${LOGGER}

const provider = loadEnv(providerSchema).EMAIL_PROVIDER ?? null;
const adapter = projectEmailAdapter(${app}.adapters, provider);
const env = adapter === undefined ? loadEnv(envSchema) : undefined;

function builtInPort(builtIn: EmailEnv, binding: SendEmailBinding | undefined): EmailPort {
  return createEmailPort(emailConfig(builtIn, binding), logger, ${app});
}

function fallbackPort(): EmailPort {
  if (adapter !== undefined) return extendEmailPort(adapter(logger), ${app}, { provider });
  return builtInPort(loadEnv(envSchema), undefined);
}

const scoped = createRequestScopedEmailPort({ fallback: fallbackPort });

export const email = scoped.port;

if (typeof Bun !== "undefined" && env !== undefined) emailConfig(env, undefined);

/** Runs \`fn\` with the Worker request's send_email binding when EMAIL_PROVIDER selects it. */
export function ${RUN_WITH_EMAIL_BINDING}<T>(fn: () => T, binding: SendEmailBinding): T {
  if (env?.EMAIL_PROVIDER !== "${EMAIL_PROVIDER.cloudflareBinding}") return fn();
  return scoped.runWithPort(builtInPort(env, binding), fn);
}
`;
}
