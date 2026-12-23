import { DEFAULT_KEY_LAYOUT, eolOf, mergeLayout } from "../layout";
import {
  type EditOptions,
  EOL,
  KEY_EDIT_KIND,
  KEY_FORMAT,
  type KeyEdit,
  type KeyEditor,
  type KeyLayout,
  type KeyTree,
} from "../port";
import { deleteIn, isPlainObject, setIn } from "../tree";
import { detectJsonIndent, relaidJson } from "./jsonc";
import { objectKeys } from "./jsonc-scan";

export type JsonSerializer = (tree: KeyTree) => string;

export const plainJson: JsonSerializer = (tree) =>
  `${JSON.stringify(tree, null, DEFAULT_KEY_LAYOUT.indent)}${EOL.lf}`;

function parse(text: string): KeyTree | null {
  try {
    const parsed: unknown = JSON.parse(text);
    return isPlainObject(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

function applyEdit(tree: KeyTree, edit: KeyEdit): void {
  switch (edit.kind) {
    case KEY_EDIT_KIND.set:
      setIn(tree, edit.path, edit.value, edit.position);
      return;
    case KEY_EDIT_KIND.remove:
      deleteIn(tree, edit.path);
      return;
  }
}

/** JSON with the document's own indentation and line ending unless `layout` sets them, and a final line break. */
function laidOut(text: string, tree: KeyTree, layout: KeyLayout): string {
  const indent = layout.indent ?? detectJsonIndent(text);
  const json = `${JSON.stringify(tree, null, indent)}${EOL.lf}`;
  return json.replaceAll(EOL.lf, eolOf(text, layout));
}

/**
 * Strict JSON, written back whole: through `serialize` when given
 * (`package.json` keeps its key order this way) and then re-laid out only
 * where `layout` sets a field, else laid out like the document (see
 * `laidOut`).
 */
export function jsonEditor(
  serialize?: JsonSerializer,
  defaults: KeyLayout = {},
): KeyEditor {
  return {
    format: KEY_FORMAT.json,
    parse,
    apply(text, edits, options: EditOptions = {}) {
      const tree = parse(text) ?? {};
      for (const edit of edits) applyEdit(tree, edit);
      const layout = mergeLayout(defaults, options.layout);
      if (serialize) return relaidJson(serialize(tree), layout);
      return laidOut(text, tree, layout);
    },
    layout: (text, layout) => relaidJson(text, mergeLayout(defaults, layout)),
    keys: objectKeys,
  };
}
