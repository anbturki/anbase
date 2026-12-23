import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { Glob } from "bun";
import {
  EXTENSION_EXPORT_KIND,
  extensionExportName,
} from "../../packages/extend/src/declaration";
import { readWorkspacePackages } from "../publish-unpublished/graph";
import { inspectPackage, type PackageFacts } from "./inspect";
import {
  CONTRACT_TEST_PATH,
  DECLARATION_DIST,
  ENFORCED_PACKAGES,
  PLUGIN_PACKAGES,
  SKILLS_DIR,
} from "./rules";
import type { Violation, ViolationKind } from "./violations";

export interface CheckOptions {
  readonly repoRoot: string;
  readonly packagesDir: string;
  readonly scope: string;
  readonly enforced?: readonly string[];
  readonly pluginPackages?: readonly string[];
}

export interface PendingPackage {
  readonly package: string;
  /** The first rule it fails. */
  readonly kind: ViolationKind;
}

export interface CheckResult {
  readonly enforced: readonly string[];
  /** Not enforced and passing every rule: ready to join ENFORCED_PACKAGES. */
  readonly ready: readonly string[];
  readonly pending: readonly PendingPackage[];
  readonly violations: readonly Violation[];
}

function readText(path: string): string | undefined {
  return existsSync(path) ? readFileSync(path, "utf8") : undefined;
}

function sourceText(dir: string): string {
  const srcDir = join(dir, "src");
  if (!existsSync(srcDir)) return "";
  const files = [...new Glob("**/*.{ts,tsx}").scanSync(srcDir)].sort();
  return files
    .map((file) => readFileSync(join(srcDir, file), "utf8"))
    .join("\n");
}

// Only a package whose source declares the export is imported, so the check
// never runs the entry point of a package that is not part of the contract.
async function distExports(
  dir: string,
  declares: boolean,
): Promise<Readonly<Record<string, unknown>> | undefined> {
  if (!declares) return undefined;
  const entry = join(dir, DECLARATION_DIST);
  if (!existsSync(entry)) {
    throw new Error(`${entry} does not exist: run bun run build first.`);
  }
  const module: Record<string, unknown> = await import(
    pathToFileURL(entry).href
  );
  return module;
}

function shortName(name: string, scope: string): string {
  return name.slice(scope.length + 1);
}

/** Runs the contract over every package; only enforced packages fail the check. */
export async function checkExtensions(
  options: CheckOptions,
): Promise<CheckResult> {
  const enforced = options.enforced ?? ENFORCED_PACKAGES;
  const pluginPackages = options.pluginPackages ?? PLUGIN_PACKAGES;
  const packages = readWorkspacePackages(
    options.packagesDir,
    options.scope,
  ).sort((a, b) => a.name.localeCompare(b.name));
  const known = new Set(
    packages.map((pkg) => shortName(pkg.name, options.scope)),
  );
  const violations: Violation[] = enforced
    .filter((name) => !known.has(name))
    .map((name) => ({
      package: name,
      kind: "unknown-enforced",
      detail: `ENFORCED_PACKAGES names ${name}, which is not a package`,
      fix: "remove it from tools/extensions/rules.ts",
    }));
  const ready: string[] = [];
  const pending: PendingPackage[] = [];

  for (const pkg of packages) {
    const short = shortName(pkg.name, options.scope);
    const source = sourceText(pkg.dir);
    const symbol = extensionExportName(
      pkg.name,
      EXTENSION_EXPORT_KIND.declaration,
    );
    const facts: PackageFacts = {
      name: pkg.name,
      exports: await distExports(
        pkg.dir,
        source.includes(`export const ${symbol}`),
      ),
      contractTest: readText(join(pkg.dir, CONTRACT_TEST_PATH)),
      skill: readText(
        join(options.repoRoot, SKILLS_DIR, `anbase-${short}`, "SKILL.md"),
      ),
      source,
      needsPlugins: pluginPackages.includes(short),
    };
    const found = inspectPackage(facts);
    const first = found[0];
    if (enforced.includes(short)) {
      violations.push(...found);
    } else if (first === undefined) {
      ready.push(short);
    } else {
      pending.push({ package: short, kind: first.kind });
    }
  }
  return { enforced: [...enforced], ready, pending, violations };
}
