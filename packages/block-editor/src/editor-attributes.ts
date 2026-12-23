import type { TextDirection } from "@anbase/components";
import { Extension } from "@tiptap/core";
import type { Node as ProseMirrorNode } from "@tiptap/pm/model";
import { Plugin, PluginKey } from "@tiptap/pm/state";
import { Decoration, DecorationSet } from "@tiptap/pm/view";
import { AUTO_DIRECTION } from "./constants";

const EXTENSION_NAME = "blockEditorAttributes";

export interface EditorAttributesConfig {
  getAttributes: () => Record<string, string>;
  getDirection: () => TextDirection;
}

function autoDirectionDecorations(doc: ProseMirrorNode): DecorationSet {
  const decorations: Decoration[] = [];
  doc.descendants((node, pos) => {
    if (node.isBlock) {
      decorations.push(
        Decoration.node(pos, pos + node.nodeSize, { dir: AUTO_DIRECTION }),
      );
    }
  });
  return DecorationSet.create(doc, decorations);
}

// Attributes are read on every view update, so a changed label, read-only
// flag or open suggestion reaches the DOM without recreating the editor. With
// "auto", every block resolves its own direction the way the Markdown
// renderer's blocks do, without writing a `dir` attribute into the document.
export function createEditorAttributes(config: EditorAttributesConfig) {
  const cache = new WeakMap<ProseMirrorNode, DecorationSet>();
  const decorationsFor = (doc: ProseMirrorNode) => {
    const cached = cache.get(doc);
    if (cached) return cached;
    const created = autoDirectionDecorations(doc);
    cache.set(doc, created);
    return created;
  };
  return Extension.create({
    name: EXTENSION_NAME,
    addProseMirrorPlugins() {
      return [
        new Plugin({
          key: new PluginKey(EXTENSION_NAME),
          props: {
            attributes: () => config.getAttributes(),
            decorations: (state) =>
              config.getDirection() === AUTO_DIRECTION
                ? decorationsFor(state.doc)
                : null,
          },
        }),
      ];
    },
  });
}
