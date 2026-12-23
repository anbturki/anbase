import type { JSONContent } from "@tiptap/core";
import { cleanMarks, type MarkContext } from "./normalize-marks";
import type { RawNode } from "./normalize-read";
import { asBlocks, asInline } from "./normalize-shape";

// A node type anbase does not own survives when the editor's schema defines
// it (a consumer extension); otherwise it gives up its children.
export function normalizeCustom(
  node: RawNode,
  context: MarkContext,
  children: (node: RawNode) => JSONContent[],
): JSONContent[] {
  const { schema } = context;
  const type = schema?.nodes[node.type];
  if (type === undefined) return children(node);
  const base = {
    type: node.type,
    attrs: node.attrs,
    marks: type.isInline ? cleanMarks(node.marks, context) : undefined,
  };
  if (type.isLeaf) return [base];
  const content = type.inlineContent
    ? asInline(children(node), schema)
    : asBlocks(children(node), schema);
  return [{ ...base, content }];
}
