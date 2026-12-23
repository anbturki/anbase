/**
 * Path substrings scanners probe on every internet-facing HTTP service -
 * WordPress paths, dotfiles, common admin/debug endpoints - not product
 * vocabulary. Matched against the path only, case-insensitively: a
 * user-agent header is trivially spoofed and query strings/bodies are out of
 * scope, since the whole point is running this on every request for nearly
 * free.
 */
export const DEFAULT_PROBE_PATTERNS = [
  ".env",
  ".htaccess",
  "wp-admin",
  "wp-login",
  "wp-content",
  "phpmyadmin",
  "phpinfo",
  "/.git",
  "/.svn",
  ".sql",
  ".bak",
  ".backup",
  "server-status",
  "cgi-bin",
  "/debug",
  "actuator",
  "xmlrpc.php",
  "/keyfile.json",
  "/gcp-key.json",
  "/gcp-sa.json",
  "/gcp-credentials.json",
  "/google-credentials.json",
  "/google-key.json",
  "/firebase-adminsdk.json",
  "/firebase-key.json",
  "/application_default_credentials.json",
  "/appsettings.json",
  "/config.json",
  "/_environment",
] as const;

/**
 * Builds a case-insensitive substring matcher over `DEFAULT_PROBE_PATTERNS`
 * plus any consumer-specific patterns, so a consumer with its own noise (an
 * internal admin path, a legacy route) can extend the shared list instead of
 * forking the whole matching function.
 */
export function createProbeMatcher(
  extraPatterns: readonly string[] = [],
): (path: string) => boolean {
  const patterns = [...DEFAULT_PROBE_PATTERNS, ...extraPatterns];
  return (path: string) => {
    const lower = path.toLowerCase();
    return patterns.some((pattern) => lower.includes(pattern));
  };
}

/** Substring match against `DEFAULT_PROBE_PATTERNS`, case-insensitive. */
export const isProbePath: (path: string) => boolean = createProbeMatcher();
