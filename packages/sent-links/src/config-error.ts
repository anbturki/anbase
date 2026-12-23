export const SENT_LINK_CONFIG_ERROR_CODE = {
  corsUnknownLink: "CORS_UNKNOWN_LINK",
  corsPageLink: "CORS_PAGE_LINK",
  corsAnyOriginNotAlone: "CORS_ANY_ORIGIN_NOT_ALONE",
  corsInvalidOrigin: "CORS_INVALID_ORIGIN",
  corsInvalidHeader: "CORS_INVALID_HEADER",
  corsInvalidMaxAge: "CORS_INVALID_MAX_AGE",
  invalidUnmappedRedirects: "INVALID_UNMAPPED_REDIRECTS",
  invalidMaxFormBytes: "INVALID_MAX_FORM_BYTES",
  reservedRelayedHeader: "RESERVED_RELAYED_HEADER",
  invalidLocationMode: "INVALID_LOCATION_MODE",
  methodForwardedAndProbed: "METHOD_FORWARDED_AND_PROBED",
} as const;

export type SentLinkConfigErrorCode =
  (typeof SENT_LINK_CONFIG_ERROR_CODE)[keyof typeof SENT_LINK_CONFIG_ERROR_CODE];

export const SENT_LINK_CONFIG_ERROR_CODES: readonly SentLinkConfigErrorCode[] =
  Object.values(SENT_LINK_CONFIG_ERROR_CODE);

/** A forwarder option refused at creation; branch on `code`, never on the message. */
export class SentLinkConfigError extends Error {
  readonly code: SentLinkConfigErrorCode;

  constructor(code: SentLinkConfigErrorCode, message: string) {
    super(message);
    this.name = "SentLinkConfigError";
    this.code = code;
  }
}
