import {
  exportTargets,
  isJsTarget,
  isWildcardTarget,
  type PackageManifest,
} from "./package-exports";

export const ROOT_SOURCE = "./src/index.ts";
const DIST_JS = /^\.\/dist\/(.+)\.js$/;
const BUILT_CONDITIONS = new Set(["", "default"]);
const PARENT_SEGMENT = /(^|\/)\.\.(\/|$)/;

export interface PlainEntries {
  sources: string[];
  problems: string[];
}

/** The source behind every JS target in a plain package's `exports`, root entry first. */
export function plainEntries(
  manifest: PackageManifest,
  sourceExists: (source: string) => boolean,
): PlainEntries {
  const sources = new Set([ROOT_SOURCE]);
  const problems: string[] = [];
  for (const target of exportTargets(manifest.exports).filter(isJsTarget)) {
    const where = [target.subpath, ...target.conditions].join(" > ");
    if (isWildcardTarget(target)) {
      problems.push(
        `${where}: wildcard subpaths are not supported, list each entry`,
      );
      continue;
    }
    if (PARENT_SEGMENT.test(target.file)) {
      problems.push(`${where}: ${target.file} leaves the package with ".."`);
      continue;
    }
    const match = DIST_JS.exec(target.file);
    if (!match || !BUILT_CONDITIONS.has(target.conditions.join("."))) {
      problems.push(
        `${where}: ${target.file} is not a ./dist/<name>.js target under "default"`,
      );
      continue;
    }
    sources.add(`./src/${match[1]}.ts`);
  }
  for (const source of sources) {
    if (!sourceExists(source)) {
      problems.push(`${source}: no source file for an exported dist entry`);
    }
  }
  return { sources: [...sources], problems };
}
