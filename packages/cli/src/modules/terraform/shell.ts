const HOME_PREFIX = "~";

/** A local path as bash reads it: `~` becomes `$HOME`. */
export function shellPath(path: string): string {
  return path.startsWith(HOME_PREFIX)
    ? `$HOME${path.slice(HOME_PREFIX.length)}`
    : path;
}
