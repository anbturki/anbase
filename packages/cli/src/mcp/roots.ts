import { existsSync, realpathSync } from "node:fs";
import {
  basename,
  dirname,
  isAbsolute,
  join,
  relative,
  resolve,
  sep,
} from "node:path";

/**
 * `path` with every symlink in its existing part resolved: the nearest
 * existing ancestor goes through `realpath`, the parts not created yet are
 * appended as they are.
 */
export function realPathOf(path: string): string {
  const missing: string[] = [];
  let existing = resolve(path);
  while (!existsSync(existing)) {
    const parent = dirname(existing);
    if (parent === existing) break;
    missing.unshift(basename(existing));
    existing = parent;
  }
  return join(realpathSync(existing), ...missing);
}

function isWithin(path: string, root: string): boolean {
  const fromRoot = relative(root, path);
  const climbsOut = fromRoot === ".." || fromRoot.startsWith(`..${sep}`);
  return !climbsOut && !isAbsolute(fromRoot);
}

/**
 * `path` (relative to `base`) as a real path, when it lies inside one of
 * `roots`; `undefined` when it leads out, a symlink included.
 */
export function insideRoots(
  path: string,
  base: string,
  roots: readonly string[],
): string | undefined {
  const real = realPathOf(resolve(base, path));
  const inside = roots.some((root) => isWithin(real, realPathOf(root)));
  return inside ? real : undefined;
}
