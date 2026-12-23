import type { Ctx } from "./ctx";
import { KEY_EDIT_FAILURE, type KeyEditError, keyEditorFor } from "./edit";
import { PATCH_FORMAT, type PatchFileOptions, patchFormatOf } from "./patch";

/**
 * `text` for the file at `path` written in the layout `options` sets;
 * unchanged when it sets none or the file is read as text. Throws
 * `KeyEditError` when `text` is not the file's format.
 */
export function laidOutFile(
  path: string,
  text: string,
  options: PatchFileOptions,
): string {
  if (!options.layout) return text;
  const format = patchFormatOf(path, options);
  if (format === PATCH_FORMAT.text) return text;
  const editor = keyEditorFor(path, { format });
  if (!editor) return text;
  return editor.layout(text, options.layout);
}

/** Why `laidOutFile` refused, for the log. */
export function layoutWarning(
  path: string,
  options: PatchFileOptions,
  error: KeyEditError,
): string {
  const format = patchFormatOf(path, options);
  if (error.failure === KEY_EDIT_FAILURE.unparseable) {
    return `${path} does not parse as ${format}, so its configured layout was not applied.`;
  }
  const hint =
    format === PATCH_FORMAT.yaml ? "; YAML takes a space indent only" : "";
  return `${path}: its configured layout could not be applied to a ${format} file (${error.failure}${hint}), so it was written as the module produced it.`;
}

/**
 * Whether `current`, the file at `path` on disk, still reads as one of
 * `generated`: both are laid out in the project's current layout before
 * comparing, so a file written in an earlier layout, or before one was set,
 * still counts as unedited.
 */
export function readsAsGenerated(
  project: Pick<Ctx, "laidOut">,
  path: string,
  current: string,
  generated: readonly string[],
): boolean {
  const laid = project.laidOut(path, current);
  return generated.some((text) => laid === project.laidOut(path, text));
}
