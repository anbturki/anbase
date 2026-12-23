import type { RateLimiterPort } from "@anbase/rate-limit";
import type { Server } from "bun";
import { Elysia } from "elysia";
import {
  anbaseRateLimitErrors,
  type RateLimitErrorPort,
} from "./rate-limit-errors";
import { seedOf } from "./seed";

export const RATE_LIMIT_SUBJECT_KINDS = ["caller", "key"] as const;

export type RateLimitSubjectKind = (typeof RATE_LIMIT_SUBJECT_KINDS)[number];

const CALLER_KIND = "caller" satisfies RateLimitSubjectKind;
const KEY_KIND = "key" satisfies RateLimitSubjectKind;

export type RateLimitSubject =
  | { by: typeof CALLER_KIND }
  | {
      by: typeof KEY_KIND;
      from: (request: Request) => string | undefined;
    };

export type RateLimitGuardConfig = {
  key: string;
  /**
   * Required, and a closed set, because the thing a route is bucketed on is
   * never safe to default: a route reached only by a first-party service puts
   * every end user in one bucket under `by: "caller"`, which limits the whole
   * product rather than anyone abusing it.
   */
  subject: RateLimitSubject;
};

export type ResolveClientKey = (
  request: Request,
  server: Server<unknown> | null,
  trustedHeaders: readonly string[],
) => string;

export type RateLimitGuardOptions = {
  errors?: RateLimitErrorPort;
  trustedClientHeaders?: readonly string[];
  /**
   * Overrides `defaultClientKey` entirely for the `by: "caller"` path. The
   * package cannot know its consumer's topology: `defaultClientKey` trusts
   * the bound `server`'s socket peer over any header, which is right for a
   * bare Bun server exposed directly to the internet but wrong the moment
   * the process only ever sees a proxy/container/gateway hop - the socket
   * peer is then a constant-ish internal address, not the real visitor, and
   * every caller collapses onto one bucket. Force header-only resolution
   * with `(request, _server, trustedHeaders) => defaultClientKey(request,
   * null, trustedHeaders)`, or supply any other strategy entirely.
   */
  resolveClientKey?: ResolveClientKey;
};

/**
 * Only `cf-connecting-ip`, which Cloudflare writes itself and a client cannot
 * set. `x-forwarded-for` is deliberately absent: Cloudflare *appends* to it and
 * synthesises it from `cf-connecting-ip` when absent, so the only requests that
 * reach it here are ones that never passed an edge - exactly the case where its
 * left-most entry is whatever the caller typed. Per MDN, a security use such as
 * rate limiting "must only use IP addresses added by a trusted proxy"; consuming
 * the left-most entry is what express-rate-limit refuses to start on
 * (ERR_ERL_PERMISSIVE_TRUST_PROXY). A consumer behind a different edge names its
 * own header through `trustedClientHeaders`, which is that trust assertion made
 * deliberately.
 */
export const DEFAULT_TRUSTED_CLIENT_HEADERS = ["cf-connecting-ip"] as const;

const UNKNOWN_CLIENT = "unknown";

/**
 * One fixed bucket for requests the subject cannot attribute. Falling back to
 * the caller would be worse than coarse: with no server bound the caller key
 * comes from a header, so an attacker varying it lands in a fresh bucket every
 * request - nominally limited, effectively unlimited.
 */
const UNATTRIBUTED_SUBJECT = "unattributed";

/**
 * The real TCP peer address wins wherever there is one: unlike any header, the
 * client cannot choose it. Under this package's Cloudflare adapter
 * elysia@1.4.29 never binds a server, so the header path is the only path.
 */
export function defaultClientKey(
  request: Request,
  server: Server<unknown> | null,
  trustedHeaders: readonly string[] = DEFAULT_TRUSTED_CLIENT_HEADERS,
): string {
  const socketAddress = server?.requestIP(request)?.address;
  if (socketAddress) return socketAddress;

  for (const header of trustedHeaders) {
    const first = request.headers.get(header)?.split(",")[0]?.trim();
    if (first !== undefined && first !== "") return first;
  }
  return UNKNOWN_CLIENT;
}

function subjectOf(
  config: RateLimitGuardConfig,
  request: Request,
  server: Server<unknown> | null,
  trustedHeaders: readonly string[],
  resolveClientKey: ResolveClientKey,
): string {
  if (config.subject.by === CALLER_KIND) {
    return resolveClientKey(request, server, trustedHeaders);
  }
  // Blank counts as unattributable, not as its own subject: an extractor
  // returning "" or drifting whitespace would otherwise mint a bucket per
  // variant and slip past the shared fallback entirely.
  const extracted = config.subject.from(request)?.trim();
  if (extracted === undefined || extracted === "") return UNATTRIBUTED_SUBJECT;
  return extracted;
}

/**
 * Both halves are escaped because a plain `key:subject` join is ambiguous the
 * moment either half contains a colon - and both can. Route `otp` + caller
 * `2001:db8::1` and route `otp:2001` + caller `db8::1` otherwise produce one
 * identical bucket, so traffic aimed at one route consumes another's budget.
 */
function bucketFor(key: string, subject: string): string {
  return `${encodeURIComponent(key)}:${encodeURIComponent(subject)}`;
}

/**
 * A macro, not a raw `beforeHandle` a caller wires by hand - a guarded route
 * opts in with a plain per-route option, the same call-site shape as
 * `query`/`params`/`body`.
 *
 * **Mount shape decides isolation, and the seed does not.** Verified against
 * elysia@1.4.29: `.macro()` registers by name on the instance, so two guards
 * mounted on the *same* instance collapse onto the later definition - the
 * earlier route silently inherits the later limiter - while two mounted on
 * separate sub-instances stay independent. Both hold identically whatever the
 * seed says. The seed still distinguishes the plugin by its injected
 * dependencies, which is Elysia's documented `name` + `seed` contract, but it
 * is not what keeps two guards apart.
 */
export function rateLimitGuard(
  port: RateLimiterPort,
  options: RateLimitGuardOptions = {},
) {
  const errors = options.errors ?? anbaseRateLimitErrors;
  const trustedHeaders =
    options.trustedClientHeaders ?? DEFAULT_TRUSTED_CLIENT_HEADERS;
  const resolveClientKey = options.resolveClientKey ?? defaultClientKey;

  const seed = options.resolveClientKey
    ? `${seedOf(port)}:${seedOf(errors)}:${seedOf(options.resolveClientKey)}`
    : `${seedOf(port)}:${seedOf(errors)}`;

  return new Elysia({
    name: "anbase-rate-limit",
    seed,
  }).macro({
    rateLimit: (config: RateLimitGuardConfig) => ({
      async beforeHandle({
        request,
        server,
      }: {
        request: Request;
        server: Server<unknown> | null;
      }): Promise<void> {
        const subject = subjectOf(
          config,
          request,
          server,
          trustedHeaders,
          resolveClientKey,
        );
        const admitted = await port.admit(bucketFor(config.key, subject));
        if (!admitted.allowed) {
          throw errors.rejected(admitted.retryAfterMs);
        }
      },
    }),
  });
}
