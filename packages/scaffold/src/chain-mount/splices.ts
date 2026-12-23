import {
  type Chain,
  type ChainCall,
  type ImportedBinding,
  joinableImport,
  lastImportEnd,
  type Program,
} from "./ast";
import {
  CHAIN_POSITION,
  type ChainMountSettings,
  IMPORT_POSITION,
} from "./options";

export interface Splice {
  readonly start: number;
  readonly end: number;
  readonly text: string;
}

const BYTE_ORDER_MARK = "\uFEFF";

function fileStart(source: string): number {
  return source.startsWith(BYTE_ORDER_MARK) ? BYTE_ORDER_MARK.length : 0;
}

export function importSplice(
  source: string,
  program: Program,
  settings: ChainMountSettings,
): Splice {
  const { identifier, from, importPosition } = settings;
  const joinable = joinableImport(program, from);
  const lastSpecifierEnd = joinable?.specifiers.at(-1)?.end;
  if (lastSpecifierEnd != null) {
    return {
      start: lastSpecifierEnd,
      end: lastSpecifierEnd,
      text: `, ${identifier}`,
    };
  }
  const declaration = `import { ${identifier} } from "${from}";`;
  const afterImports = lastImportEnd(program);
  if (importPosition === IMPORT_POSITION.afterImports && afterImports != null) {
    return { start: afterImports, end: afterImports, text: `\n${declaration}` };
  }
  const start = fileStart(source);
  return { start, end: start, text: `${declaration}\n` };
}

export function callSplice(chain: Chain, settings: ChainMountSettings): Splice {
  const at =
    settings.position === CHAIN_POSITION.end ? chain.end : chain.rootEnd;
  return {
    start: at,
    end: at,
    text: `.${settings.method}(${settings.identifier})`,
  };
}

export function applySplices(
  source: string,
  splices: readonly Splice[],
): string {
  const ordered = [...splices].sort((a, b) => b.start - a.start);
  let result = source;
  for (const splice of ordered) {
    result =
      result.slice(0, splice.start) + splice.text + result.slice(splice.end);
  }
  return result;
}

export function mountedCalls(
  chain: Chain,
  settings: ChainMountSettings,
): ChainCall[] {
  return chain.calls.filter(
    (call) =>
      call.method === settings.method && call.argument === settings.identifier,
  );
}

const LINE_ENDINGS = ["\r\n", "\n"] as const;

function lineEndAfter(source: string, end: number): number {
  const ending = LINE_ENDINGS.find((candidate) =>
    source.startsWith(candidate, end),
  );
  return end + (ending?.length ?? 0);
}

function closingBraceAfter(source: string, from: number): number | null {
  const brace = source.indexOf("}", from);
  return brace === -1 ? null : brace + 1;
}

export function importRemoval(
  source: string,
  binding: ImportedBinding,
): Splice | null {
  const { declaration, index } = binding;
  const specifiers = declaration.specifiers;
  if (specifiers.length === 1) {
    if (declaration.start == null || declaration.end == null) return null;
    return {
      start: declaration.start,
      end: lineEndAfter(source, declaration.end),
      text: "",
    };
  }
  const previous = specifiers[index - 1];
  const current = specifiers[index];
  const next = specifiers[index + 1];
  if (next?.start != null && current?.start != null) {
    return { start: current.start, end: next.start, text: "" };
  }
  if (previous?.end == null || current?.end == null) return null;
  if (previous.type === "ImportSpecifier") {
    return { start: previous.end, end: current.end, text: "" };
  }
  const braceEnd = closingBraceAfter(source, current.end);
  if (braceEnd === null) return null;
  return { start: previous.end, end: braceEnd, text: "" };
}
