import { requireNonEmpty, requirePositiveInteger } from "../config-checks";
import type {
  EmailAddress,
  EmailPort,
  SendEmailInput,
  SendEmailResult,
} from "../email-port";
import { EmailRejectedError, EmailSendError } from "../errors";
import { fetchWithTimeout } from "../fetch-with-timeout";
import { checkHeaderValues } from "../message-checks";
import { readSendResult, wasAccepted } from "./cloudflare-response";

export interface CloudflareEmailConfig {
  accountId: string;
  apiToken: string;
  fromAddress: string;
  fromName?: string;
  /** Aborts a send the API has not answered in time (default: `CLOUDFLARE_EMAIL_DEFAULTS.timeoutMs`). */
  timeoutMs?: number;
  /** The Cloudflare API root the send path is appended to (default: `CLOUDFLARE_EMAIL_DEFAULTS.apiBaseUrl`). */
  apiBaseUrl?: string;
}

export const CLOUDFLARE_EMAIL_DEFAULTS = {
  timeoutMs: 10_000,
  apiBaseUrl: "https://api.cloudflare.com/client/v4",
} as const;

const ADAPTER = "cloudflareEmailAdapter";

// snake_case on the wire is Cloudflare's REST spelling, and only REST's: the
// Workers binding takes the same field as `replyTo`. The port stays camelCase
// so no other adapter inherits this.
interface CloudflareEmailRequestBody {
  from: EmailAddress;
  to: string;
  subject: string;
  html: string;
  text?: string;
  reply_to?: string;
  headers?: Record<string, string>;
}

function senderOf(
  config: CloudflareEmailConfig,
  override: EmailAddress | undefined,
): EmailAddress {
  if (override) {
    return override;
  }
  return { address: config.fromAddress, name: config.fromName };
}

function sendUrl(config: CloudflareEmailConfig): string {
  const base = config.apiBaseUrl ?? CLOUDFLARE_EMAIL_DEFAULTS.apiBaseUrl;
  const account = encodeURIComponent(config.accountId);
  return `${base}/accounts/${account}/email/sending/send`;
}

/**
 * Cloudflare's own error response can echo the rejected request - including
 * the bearer token - back into the body, so only the HTTP status is ever
 * thrown or logged here, never `response.text()`.
 */
export function cloudflareEmailAdapter(
  config: CloudflareEmailConfig,
): EmailPort {
  requireNonEmpty(ADAPTER, {
    accountId: config.accountId,
    apiToken: config.apiToken,
    fromAddress: config.fromAddress,
  });
  const timeoutMs = requirePositiveInteger(
    ADAPTER,
    "timeoutMs",
    config.timeoutMs ?? CLOUDFLARE_EMAIL_DEFAULTS.timeoutMs,
    "milliseconds",
  );
  const url = sendUrl(config);

  return {
    async send(input: SendEmailInput): Promise<SendEmailResult> {
      checkHeaderValues(input, config.fromName);
      const sendTimeoutMs =
        input.timeoutMs === undefined
          ? timeoutMs
          : requirePositiveInteger(
              ADAPTER,
              "timeoutMs",
              input.timeoutMs,
              "milliseconds",
            );
      const body: CloudflareEmailRequestBody = {
        from: senderOf(config, input.from),
        to: input.to,
        subject: input.subject,
        html: input.html,
        text: input.text,
        reply_to: input.replyTo,
        headers: input.headers,
      };

      const response = await fetchWithTimeout(url, sendTimeoutMs, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${config.apiToken}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify(body),
      });

      if (!response.ok) {
        throw new EmailSendError(response.status);
      }

      const result = await readSendResult(response);

      // An unreadable body is not evidence of failure - failing closed on a
      // changed response envelope would turn a schema drift into an outage.
      if (!result) {
        return { messageId: null };
      }

      if (!wasAccepted(result, input.to)) {
        throw new EmailRejectedError();
      }

      return { messageId: result.message_id ?? null };
    },
  };
}
