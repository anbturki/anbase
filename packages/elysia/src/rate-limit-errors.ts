import { RateLimitedError } from "@anbase/errors";

/**
 * What a guard throws when it denies a request. A port rather than a fixed
 * class: a consumer whose edge matches its own error base class would
 * otherwise see an `@anbase/errors` instance miss every branch and answer 500
 * instead of 429, and adopting this package's taxonomy to fix one status
 * would change every error that service emits.
 */
export interface RateLimitErrorPort {
  rejected(retryAfterMs: number): Error;
}

export const anbaseRateLimitErrors: RateLimitErrorPort = {
  rejected: (retryAfterMs) => new RateLimitedError(retryAfterMs),
};
