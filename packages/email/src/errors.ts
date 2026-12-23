export class EmailSendError extends Error {
  readonly status: number;

  constructor(status: number) {
    super(`Cloudflare email send failed with status ${status}`);
    this.name = "EmailSendError";
    this.status = status;
  }
}

/**
 * A permanently bounced recipient comes back inside a 200, listed in
 * `permanent_bounces` rather than `delivered` or `queued` - `response.ok` is
 * true either way, so acceptance has to be read from the body. The
 * address stays out of the error: messages end up in logs.
 */
export class EmailRejectedError extends Error {
  constructor() {
    super("Cloudflare did not accept the recipient for delivery");
    this.name = "EmailRejectedError";
  }
}

/** The provider did not answer in time: it may still have accepted the message. */
export class EmailTimeoutError extends Error {
  readonly timeoutMs: number;

  constructor(timeoutMs: number) {
    super(
      `Email send got no answer within ${timeoutMs} ms; the provider may still deliver it`,
    );
    this.name = "EmailTimeoutError";
    this.timeoutMs = timeoutMs;
  }
}

/**
 * Only the binding's error code is kept: its message can name the
 * addresses involved.
 */
export class EmailBindingSendError extends Error {
  readonly code: string | undefined;

  constructor(code: string | undefined) {
    super(
      `Cloudflare send_email binding failed with code ${code ?? "unknown"}`,
    );
    this.name = "EmailBindingSendError";
    this.code = code;
  }
}

export class InvalidEmailConfigError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "InvalidEmailConfigError";
  }
}

/** A button link that is not an absolute URL on an allowed scheme, such as `javascript:`. */
export class InvalidEmailLinkError extends Error {
  constructor(label: string) {
    super(
      `The email button "${label}" links to an address that is not allowed`,
    );
    this.name = "InvalidEmailLinkError";
  }
}

/** A message the adapter refused before sending: nothing went out. */
export class InvalidEmailMessageError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "InvalidEmailMessageError";
  }
}
