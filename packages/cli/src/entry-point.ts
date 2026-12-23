import { realpathSync } from "node:fs";
import { fileURLToPath } from "node:url";

/**
 * Whether this module is the file the process was started with. `import.meta.main`
 * would say this, but `bun build` rewrites it into CommonJS checks that throw in
 * an ESM bundle, so compare real paths instead (bins are often symlinks).
 */
export function isEntryPoint(
  moduleUrl: string,
  startedWith: string | undefined,
): boolean {
  if (startedWith === undefined) return false;
  try {
    return realpathSync(fileURLToPath(moduleUrl)) === realpathSync(startedWith);
  } catch {
    return false;
  }
}
