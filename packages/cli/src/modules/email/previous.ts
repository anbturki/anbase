import { sharedConfigSpecifier } from "../paths";

/** email.ts as module 0.1.0 generated it, so an unedited copy still counts as generated. */
export function emailClientV010(scope: string): string {
  return `import { createEmailPort, type EmailConfig } from "@anbase/email";
import { loadEnv } from "@anbase/env";
import { createLogger } from "@anbase/logger";
import { config } from "${sharedConfigSpecifier(scope)}";
import { z } from "zod";

const env = loadEnv(
  z.object({
    EMAIL_PROVIDER: z.enum(["cloudflare", "logging"]).default("logging"),
    EMAIL_FROM_ADDRESS: z.string().default(""),
    EMAIL_FROM_NAME: z.string().default(""),
    CLOUDFLARE_ACCOUNT_ID: z.string().default(""),
    CLOUDFLARE_EMAIL_API_TOKEN: z.string().default(""),
  }),
);

const logger = createLogger({ name: "email", level: config.log.level });

function emailConfig(): EmailConfig {
  if (env.EMAIL_PROVIDER === "logging") {
    return { provider: "logging" };
  }
  return {
    provider: "cloudflare",
    config: {
      accountId: env.CLOUDFLARE_ACCOUNT_ID,
      apiToken: env.CLOUDFLARE_EMAIL_API_TOKEN,
      fromAddress: env.EMAIL_FROM_ADDRESS,
      fromName: env.EMAIL_FROM_NAME,
    },
  };
}

export const email = createEmailPort(emailConfig(), logger);
`;
}
