import { statSync } from "node:fs";
import { join } from "node:path";

function isFile(path: string): boolean {
  return statSync(path, { throwIfNoEntry: false })?.isFile() ?? false;
}

/**
 * Node ESM rejects an extensionless relative specifier
 * (https://nodejs.org/api/esm.html#mandatory-file-extensions), and so does
 * TypeScript under `moduleResolution: node16/nodenext`; both want the path of
 * the emitted `.js` file.
 */
export function emittedSpecifier(
  specifier: string,
  fromDir: string,
  sourceExtensions: readonly string[],
): string {
  const target = join(fromDir, specifier);
  if (isFile(target)) return specifier;
  if (sourceExtensions.some((ext) => isFile(`${target}${ext}`))) {
    return `${specifier}.js`;
  }
  if (sourceExtensions.some((ext) => isFile(join(target, `index${ext}`)))) {
    return `${specifier}/index.js`;
  }
  throw new Error(`cannot resolve "${specifier}" from ${fromDir}`);
}
