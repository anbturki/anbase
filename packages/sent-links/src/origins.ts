const WEB_PROTOCOLS: readonly string[] = ["http:", "https:"];
const OPAQUE_ORIGIN = "null";

function parse(url: string): URL | null {
  try {
    return new URL(url);
  } catch {
    return null;
  }
}

/** The origin of `url`; throws, naming `option`, unless it is an http(s) URL. */
export function httpOrigin(option: string, url: string): string {
  const parsed = parse(url);
  const isWeb =
    parsed !== null &&
    WEB_PROTOCOLS.includes(parsed.protocol) &&
    parsed.origin !== OPAQUE_ORIGIN;
  if (!isWeb) {
    throw new Error(`${option} must be an http(s) URL, not "${url}".`);
  }
  return parsed.origin;
}
