import { RESERVED_WORDS } from "../reserved-words";

/** Where a new call goes in the chain: right after `new Root(...)`, or last. */
export const CHAIN_POSITIONS = ["after-root", "end"] as const;
export type ChainPosition = (typeof CHAIN_POSITIONS)[number];
export const CHAIN_POSITION = {
  afterRoot: "after-root",
  end: "end",
} as const satisfies Record<string, ChainPosition>;

/** Where a new import declaration goes: first in the file, or after the last import. */
export const IMPORT_POSITIONS = ["start", "after-imports"] as const;
export type ImportPosition = (typeof IMPORT_POSITIONS)[number];
export const IMPORT_POSITION = {
  start: "start",
  afterImports: "after-imports",
} as const satisfies Record<string, ImportPosition>;

/** Why a chain edit left the source alone; the caller warns and asks for the edit by hand. */
export const CHAIN_EDIT_REFUSALS = [
  "unparseable",
  "export-missing",
  "not-a-chain",
  "identifier-taken",
  "invalid-mount",
] as const;
export type ChainEditRefusal = (typeof CHAIN_EDIT_REFUSALS)[number];
export const CHAIN_EDIT_REFUSAL = {
  unparseable: "unparseable",
  exportMissing: "export-missing",
  notAChain: "not-a-chain",
  identifierTaken: "identifier-taken",
  invalidMount: "invalid-mount",
} as const satisfies Record<string, ChainEditRefusal>;

/** Defaults reproduce the routes barrel every module mounts on: `export const routes = new Elysia()...`. */
export const DEFAULT_CHAIN_MOUNT = {
  exportName: "routes",
  rootConstructor: "Elysia",
  method: "use",
  position: CHAIN_POSITION.afterRoot,
  importPosition: IMPORT_POSITION.start,
} as const;

/**
 * One `.method(identifier)` call on an exported builder chain, with the
 * named import that provides `identifier`.
 */
export interface ChainMount {
  /** The binding passed to the call, imported by name from `from`. */
  readonly identifier: string;
  /** The module specifier the binding is imported from, e.g. `./app`. */
  readonly from: string;
  /** The exported `const` holding the chain. */
  readonly exportName?: string;
  /** The class the chain starts from with `new`. */
  readonly rootConstructor?: string;
  readonly method?: string;
  readonly position?: ChainPosition;
  readonly importPosition?: ImportPosition;
}

export type ChainEditResult =
  | { readonly ok: true; readonly source: string; readonly changed: boolean }
  | { readonly ok: false; readonly reason: ChainEditRefusal };

export type ChainMountSettings = Required<ChainMount>;

export function settingsOf(mount: ChainMount): ChainMountSettings {
  return {
    identifier: mount.identifier,
    from: mount.from,
    exportName: mount.exportName ?? DEFAULT_CHAIN_MOUNT.exportName,
    rootConstructor:
      mount.rootConstructor ?? DEFAULT_CHAIN_MOUNT.rootConstructor,
    method: mount.method ?? DEFAULT_CHAIN_MOUNT.method,
    position: mount.position ?? DEFAULT_CHAIN_MOUNT.position,
    importPosition: mount.importPosition ?? DEFAULT_CHAIN_MOUNT.importPosition,
  };
}

const IDENTIFIER = /^[A-Za-z_$][\w$]*$/;
/** A module specifier the splice can quote as is: no quote, backslash or line break. */
const QUOTABLE_SPECIFIER = /^[^"'`\\\r\n]+$/;

function isBindableName(name: string): boolean {
  return IDENTIFIER.test(name) && !RESERVED_WORDS.has(name);
}

export function isValidMount(settings: ChainMountSettings): boolean {
  const bindings = [
    settings.identifier,
    settings.exportName,
    settings.rootConstructor,
  ];
  return (
    bindings.every(isBindableName) &&
    IDENTIFIER.test(settings.method) &&
    QUOTABLE_SPECIFIER.test(settings.from)
  );
}
