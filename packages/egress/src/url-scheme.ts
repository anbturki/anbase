export const ALLOWED_URL_SCHEMES = ["http", "https"] as const;

export type AllowedUrlScheme = (typeof ALLOWED_URL_SCHEMES)[number];

const ALLOWED_SCHEME_SET: readonly string[] = ALLOWED_URL_SCHEMES;

export function assertAllowedScheme(url: URL): void {
  const scheme = url.protocol.slice(0, -1);
  if (!ALLOWED_SCHEME_SET.includes(scheme)) {
    throw new Error(
      `URL scheme "${url.protocol}" is not allowed for outbound requests; only http and https are permitted.`,
    );
  }
}
