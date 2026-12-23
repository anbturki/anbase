import { parse } from "@babel/parser";
import type { ASTNode } from "magicast";
import {
  CHAIN_EDIT_REFUSAL,
  type ChainEditRefusal,
  type ChainMountSettings,
  isValidMount,
} from "./options";

export interface ChainCall {
  readonly method: string;
  readonly argument: string | undefined;
  /** Where the call's own text starts: the end of the expression it is called on. */
  readonly from: number;
  readonly end: number;
}

export interface Chain {
  readonly rootEnd: number;
  readonly end: number;
  readonly calls: readonly ChainCall[];
}

export interface ImportedBinding {
  readonly declaration: ImportDeclaration;
  readonly index: number;
}

export type Program = Extract<ASTNode, { type: "Program" }>;
type ImportDeclaration = Extract<ASTNode, { type: "ImportDeclaration" }>;

// @babel/parser directly, not magicast: recast rebuilds the source (tabs
// expanded, CRLF folded) before parsing, so its offsets miss the real text.
function programOf(source: string): Program | null {
  try {
    return parse(source, {
      sourceType: "module",
      plugins: ["typescript", "jsx"],
    }).program;
  } catch {
    return null;
  }
}

function exportedInit(program: Program, exportName: string): ASTNode | null {
  for (const statement of program.body) {
    if (statement.type !== "ExportNamedDeclaration") continue;
    const declaration = statement.declaration;
    if (declaration?.type !== "VariableDeclaration") continue;
    for (const declarator of declaration.declarations) {
      const named =
        declarator.id.type === "Identifier" &&
        declarator.id.name === exportName;
      if (named) return declarator.init ?? null;
    }
  }
  return null;
}

function identifierName(node: ASTNode | undefined): string | undefined {
  return node?.type === "Identifier" ? node.name : undefined;
}

function isRoot(node: ASTNode, rootConstructor: string): boolean {
  return (
    node.type === "NewExpression" &&
    identifierName(node.callee) === rootConstructor
  );
}

function chainOf(init: ASTNode, rootConstructor: string): Chain | null {
  const calls: ChainCall[] = [];
  let node = init;
  while (node.type === "CallExpression") {
    const callee = node.callee;
    if (callee.type !== "MemberExpression" || callee.computed) return null;
    const method = identifierName(callee.property);
    const object = callee.object;
    if (method === undefined || object.end == null || node.end == null) {
      return null;
    }
    const onlyArgument =
      node.arguments.length === 1 ? node.arguments[0] : undefined;
    calls.unshift({
      method,
      argument: identifierName(onlyArgument),
      from: object.end,
      end: node.end,
    });
    node = object;
  }
  if (!isRoot(node, rootConstructor) || node.end == null) return null;
  return { rootEnd: node.end, end: init.end ?? node.end, calls };
}

function importBinding(
  program: Program,
  local: string,
): ImportedBinding | null {
  for (const statement of program.body) {
    if (statement.type !== "ImportDeclaration") continue;
    const index = statement.specifiers.findIndex(
      (specifier) => specifier.local.name === local,
    );
    if (index !== -1) return { declaration: statement, index };
  }
  return null;
}

function declaredNames(statement: ASTNode): string[] {
  const declaration =
    statement.type === "ExportNamedDeclaration"
      ? statement.declaration
      : statement;
  if (declaration?.type === "VariableDeclaration") {
    return declaration.declarations.flatMap((declarator) => {
      const name = identifierName(declarator.id);
      return name === undefined ? [] : [name];
    });
  }
  const isNamedDeclaration =
    declaration?.type === "FunctionDeclaration" ||
    declaration?.type === "ClassDeclaration";
  if (!isNamedDeclaration) return [];
  const name = identifierName(declaration.id ?? undefined);
  return name === undefined ? [] : [name];
}

function declaresLocally(program: Program, name: string): boolean {
  return program.body.some((statement) =>
    declaredNames(statement).includes(name),
  );
}

function importsByName(
  binding: ImportedBinding,
  from: string,
  identifier: string,
): boolean {
  const specifier = binding.declaration.specifiers[binding.index];
  return (
    binding.declaration.source.value === from &&
    binding.declaration.importKind !== "type" &&
    specifier?.type === "ImportSpecifier" &&
    specifier.importKind !== "type" &&
    identifierName(specifier.imported) === identifier
  );
}

function importsUnderAlias(
  program: Program,
  from: string,
  identifier: string,
): boolean {
  return program.body.some(
    (statement) =>
      statement.type === "ImportDeclaration" &&
      statement.source.value === from &&
      statement.specifiers.some(
        (specifier) =>
          specifier.type === "ImportSpecifier" &&
          identifierName(specifier.imported) === identifier &&
          specifier.local.name !== identifier,
      ),
  );
}

export function joinableImport(
  program: Program,
  from: string,
): ImportDeclaration | undefined {
  return program.body.find(
    (statement): statement is ImportDeclaration =>
      statement.type === "ImportDeclaration" &&
      statement.source.value === from &&
      statement.importKind !== "type" &&
      statement.specifiers.length > 0 &&
      statement.specifiers.every(
        (specifier) => specifier.type === "ImportSpecifier",
      ),
  );
}

export function lastImportEnd(program: Program): number | undefined {
  const imports = program.body.filter(
    (statement) => statement.type === "ImportDeclaration",
  );
  return imports.at(-1)?.end ?? undefined;
}

const NON_CODE_KEYS = new Set([
  "loc",
  "extra",
  "leadingComments",
  "trailingComments",
  "innerComments",
]);

// A non-computed key or member name is a label, not a reference to the
// binding; a shorthand `{ name }` still counts through its `value`.
const NAME_ONLY_KEYS: Readonly<Record<string, string>> = {
  ObjectProperty: "key",
  ObjectMethod: "key",
  ClassProperty: "key",
  ClassMethod: "key",
  MemberExpression: "property",
  OptionalMemberExpression: "property",
};

function isIdentifierNamed(node: object, name: string): boolean {
  return (
    "type" in node &&
    node.type === "Identifier" &&
    "name" in node &&
    node.name === name
  );
}

function isNameOnly(node: object, key: string): boolean {
  const computed = "computed" in node && node.computed === true;
  if (computed || !("type" in node)) return false;
  const nameKey = NAME_ONLY_KEYS[String(node.type)];
  return nameKey === key;
}

function identifierCount(node: unknown, name: string): number {
  if (typeof node !== "object" || node === null) return 0;
  let count = isIdentifierNamed(node, name) ? 1 : 0;
  for (const [key, value] of Object.entries(node)) {
    if (NON_CODE_KEYS.has(key) || isNameOnly(node, key)) continue;
    count += identifierCount(value, name);
  }
  return count;
}

export function usesOutsideImports(program: Program, name: string): number {
  const code = program.body.filter(
    (statement) => statement.type !== "ImportDeclaration",
  );
  return identifierCount(code, name);
}

export interface Located {
  readonly program: Program;
  readonly chain: Chain;
  /** The binding of `identifier`, or null when the file has none. */
  readonly binding: ImportedBinding | null;
}

export function locate(
  source: string,
  settings: ChainMountSettings,
): Located | ChainEditRefusal {
  if (!isValidMount(settings)) return CHAIN_EDIT_REFUSAL.invalidMount;
  const program = programOf(source);
  if (program === null) return CHAIN_EDIT_REFUSAL.unparseable;
  const init = exportedInit(program, settings.exportName);
  if (init === null) return CHAIN_EDIT_REFUSAL.exportMissing;
  const chain = chainOf(init, settings.rootConstructor);
  if (chain === null) return CHAIN_EDIT_REFUSAL.notAChain;
  const binding = importBinding(program, settings.identifier);
  const importedElsewhere =
    binding !== null &&
    !importsByName(binding, settings.from, settings.identifier);
  const taken =
    importedElsewhere ||
    declaresLocally(program, settings.identifier) ||
    importsUnderAlias(program, settings.from, settings.identifier);
  if (taken) return CHAIN_EDIT_REFUSAL.identifierTaken;
  return { program, chain, binding };
}
