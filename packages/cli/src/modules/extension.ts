import { RESERVED_WORDS } from "@anbase/scaffold";
import type { AnswerSpec } from "../answers";

/**
 * A project's own code goes in a seeded sibling each generated barrel imports:
 * written once, then the project's. These answers name that file and, where
 * the barrel imports a binding, the export.
 */
export const EXTENSION_ANSWER_KEYS = {
  file: "extensionFile",
  export: "extensionExport",
} as const;

export const DEFAULT_EXTENSION_FILE = "app";

/** The `extensionFile` answer that turns an extension point off. */
export const EXTENSION_OFF = "";

/**
 * How an extension file is named: `camel` doubles as an identifier (the shared
 * config keys the project's values by it); `kebab` matches a lib directory of
 * dashed file names.
 */
export const EXTENSION_FILE_STYLES = ["camel", "kebab"] as const;
export type ExtensionFileStyle = (typeof EXTENSION_FILE_STYLES)[number];
export const EXTENSION_FILE_STYLE = {
  camel: "camel",
  kebab: "kebab",
} as const satisfies Record<ExtensionFileStyle, ExtensionFileStyle>;

export { RESERVED_WORDS };

const IDENTIFIER_BODY = "[a-z][A-Za-z0-9]{0,62}";
const IDENTIFIER = new RegExp(`^${IDENTIFIER_BODY}$`);
const EXPORT_FORMAT =
  "a camelCase identifier (letters and digits, starting lowercase)";

interface FileNameRule {
  readonly name: RegExp;
  readonly nameOrOff: RegExp;
  readonly format: string;
}

function fileNameRule(body: string, format: string): FileNameRule {
  return {
    name: new RegExp(`^${body}$`),
    nameOrOff: new RegExp(`^(?:${body})?$`),
    format: `${format}, or empty for no extension file`,
  };
}

const FILE_NAME_RULES: Record<ExtensionFileStyle, FileNameRule> = {
  camel: fileNameRule(
    IDENTIFIER_BODY,
    "a camelCase file name without .ts (letters and digits, starting lowercase)",
  ),
  kebab: fileNameRule(
    "[a-z][a-z0-9-]{0,62}",
    "a lowercase file name without .ts (letters, digits and dashes, starting with a letter)",
  ),
};

/** The file-name style and default of one extension point; `camel` and `app` when unset. */
export interface ExtensionFileOptions {
  readonly fileStyle?: ExtensionFileStyle;
  readonly defaultFile?: string;
}

function fileRuleOf(options: ExtensionFileOptions): FileNameRule {
  return FILE_NAME_RULES[options.fileStyle ?? EXTENSION_FILE_STYLE.camel];
}

function defaultFileOf(options: ExtensionFileOptions): string {
  return options.defaultFile ?? DEFAULT_EXTENSION_FILE;
}

export const SEEDED_HEADER =
  "// Project-owned: anbase wrote this file once and never changes it.";

export interface ExtensionPoint extends ExtensionFileOptions {
  /** The module id, for error messages. */
  readonly module: string;
  /** Names the barrel's directory already uses; the seeded file may not take one. */
  readonly reservedFiles: readonly string[];
  /** Bindings the barrel already declares; the seeded export may not take one. */
  readonly reservedExports?: readonly string[];
}

export interface ExtensionAnswers extends Record<string, unknown> {
  extensionFile?: string;
  extensionExport?: string;
}

function extensionFileSpec(
  where: string,
  options: ExtensionFileOptions,
): AnswerSpec {
  const rule = fileRuleOf(options);
  const fallback = defaultFileOf(options);
  return {
    kind: "text",
    pattern: rule.nameOrOff,
    format: rule.format,
    description: `Project-owned file ${where} imports, written once and never changed by anbase; empty writes neither the file nor the import (default: ${fallback}).`,
    default: fallback,
  };
}

function extensionExportSpec(what: string, defaultExport: string): AnswerSpec {
  return {
    kind: "text",
    pattern: IDENTIFIER,
    format: EXPORT_FORMAT,
    description: `Name of the ${what} the extension file exports (default: ${defaultExport}).`,
    default: defaultExport,
  };
}

/** The answer specs of one extension point; `exported` when its barrel imports a binding. */
export function extensionAnswerSpecs(
  where: string,
  exported?: { what: string; defaultExport: string },
  file: ExtensionFileOptions = {},
): Record<string, AnswerSpec> {
  const specs: Record<string, AnswerSpec> = {
    [EXTENSION_ANSWER_KEYS.file]: extensionFileSpec(where, file),
  };
  if (exported) {
    specs[EXTENSION_ANSWER_KEYS.export] = extensionExportSpec(
      exported.what,
      exported.defaultExport,
    );
  }
  return specs;
}

type SameName = (a: string, b: string) => boolean;

// macOS and Windows file systems are case-insensitive: `iNdex` opens index.ts.
const sameFileName: SameName = (a, b) => a.toLowerCase() === b.toLowerCase();

const sameBinding: SameName = (a, b) => a === b;

function checked(
  point: ExtensionPoint,
  key: string,
  value: unknown,
  rule: { readonly pattern: RegExp; readonly format: string },
  reserved: readonly string[],
  same: SameName,
): string {
  const format = rule.format;
  if (typeof value !== "string" || !rule.pattern.test(value)) {
    throw new Error(
      `${point.module}: ${key} must be ${format}, not ${String(value)}.`,
    );
  }
  if (reserved.some((name) => same(name, value))) {
    throw new Error(
      `${point.module}: ${key} "${value}" is already used by generated code; pick a name other than ${reserved.join(", ")}.`,
    );
  }
  return value;
}

/**
 * The extension file's name, or undefined when the answer turns the point
 * off. Answers come back untyped from the manifest, so each is checked here too.
 */
export function extensionFile(
  point: ExtensionPoint,
  answers: ExtensionAnswers,
): string | undefined {
  const value = answers.extensionFile ?? defaultFileOf(point);
  if (value === EXTENSION_OFF) return undefined;
  const rule = fileRuleOf(point);
  return checked(
    point,
    EXTENSION_ANSWER_KEYS.file,
    value,
    { pattern: rule.name, format: rule.format },
    point.reservedFiles,
    sameFileName,
  );
}

export function extensionExport(
  point: ExtensionPoint,
  answers: ExtensionAnswers,
  defaultExport: string,
): string {
  const value = answers.extensionExport ?? defaultExport;
  if (typeof value === "string" && RESERVED_WORDS.has(value)) {
    throw new Error(
      `${point.module}: ${EXTENSION_ANSWER_KEYS.export} "${value}" is a JavaScript reserved word; pick another name.`,
    );
  }
  return checked(
    point,
    EXTENSION_ANSWER_KEYS.export,
    value,
    { pattern: IDENTIFIER, format: EXPORT_FORMAT },
    point.reservedExports ?? [],
    sameBinding,
  );
}

const RELATIVE_EXPORT = /^export .* from "(\.\/[^"]+)";$/;
const EMPTY_EXPORT = "export {};";

function sortsAfter(line: string, specifier: string): boolean {
  const source = RELATIVE_EXPORT.exec(line)?.[1];
  if (source === undefined) return false;
  return source.toLowerCase() > specifier.toLowerCase();
}

/**
 * A barrel that also re-exports everything its extension file exports; the
 * barrel unchanged when there is none. The line goes where biome's import
 * sorting puts it, and a placeholder `export {};` goes (biome's
 * `noUselessEmptyExport`), so `bun run check` leaves the barrel as generated.
 */
export function withExtensionExport(
  barrel: string,
  file: string | undefined,
): string {
  if (file === undefined) return barrel;
  const specifier = `./${file}`;
  const lines = barrel.split("\n").filter((line) => line !== EMPTY_EXPORT);
  const at = lines.findIndex((line) => sortsAfter(line, specifier));
  const end = lines.at(-1) === "" ? lines.length - 1 : lines.length;
  lines.splice(at === -1 ? end : at, 0, `export * from "${specifier}";`);
  return lines.join("\n");
}
