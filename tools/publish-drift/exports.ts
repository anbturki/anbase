import { join } from "node:path";
import { Glob } from "bun";

const DECLARED =
  /\bexport\s+(?:declare\s+)?(?:const|function|class|type|interface|enum)\s+([A-Za-z_$][\w$]*)/g;
const EXPORT_BLOCK = /export\s+(?:type\s+)?\{([^}]*)\}/g;
const SIBLING_IMPORT =
  /import\s+(?:type\s+)?\{([^}]*)\}\s*from\s*["']@anbase\/([\w-]+)["']/g;

export interface SiblingImport {
  readonly dependency: string;
  readonly name: string;
}

export interface MissingExport extends SiblingImport {
  readonly importer: string;
}

/** Named exports a built package offers, read off its emitted declarations. */
export async function readExports(packageRoot: string): Promise<Set<string>> {
  const names = new Set<string>();
  for await (const source of read(packageRoot, "**/*.d.ts")) {
    for (const [, name] of source.matchAll(DECLARED)) {
      if (name !== undefined) names.add(name);
    }
    for (const [, block] of source.matchAll(EXPORT_BLOCK)) {
      if (block === undefined) continue;
      for (const specifier of splitSpecifiers(block)) {
        names.add(bindingOf(specifier, "exported"));
      }
    }
  }
  return names;
}

/** Every `@anbase/*` named import a built package makes. */
export async function readSiblingImports(
  packageRoot: string,
): Promise<SiblingImport[]> {
  const imports: SiblingImport[] = [];
  for await (const source of read(packageRoot, "**/*.{js,d.ts}")) {
    for (const [, block, dependency] of source.matchAll(SIBLING_IMPORT)) {
      if (block === undefined || dependency === undefined) continue;
      for (const specifier of splitSpecifiers(block)) {
        imports.push({
          dependency: `@anbase/${dependency}`,
          name: bindingOf(specifier, "local"),
        });
      }
    }
  }
  return imports;
}

export function missingExports(
  importer: string,
  imports: readonly SiblingImport[],
  provided: ReadonlyMap<string, ReadonlySet<string>>,
): MissingExport[] {
  const missing = new Map<string, MissingExport>();
  for (const entry of imports) {
    const available = provided.get(entry.dependency);
    if (available === undefined || available.has(entry.name)) continue;
    missing.set(`${entry.dependency}:${entry.name}`, { ...entry, importer });
  }
  return [...missing.values()].sort(
    (left, right) =>
      left.dependency.localeCompare(right.dependency) ||
      left.name.localeCompare(right.name),
  );
}

async function* read(root: string, pattern: string): AsyncGenerator<string> {
  for await (const relative of new Glob(pattern).scan({ cwd: root })) {
    yield await Bun.file(join(root, relative)).text();
  }
}

function splitSpecifiers(block: string): string[] {
  return block
    .split(",")
    .map((part) => part.trim())
    .filter((part) => part !== "");
}

// `type Foo`, `Foo as Bar`, and `type Foo as Bar` all appear in emitted
// declarations. A re-export binds under the right-hand name, an import binds
// under the left.
function bindingOf(specifier: string, side: "exported" | "local"): string {
  const parts = specifier.split(" as ");
  const chosen = side === "exported" ? parts[parts.length - 1] : parts[0];
  return (chosen ?? "")
    .trim()
    .replace(/^type\s+/, "")
    .trim();
}
