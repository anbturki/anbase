import { requireNonEmpty } from "../config-checks";
import type {
  EmailAddress,
  EmailPort,
  SendEmailInput,
  SendEmailResult,
} from "../email-port";
import { EmailBindingSendError } from "../errors";
import { checkHeaderValues } from "../message-checks";

/** The binding's own address shape: `email`, where the port says `address`. */
export interface SendEmailBindingAddress {
  email: string;
  name: string;
}

/**
 * The structured message `send_email` bindings take (`EmailMessageBuilder`
 * in @cloudflare/workers-types), limited to the fields this adapter sets.
 */
export interface SendEmailBindingMessage {
  from: string | SendEmailBindingAddress;
  to: string;
  subject: string;
  html: string;
  text?: string;
  replyTo?: string;
  headers?: Record<string, string>;
}

/** A Worker's `send_email` binding, typed structurally so no Workers types are needed. */
export interface SendEmailBinding {
  send(message: SendEmailBindingMessage): Promise<{ messageId?: string }>;
}

export interface CloudflareBindingEmailConfig {
  binding: SendEmailBinding;
  fromAddress: string;
  fromName?: string;
}

const ADAPTER = "cloudflareBindingEmailAdapter";

function senderOf(
  config: CloudflareBindingEmailConfig,
  override: EmailAddress | undefined,
): string | SendEmailBindingAddress {
  const address = override ?? {
    address: config.fromAddress,
    name: config.fromName,
  };
  if (address.name === undefined || address.name === "") return address.address;
  return { email: address.address, name: address.name };
}

function codeOf(error: unknown): string | undefined {
  if (typeof error !== "object" || error === null || !("code" in error)) {
    return undefined;
  }
  return typeof error.code === "string" ? error.code : undefined;
}

/**
 * Sends through a Worker's `send_email` binding: no API token, and the
 * binding's `allowed_sender_addresses` pins who may send. The binding's
 * error message can name addresses, so only its `code` is rethrown.
 * `SendEmailInput.timeoutMs` does not apply: `send()` takes no signal
 * (`SendEmail` in @cloudflare/workers-types), so the Worker's own request
 * limits bound it.
 */
export function cloudflareBindingEmailAdapter(
  config: CloudflareBindingEmailConfig,
): EmailPort {
  requireNonEmpty(ADAPTER, { fromAddress: config.fromAddress });

  return {
    async send(input: SendEmailInput): Promise<SendEmailResult> {
      checkHeaderValues(input, config.fromName);
      const message: SendEmailBindingMessage = {
        from: senderOf(config, input.from),
        to: input.to,
        subject: input.subject,
        html: input.html,
        text: input.text,
        replyTo: input.replyTo,
        headers: input.headers,
      };
      try {
        const result = await config.binding.send(message);
        return { messageId: result.messageId ?? null };
      } catch (error) {
        throw new EmailBindingSendError(codeOf(error));
      }
    },
  };
}
