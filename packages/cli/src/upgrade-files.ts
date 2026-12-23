import {
  EOLS,
  FILE_DEFAULT_FIELDS,
  type FileDefaults,
  type FileOptionsByPath,
  isYamlIndent,
  KEY_LAYOUT_FIELDS,
  type KeyLayout,
  NEW_KEY_PLACEMENTS,
  type NewKeyPlacement,
  PATCH_FILE_OPTION_FIELDS,
  PATCH_FORMAT,
  PATCH_FORMATS,
  type PatchFileOptions,
  patchFormatOf,
} from "@anbase/scaffold";

/** A malformed `upgrade.files` entry in `anbase.config.ts`. */
export class UpgradeFilesError extends Error {}

export type UpgradeFiles = FileOptionsByPath;

const INDENT = /^( +|\t)$/;
const LEADING_DOT_SLASH = /^(\.\/)+/;
const PARENT_SEGMENT = "..";
const CURRENT_SEGMENT = ".";

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function unknownKeys(
  value: Record<string, unknown>,
  allowed: readonly string[],
): string[] {
  return Object.keys(value).filter((key) => !allowed.includes(key));
}

function checkFields(
  where: string,
  value: Record<string, unknown>,
  allowed: readonly string[],
): void {
  const extra = unknownKeys(value, allowed);
  if (!extra.length) return;
  throw new UpgradeFilesError(
    `${where} takes ${allowed.join(", ")}; unknown: ${extra.join(", ")}.`,
  );
}

/** The path as the manifest spells it (`./a/b.json` is `a/b.json`), or an error. */
export function normalizeUpgradePath(where: string, path: string): string {
  const trimmed = path.replace(LEADING_DOT_SLASH, "");
  const segments = trimmed.split("/");
  const isRelative =
    !path.startsWith("/") &&
    !path.includes("\\") &&
    segments.every(
      (segment) =>
        segment !== "" &&
        segment !== PARENT_SEGMENT &&
        segment !== CURRENT_SEGMENT,
    );
  if (!isRelative) {
    throw new UpgradeFilesError(
      `${where}: "${path}" must be a path relative to the project root, with / separators and no empty, . or .. segment.`,
    );
  }
  return trimmed;
}

function eolName(eol: string): string {
  return JSON.stringify(eol);
}

function parseLayout(where: string, raw: unknown): KeyLayout {
  if (!isRecord(raw)) {
    throw new UpgradeFilesError(`${where} must be an object.`);
  }
  checkFields(where, raw, KEY_LAYOUT_FIELDS);
  const { indent, eol, lineWidth } = raw;
  const validIndent =
    indent === undefined || (typeof indent === "string" && INDENT.test(indent));
  if (!validIndent) {
    throw new UpgradeFilesError(
      `${where}.indent must be spaces or one tab, not ${JSON.stringify(indent)}.`,
    );
  }
  const eolValue = EOLS.find((known) => known === eol);
  if (eol !== undefined && eolValue === undefined) {
    throw new UpgradeFilesError(
      `${where}.eol must be one of ${EOLS.map(eolName).join(", ")}, not ${JSON.stringify(eol)}.`,
    );
  }
  const validWidth =
    lineWidth === undefined ||
    (Number.isInteger(lineWidth) && Number(lineWidth) >= 0);
  if (!validWidth) {
    throw new UpgradeFilesError(
      `${where}.lineWidth must be a whole number from 0 (never fold), not ${JSON.stringify(lineWidth)}.`,
    );
  }
  return {
    indent: typeof indent === "string" ? indent : undefined,
    eol: eolValue,
    lineWidth: typeof lineWidth === "number" ? lineWidth : undefined,
  };
}

function parseNewKeys(
  where: string,
  raw: unknown,
): NewKeyPlacement | undefined {
  const newKeys = NEW_KEY_PLACEMENTS.find((known) => known === raw);
  if (raw !== undefined && newKeys === undefined) {
    throw new UpgradeFilesError(
      `${where}.newKeys must be one of ${NEW_KEY_PLACEMENTS.join(", ")}, not ${JSON.stringify(raw)}.`,
    );
  }
  return newKeys;
}

function parseOptionalLayout(where: string, raw: unknown) {
  return raw === undefined ? undefined : parseLayout(`${where}.layout`, raw);
}

function parseFileOptions(
  where: string,
  path: string,
  raw: unknown,
): PatchFileOptions {
  if (!isRecord(raw)) {
    throw new UpgradeFilesError(`${where} must be an object.`);
  }
  checkFields(where, raw, PATCH_FILE_OPTION_FIELDS);
  const format = PATCH_FORMATS.find((known) => known === raw.format);
  if (raw.format !== undefined && format === undefined) {
    throw new UpgradeFilesError(
      `${where}.format must be one of ${PATCH_FORMATS.join(", ")}, not ${JSON.stringify(raw.format)}.`,
    );
  }
  const layout = parseOptionalLayout(where, raw.layout);
  const isYaml = patchFormatOf(path, { format }) === PATCH_FORMAT.yaml;
  const indent = layout?.indent;
  if (isYaml && indent !== undefined && !isYamlIndent(indent)) {
    throw new UpgradeFilesError(
      `${where}.layout.indent must be spaces for a YAML file, not a tab.`,
    );
  }
  return { format, layout, newKeys: parseNewKeys(where, raw.newKeys) };
}

/**
 * `upgrade.files` from `anbase.config.ts`: per path from the project root,
 * the format `anbase upgrade` compares that file as, the layout every write
 * to it uses, and where an upgrade puts the keys a template added.
 */
export function parseUpgradeFiles(where: string, raw: unknown): UpgradeFiles {
  if (raw === undefined) return {};
  if (!isRecord(raw)) {
    throw new UpgradeFilesError(
      `${where} must map file paths to { ${PATCH_FILE_OPTION_FIELDS.join(", ")} }.`,
    );
  }
  const entries = new Map<string, PatchFileOptions>();
  for (const [path, options] of Object.entries(raw)) {
    const normalized = normalizeUpgradePath(where, path);
    if (entries.has(normalized)) {
      throw new UpgradeFilesError(`${where} names ${normalized} twice.`);
    }
    const at = `${where}["${path}"]`;
    entries.set(normalized, parseFileOptions(at, normalized, options));
  }
  return Object.fromEntries(entries);
}

/** Entries naming no file the upgrade rendered, so they do nothing. */
export function unmatchedUpgradeFiles(
  files: UpgradeFiles,
  rendered: Readonly<Record<string, unknown>>,
): string[] {
  return Object.keys(files).filter((path) => !Object.hasOwn(rendered, path));
}

/** The `upgrade` object of `anbase.config.ts`, parsed. */
export interface ProjectUpgradeConfig {
  files: UpgradeFiles;
  /** Project-wide `layout` and `newKeys`; a `files` entry wins field by field. */
  defaults: FileDefaults;
}

const UPGRADE_CONFIG_FIELDS = ["files", ...FILE_DEFAULT_FIELDS] as const;

export const NO_UPGRADE_CONFIG: ProjectUpgradeConfig = {
  files: {},
  defaults: {},
};

/**
 * `upgrade` from `anbase.config.ts`: `files` (see `parseUpgradeFiles`) and
 * the project-wide `layout` and `newKeys` every file takes unless its own
 * entry sets them.
 */
export function parseUpgradeConfig(
  where: string,
  raw: unknown,
): ProjectUpgradeConfig {
  if (raw === undefined) return NO_UPGRADE_CONFIG;
  if (!isRecord(raw)) {
    throw new UpgradeFilesError(`${where} must be an object.`);
  }
  checkFields(where, raw, UPGRADE_CONFIG_FIELDS);
  return {
    files: parseUpgradeFiles(`${where}.files`, raw.files),
    defaults: {
      layout: parseOptionalLayout(where, raw.layout),
      newKeys: parseNewKeys(where, raw.newKeys),
    },
  };
}
