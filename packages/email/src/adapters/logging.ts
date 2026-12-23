import type { Logger } from "@anbase/logger";
import type { EmailPort, SendEmailInput, SendEmailResult } from "../email-port";

export function loggingEmailAdapter(logger: Logger): EmailPort {
  return {
    async send({ to, subject }: SendEmailInput): Promise<SendEmailResult> {
      logger.info({ to, subject }, "email.send (logging adapter, not sent)");
      return { messageId: null };
    },
  };
}
