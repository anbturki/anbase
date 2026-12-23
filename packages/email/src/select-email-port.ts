import type { Logger } from "@anbase/logger";
import {
  type CloudflareEmailConfig,
  cloudflareEmailAdapter,
} from "./adapters/cloudflare";
import {
  type CloudflareBindingEmailConfig,
  cloudflareBindingEmailAdapter,
} from "./adapters/cloudflare-binding";
import { loggingEmailAdapter } from "./adapters/logging";
import type { EmailPort } from "./email-port";
import { extendEmailPort } from "./extend-email-port";
import type { EmailExtensions } from "./extension-points";

export const EMAIL_PROVIDERS = [
  "cloudflare",
  "cloudflare-binding",
  "logging",
] as const;

export type EmailProvider = (typeof EMAIL_PROVIDERS)[number];

export type EmailConfig =
  | { provider: "cloudflare"; config: CloudflareEmailConfig }
  | { provider: "cloudflare-binding"; config: CloudflareBindingEmailConfig }
  | { provider: "logging" };

function adapterFor(config: EmailConfig, logger: Logger): EmailPort {
  switch (config.provider) {
    case "cloudflare":
      return cloudflareEmailAdapter(config.config);
    case "cloudflare-binding":
      return cloudflareBindingEmailAdapter(config.config);
    case "logging":
      return loggingEmailAdapter(logger);
  }
}

/** The configured adapter, with `extensions` around `send` when given. */
export function createEmailPort(
  config: EmailConfig,
  logger: Logger,
  extensions?: EmailExtensions,
): EmailPort {
  const port = adapterFor(config, logger);
  if (extensions === undefined) return port;
  return extendEmailPort(port, extensions, { provider: config.provider });
}
