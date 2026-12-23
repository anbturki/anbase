import ts from "typescript";
import type { PackageExportGroup } from "../src/registry/shadcn";

interface MutableGroup {
  module: string;
  values: string[];
  types: string[];
}

/**
 * The `export { ... } from "./module"` groups of an entry file, one per
 * module in first-seen order: `export { A }` and `export type { AProps }`
 * from one module merge. A wildcard re-export has no names to list, so it is
 * refused rather than dropped.
 */
export function packageExportGroups(
  source: string,
  fileName: string,
): PackageExportGroup[] {
  const file = ts.createSourceFile(fileName, source, ts.ScriptTarget.Latest);
  const groups = new Map<string, MutableGroup>();
  for (const statement of file.statements) {
    if (!ts.isExportDeclaration(statement)) continue;
    const { moduleSpecifier, exportClause } = statement;
    if (!moduleSpecifier || !ts.isStringLiteral(moduleSpecifier)) continue;
    if (!exportClause || !ts.isNamedExports(exportClause)) {
      throw new Error(
        `${fileName}: \`export * from "${moduleSpecifier.text}"\` has no names to list; export them by name.`,
      );
    }
    const module = moduleSpecifier.text;
    const group = groups.get(module) ?? { module, values: [], types: [] };
    groups.set(module, group);
    for (const element of exportClause.elements) {
      const typeOnly = statement.isTypeOnly || element.isTypeOnly;
      const bucket = typeOnly ? group.types : group.values;
      bucket.push(element.name.text);
    }
  }
  return [...groups.values()];
}
