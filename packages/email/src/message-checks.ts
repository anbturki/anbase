import type { SendEmailInput } from "./email-port";
import { InvalidEmailMessageError } from "./errors";

// A line break in a value that becomes a header line (Subject, the From
// display name) would start a new header (RFC 5322 section 2.2).
const LINE_BREAK = /[\r\n]/;

/** Refuses a subject or sender name that could add header lines, before anything is sent. */
export function checkHeaderValues(
  input: SendEmailInput,
  defaultFromName: string | undefined,
): void {
  const fields: [string, string | undefined][] = [
    ["subject", input.subject],
    ["from.name", input.from?.name ?? defaultFromName],
  ];
  for (const [name, value] of fields) {
    if (value !== undefined && LINE_BREAK.test(value)) {
      throw new InvalidEmailMessageError(
        `email ${name} must not contain a line break`,
      );
    }
  }
}
