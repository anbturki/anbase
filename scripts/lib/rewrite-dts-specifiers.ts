import { dirname } from "node:path";
import ts from "typescript";
import { emittedSpecifier } from "./emitted-specifier";

const DECLARATION_EXTENSIONS = [".d.ts"] as const;

function isRelative(specifier: string): boolean {
  return specifier.startsWith("./") || specifier.startsWith("../");
}

function relativeSpecifiers(
  sourceFile: ts.SourceFile,
): readonly ts.StringLiteralLike[] {
  const literals: ts.StringLiteralLike[] = [];
  function collect(literal: ts.Expression): void {
    if (ts.isStringLiteralLike(literal) && isRelative(literal.text)) {
      literals.push(literal);
    }
  }
  function visit(node: ts.Node): void {
    if (
      (ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) &&
      node.moduleSpecifier
    ) {
      collect(node.moduleSpecifier);
    }
    if (ts.isImportTypeNode(node) && ts.isLiteralTypeNode(node.argument)) {
      collect(node.argument.literal);
    }
    if (
      ts.isImportEqualsDeclaration(node) &&
      ts.isExternalModuleReference(node.moduleReference)
    ) {
      collect(node.moduleReference.expression);
    }
    if (ts.isModuleDeclaration(node) && ts.isStringLiteral(node.name)) {
      collect(node.name);
    }
    ts.forEachChild(node, visit);
  }
  visit(sourceFile);
  return literals;
}

/**
 * `source` (the text of the `.d.ts` file at `path`) with every relative
 * import/export specifier rewritten to the path its emitted `.js` sibling
 * resolves at, under `moduleResolution: node16/nodenext`. Found by walking
 * the parsed AST instead of a regex, so text that only looks like an import
 * (a comment, a string-literal type) is left alone.
 */
export function rewriteDtsSpecifiers(path: string, source: string): string {
  const sourceFile = ts.createSourceFile(
    path,
    source,
    ts.ScriptTarget.Latest,
    false,
  );
  const literals = relativeSpecifiers(sourceFile);
  if (literals.length === 0) return source;
  let rewritten = source;
  for (const literal of [...literals].reverse()) {
    const start = literal.getStart(sourceFile);
    const end = literal.getEnd();
    let resolved: string;
    try {
      resolved = emittedSpecifier(
        literal.text,
        dirname(path),
        DECLARATION_EXTENSIONS,
      );
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      throw new Error(`${path}: ${message}`, { cause: err });
    }
    rewritten = `${rewritten.slice(0, start)}"${resolved}"${rewritten.slice(end)}`;
  }
  return rewritten;
}
