import { resolve, sep } from "node:path";

/**
 * Resolves `key` against `rootDir` and rejects any result that escapes it -
 * via `..` segments or an absolute `key` (which `resolve` would otherwise
 * treat as its own root, discarding `rootDir` entirely).
 */
export function pathIn(rootDir: string, key: string): string {
  const resolvedRoot = resolve(rootDir);
  const candidate = resolve(resolvedRoot, key);
  if (!candidate.startsWith(resolvedRoot + sep)) {
    throw new Error(`key escapes rootDir: ${key}`);
  }
  return candidate;
}
