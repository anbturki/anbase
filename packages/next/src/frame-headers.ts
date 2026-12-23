import type { SecurityHeader } from "./security-headers";

export const FRAME_ANCESTOR = {
  none: "'none'",
  self: "'self'",
} as const;

export const FRAME_HEADER = {
  contentSecurityPolicy: "Content-Security-Policy",
  xFrameOptions: "X-Frame-Options",
} as const;

export const X_FRAME_OPTIONS = {
  deny: "DENY",
  sameOrigin: "SAMEORIGIN",
} as const;

export const FRAMING_DEFAULTS = {
  sources: ["/:path*"],
  ancestors: [FRAME_ANCESTOR.none],
} as const;

export const FRAMING_ERROR_CODE = {
  invalidSource: "FRAMING_INVALID_SOURCE",
  invalidAncestor: "FRAMING_INVALID_ANCESTOR",
  noneNotAlone: "FRAMING_NONE_NOT_ALONE",
  emptyAncestors: "FRAMING_EMPTY_ANCESTORS",
  invalidHeader: "FRAMING_INVALID_HEADER",
} as const;
export type FramingErrorCode =
  (typeof FRAMING_ERROR_CODE)[keyof typeof FRAMING_ERROR_CODE];
export const FRAMING_ERROR_CODES: readonly FramingErrorCode[] =
  Object.values(FRAMING_ERROR_CODE);

export class FramingConfigError extends Error {
  readonly code: FramingErrorCode;

  constructor(code: FramingErrorCode, message: string) {
    super(message);
    this.name = "FramingConfigError";
    this.code = code;
  }
}

/** One Next.js `headers()` entry, as the preset writes it. */
export interface HeaderRule {
  source: string;
  headers: SecurityHeader[];
}

export interface FramingRule {
  readonly source: string;
  readonly ancestors: readonly string[];
}

export type FramingHeaderBuilder = (
  ancestors: readonly string[],
) => SecurityHeader[];

export interface FramingSettings {
  /** Paths the default `ancestors` apply to (Next.js `source` patterns). */
  readonly sources?: readonly string[];
  /** `frame-ancestors` sources: `'none'`, `'self'`, a scheme or a host. */
  readonly ancestors?: readonly string[];
  /** Per-path ancestors, sent after the defaults so they win on overlap. */
  readonly rules?: readonly FramingRule[];
  /** Replaces how a list of ancestors becomes response headers. */
  readonly headers?: FramingHeaderBuilder;
}

export type FramingOptions = false | FramingSettings;

// A source token is one CSP source expression: no whitespace, separators or
// quotes beyond the keyword forms, so nothing can end the header value early.
const ANCESTOR_SOURCE = /^[A-Za-z0-9*.:/\-[\]]+$/;
const KEYWORD_ANCESTORS: readonly string[] = Object.values(FRAME_ANCESTOR);
const PATH_ROOT = "/";
const SOURCE_PATH = /^\/[^\s]*$/;
// RFC 9110 section 5.6.2 token; a value carries no CR, LF or NUL, so a
// builder cannot split the response.
const HEADER_NAME = /^[!#$%&'*+.^_`|~0-9A-Za-z-]+$/;
const UNSAFE_VALUE = /[\r\n\0]/;

function checkAncestors(ancestors: readonly string[]): void {
  if (!ancestors.length) {
    throw new FramingConfigError(
      FRAMING_ERROR_CODE.emptyAncestors,
      `framing ancestors is empty; pass ["${FRAME_ANCESTOR.none}"] to deny every frame, or framing: false to send nothing.`,
    );
  }
  for (const ancestor of ancestors) {
    const valid =
      KEYWORD_ANCESTORS.includes(ancestor) || ANCESTOR_SOURCE.test(ancestor);
    if (!valid) {
      throw new FramingConfigError(
        FRAMING_ERROR_CODE.invalidAncestor,
        `framing ancestor "${ancestor}" is not a CSP source: use ${KEYWORD_ANCESTORS.join(", ")}, a scheme such as https: or a host such as https://partner.example.`,
      );
    }
  }
  const noneMixed =
    ancestors.includes(FRAME_ANCESTOR.none) && ancestors.length > 1;
  if (noneMixed) {
    throw new FramingConfigError(
      FRAMING_ERROR_CODE.noneNotAlone,
      `framing ancestor ${FRAME_ANCESTOR.none} must be the only entry; browsers ignore it next to other sources.`,
    );
  }
}

function checkSource(source: string): void {
  if (!SOURCE_PATH.test(source)) {
    throw new FramingConfigError(
      FRAMING_ERROR_CODE.invalidSource,
      `framing source "${source}" must be a path starting with "${PATH_ROOT}" with no whitespace, such as ${FRAMING_DEFAULTS.sources[0]}.`,
    );
  }
}

// X-Frame-Options has no allow-list value (ALLOW-FROM is obsolete, and a
// browser that sees it drops the header), so it is sent only for the two
// lists it can express; frame-ancestors governs where both are understood.
function xFrameOptionsFor(ancestors: readonly string[]): string | undefined {
  if (ancestors.length !== 1) return undefined;
  if (ancestors[0] === FRAME_ANCESTOR.none) return X_FRAME_OPTIONS.deny;
  if (ancestors[0] === FRAME_ANCESTOR.self) return X_FRAME_OPTIONS.sameOrigin;
  return undefined;
}

export function framingHeaders(ancestors: readonly string[]): SecurityHeader[] {
  const headers: SecurityHeader[] = [
    {
      key: FRAME_HEADER.contentSecurityPolicy,
      value: `frame-ancestors ${ancestors.join(" ")}`,
    },
  ];
  const xFrameOptions = xFrameOptionsFor(ancestors);
  if (xFrameOptions !== undefined) {
    headers.push({ key: FRAME_HEADER.xFrameOptions, value: xFrameOptions });
  }
  return headers;
}

function checkHeaders(headers: readonly SecurityHeader[]): SecurityHeader[] {
  for (const { key, value } of headers) {
    if (!HEADER_NAME.test(key) || UNSAFE_VALUE.test(value)) {
      throw new FramingConfigError(
        FRAMING_ERROR_CODE.invalidHeader,
        `framing headers built "${key}", which is not a header name, or a value with a line break.`,
      );
    }
  }
  return [...headers];
}

/** The `headers()` entries that deny or limit framing, defaults first. */
export function framingRules(settings: FramingSettings = {}): HeaderRule[] {
  const ancestors = settings.ancestors ?? FRAMING_DEFAULTS.ancestors;
  const sources = settings.sources ?? FRAMING_DEFAULTS.sources;
  const build = settings.headers ?? framingHeaders;
  const rules: FramingRule[] = [
    ...sources.map((source) => ({ source, ancestors })),
    ...(settings.rules ?? []),
  ];
  return rules.map((rule) => {
    checkSource(rule.source);
    checkAncestors(rule.ancestors);
    return {
      source: rule.source,
      headers: checkHeaders(build(rule.ancestors)),
    };
  });
}
