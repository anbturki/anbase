/** Methods an R2 CORS rule may allow (developers.cloudflare.com/r2/buckets/cors/). */
export const CORS_METHODS = ["GET", "PUT", "POST", "DELETE", "HEAD"] as const;
export type CorsMethod = (typeof CORS_METHODS)[number];

/**
 * The longest preflight cache a rule may ask for: cloudflare_r2_bucket_cors
 * rules.max_age_seconds, "the maximum value (86400)" (cloudflare/cloudflare
 * 5.25.0 schema).
 */
export const CORS_MAX_AGE_LIMIT_SECONDS = 86_400;

/** An allowed origin, unanchored: `*`, or an http(s) origin with no path. */
export const CORS_ORIGIN_SOURCE = String.raw`(?:\*|https?://[A-Za-z0-9.-]+(?::[0-9]{1,5})?)`;

const CORS_ORIGIN = new RegExp(`^${CORS_ORIGIN_SOURCE}$`);

export interface DirectUploadCorsOptions {
  /** Origins the browser uploads from, e.g. https://app.example.com, or `*`. */
  origins: readonly string[];
  methods?: readonly CorsMethod[];
  /** Request headers the browser may send; a signed Content-Type needs `content-type`. */
  headers?: readonly string[];
  /** Response headers the browser may read; multipart needs ETag. */
  exposeHeaders?: readonly string[];
  maxAgeSeconds?: number;
}

/** One rule in the shape `wrangler r2 bucket cors set <bucket> --file <file>` reads, and Cloudflare's API returns. */
export interface R2CorsRule {
  allowed: {
    origins: string[];
    methods: CorsMethod[];
    headers: string[];
  };
  exposeHeaders: string[];
  maxAgeSeconds: number;
}

export interface R2CorsPolicy {
  rules: R2CorsRule[];
}

/**
 * Presigned PUTs and multipart parts need PUT and the signed Content-Type,
 * and the browser must read each part's ETag to complete the upload. The
 * terraform module's r2Cors answers check against this table too.
 */
export const DIRECT_UPLOAD_CORS_DEFAULTS = {
  methods: ["PUT"],
  headers: ["content-type"],
  exposeHeaders: ["ETag"],
  maxAgeSeconds: 3600,
} as const satisfies Required<Omit<DirectUploadCorsOptions, "origins">>;

function checkOptions(options: DirectUploadCorsOptions): void {
  if (!options.origins.length) {
    throw new Error(
      "directUploadCors: name at least one origin the browser uploads from.",
    );
  }
  const bad = options.origins.find((origin) => !CORS_ORIGIN.test(origin));
  if (bad !== undefined) {
    throw new Error(
      `directUploadCors: ${bad} is not * or an http(s) origin with no path.`,
    );
  }
  const maxAge = options.maxAgeSeconds;
  const inRange =
    maxAge === undefined ||
    (Number.isInteger(maxAge) &&
      maxAge >= 0 &&
      maxAge <= CORS_MAX_AGE_LIMIT_SECONDS);
  if (!inRange) {
    throw new Error(
      `directUploadCors: maxAgeSeconds must be a whole number from 0 to ${CORS_MAX_AGE_LIMIT_SECONDS}, not ${maxAge}.`,
    );
  }
}

/** The bucket CORS policy a browser needs to upload straight to R2 from `origins`. */
export function directUploadCors(
  options: DirectUploadCorsOptions,
): R2CorsPolicy {
  checkOptions(options);
  const defaults = DIRECT_UPLOAD_CORS_DEFAULTS;
  return {
    rules: [
      {
        allowed: {
          origins: [...options.origins],
          methods: [...(options.methods ?? defaults.methods)],
          headers: [...(options.headers ?? defaults.headers)],
        },
        exposeHeaders: [...(options.exposeHeaders ?? defaults.exposeHeaders)],
        maxAgeSeconds: options.maxAgeSeconds ?? defaults.maxAgeSeconds,
      },
    ],
  };
}
