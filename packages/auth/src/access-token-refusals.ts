import { BEARER_ERROR, type BearerError } from "./bearer-challenge";

export const ACCESS_TOKEN_REFUSALS = [
  "missing",
  "invalid",
  "expired",
  "not_yet_valid",
  "wrong_issuer",
  "wrong_audience",
  "sender_constrained",
  "insufficient_scope",
] as const;
export type AccessTokenRefusal = (typeof ACCESS_TOKEN_REFUSALS)[number];
export const ACCESS_TOKEN_REFUSAL = {
  missing: "missing",
  invalid: "invalid",
  expired: "expired",
  not_yet_valid: "not_yet_valid",
  wrong_issuer: "wrong_issuer",
  wrong_audience: "wrong_audience",
  sender_constrained: "sender_constrained",
  insufficient_scope: "insufficient_scope",
} as const satisfies Record<AccessTokenRefusal, AccessTokenRefusal>;

const UNAUTHORIZED = 401;
const FORBIDDEN = 403;

export interface RefusalAnswer {
  readonly status: number;
  /** Absent for a request with no token: RFC 6750 section 3.1 says to send no error code then. */
  readonly error?: BearerError;
}

/** RFC 6750 section 3.1: a bad or expired token is 401 invalid_token, a missing scope 403. */
export const REFUSAL_ANSWERS: Readonly<
  Record<AccessTokenRefusal, RefusalAnswer>
> = {
  missing: { status: UNAUTHORIZED },
  invalid: { status: UNAUTHORIZED, error: BEARER_ERROR.invalid_token },
  expired: { status: UNAUTHORIZED, error: BEARER_ERROR.invalid_token },
  not_yet_valid: { status: UNAUTHORIZED, error: BEARER_ERROR.invalid_token },
  wrong_issuer: { status: UNAUTHORIZED, error: BEARER_ERROR.invalid_token },
  wrong_audience: { status: UNAUTHORIZED, error: BEARER_ERROR.invalid_token },
  sender_constrained: {
    status: UNAUTHORIZED,
    error: BEARER_ERROR.invalid_token,
  },
  insufficient_scope: {
    status: FORBIDDEN,
    error: BEARER_ERROR.insufficient_scope,
  },
};

export type RefusalDescriptions = Readonly<
  Partial<Record<AccessTokenRefusal, string>>
>;

/**
 * The `error_description` sent with each refusal. None names a claim value
 * or says which key signed the token; `missing` sends none, since the client
 * has not tried yet.
 */
export const DEFAULT_REFUSAL_DESCRIPTIONS = {
  invalid: "The access token is not valid.",
  expired: "The access token has expired.",
  not_yet_valid: "The access token is not valid yet.",
  wrong_issuer: "The access token was issued by another authorization server.",
  wrong_audience: "The access token was not issued for this resource.",
  sender_constrained:
    "The access token is bound to a key and cannot be used as a bearer token.",
  insufficient_scope: "The access token lacks a scope this request needs.",
} as const satisfies RefusalDescriptions;
