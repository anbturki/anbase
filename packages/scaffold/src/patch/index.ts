import {
  isYamlIndent,
  KEY_FORMAT,
  type KeyLayout,
  keyEditorFor,
  keyFormatOf,
} from "../edit";
import { textAdapter } from "./adapters/text";
import { keyAdapter } from "./keys";
import {
  type FileDefaults,
  type FileOptionsByPath,
  PATCH_FORMAT,
  type PatchAdapter,
  type PatchFileOptions,
  type PatchFormat,
} from "./port";

export { formatKeyPath, mergeEdits } from "./keys";
export type {
  FileDefaults,
  FileOptionsByPath,
  FileResolutions,
  KeyChange,
  NewKeyPlacement,
  PatchAdapter,
  PatchBase,
  PatchBaseSource,
  PatchFileOptions,
  PatchFormat,
  PatchOutcome,
  PatchSides,
  PatchStatus,
  ProjectFileOptions,
  Resolution,
} from "./port";
export {
  DEFAULT_NEW_KEY_PLACEMENT,
  FILE_DEFAULT_FIELDS,
  isAncestor,
  NEW_KEY_PLACEMENT,
  NEW_KEY_PLACEMENTS,
  NO_RESOLUTIONS,
  PATCH_BASE_SOURCE,
  PATCH_BASE_SOURCES,
  PATCH_FILE_OPTION_FIELDS,
  PATCH_FORMAT,
  PATCH_FORMATS,
  PATCH_STATUS,
  PATCH_STATUSES,
  RESOLUTION,
  RESOLUTIONS,
} from "./port";

/** `options.format`, else a key format by file name (see `keyFormatOf`), else text. */
export function patchFormatOf(
  path: string,
  options: PatchFileOptions = {},
): PatchFormat {
  return options.format ?? keyFormatOf(path) ?? PATCH_FORMAT.text;
}

// A project-wide indent YAML cannot take (a tab) leaves YAML files alone.
function defaultLayoutFor(
  format: PatchFormat,
  layout: KeyLayout | undefined,
): KeyLayout | undefined {
  const indent = layout?.indent;
  if (format !== KEY_FORMAT.yaml || indent === undefined) return layout;
  if (isYamlIndent(indent)) return layout;
  return { ...layout, indent: undefined };
}

function mergedLayout(
  defaults: KeyLayout | undefined,
  own: KeyLayout | undefined,
): KeyLayout | undefined {
  const merged: KeyLayout = {
    indent: own?.indent ?? defaults?.indent,
    eol: own?.eol ?? defaults?.eol,
    lineWidth: own?.lineWidth ?? defaults?.lineWidth,
  };
  const set = Object.values(merged).some((field) => field !== undefined);
  return set ? merged : undefined;
}

/**
 * The options for `path`: its own entry (an own property only, so
 * `constructor` never reads `Object.prototype`) over `defaults`, field by
 * field and, for `layout`, field by field inside it.
 */
export function fileOptionsFor(
  files: FileOptionsByPath | undefined,
  path: string,
  defaults: FileDefaults = {},
): PatchFileOptions {
  const own = files && Object.hasOwn(files, path) ? files[path] : undefined;
  const format = patchFormatOf(path, own);
  const layout = mergedLayout(
    defaultLayoutFor(format, defaults.layout),
    own?.layout,
  );
  return {
    format: own?.format,
    layout,
    newKeys: own?.newKeys ?? defaults.newKeys,
  };
}

export function selectPatchAdapter(
  path: string,
  options: PatchFileOptions = {},
): PatchAdapter {
  const format = patchFormatOf(path, options);
  if (format === PATCH_FORMAT.text) return textAdapter;
  const editor = keyEditorFor(path, { format, layout: options.layout });
  if (!editor) return textAdapter;
  return keyAdapter(editor, textAdapter, options.newKeys);
}
