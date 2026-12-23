import { posix } from "node:path";
import { serializePkg } from "../pkg";
import { envEditor } from "./adapters/env";
import { type JsonSerializer, jsonEditor } from "./adapters/json";
import { jsoncEditor } from "./adapters/jsonc";
import { yamlEditor } from "./adapters/yaml";
import {
  KEY_FORMAT,
  type KeyEditor,
  type KeyFormat,
  type KeyLayout,
} from "./port";
import { verifying } from "./verify";

const FORMAT_BY_EXTENSION: Readonly<Record<string, KeyFormat>> = {
  ".json": KEY_FORMAT.json,
  ".jsonc": KEY_FORMAT.jsonc,
  ".yaml": KEY_FORMAT.yaml,
  ".yml": KEY_FORMAT.yaml,
};
const ENV_PREFIX = ".env";
const PACKAGE_JSON = "package.json";

/** The key format a file name implies: `.env*`, then by extension; null for any other file. */
export function keyFormatOf(path: string): KeyFormat | null {
  const name = posix.basename(path);
  if (name.startsWith(ENV_PREFIX)) return KEY_FORMAT.env;
  return FORMAT_BY_EXTENSION[posix.extname(name)] ?? null;
}

export interface KeyEditorOptions {
  /** How a `json` document is written back; two-space JSON by default. */
  serialize?: JsonSerializer;
  /** Layout for every edit; an edit's own `EditOptions.layout` wins field by field. */
  layout?: KeyLayout;
}

function editorFor(format: KeyFormat, options: KeyEditorOptions): KeyEditor {
  switch (format) {
    case KEY_FORMAT.json:
      return jsonEditor(options.serialize, options.layout);
    case KEY_FORMAT.jsonc:
      return jsoncEditor(options.layout);
    case KEY_FORMAT.env:
      return envEditor(options.layout);
    case KEY_FORMAT.yaml:
      return yamlEditor(options.layout);
  }
}

/** The format's editor, verifying every edit it makes (see `KeyEditor.apply`). */
export function selectKeyEditor(
  format: KeyFormat,
  options: KeyEditorOptions = {},
): KeyEditor {
  return verifying(editorFor(format, options));
}

export interface KeyEditorForOptions extends KeyEditorOptions {
  /** Read the file as this format whatever its name (a commented `tsconfig.json` as `jsonc`). */
  format?: KeyFormat;
}

/**
 * The editor for a file by name; null when the name implies no key format
 * and `options.format` names none. A `package.json` keeps its conventional
 * key order unless `options.serialize` says otherwise.
 */
export function keyEditorFor(
  path: string,
  options: KeyEditorForOptions = {},
): KeyEditor | null {
  const format = options.format ?? keyFormatOf(path);
  if (!format) return null;
  const pkgSerializer =
    posix.basename(path) === PACKAGE_JSON ? serializePkg : undefined;
  return selectKeyEditor(format, {
    layout: options.layout,
    serialize: options.serialize ?? pkgSerializer,
  });
}
