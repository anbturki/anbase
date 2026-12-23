const UNPARSEABLE = "[unparseable]";

/**
 * A connection string with its password removed. Fails closed: an
 * unparseable input becomes `[unparseable]` rather than being echoed, so a
 * connection string in an unexpected shape can't leak a credential through
 * this function's own error path.
 */
export function redactUrl(raw: string): string {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return UNPARSEABLE;
  }
  if (url.password === "") return raw;

  url.password = "";
  // URL.toString() keeps the separating colon once a password is cleared
  // ("user:@host"), unlike a URL that never had one ("user@host").
  return url.toString().replace(`${url.username}:@`, `${url.username}@`);
}

/**
 * Most banner rows aren't URLs at all (a port, an environment name, a
 * boolean) - `redactUrl`'s fail-closed `[unparseable]` is right when a caller
 * already knows a value should be a URL, but wrong here, where it would
 * corrupt every non-URL row. This passes anything that isn't a URL through
 * unchanged, and only redacts what actually is one.
 */
export function redactIfUrl(value: string): string {
  try {
    new URL(value);
  } catch {
    return value;
  }
  return redactUrl(value);
}
