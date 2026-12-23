import type { JSONContent } from "@tiptap/core";
import type { Schema } from "@tiptap/pm/model";
import {
  type BlockKind,
  DEFAULT_BLOCK_EDITOR_OPTIONS,
  type InlineMark,
} from "./constants";
import { type LinkPolicy, protocolSet } from "./links";
import { DEFAULT_MARKDOWN_MENTIONS } from "./markdown-mentions";
import { NODE_TYPE } from "./node-types";
import { normalizeNode, type WalkContext } from "./normalize-node";
import { readNode } from "./normalize-read";
import { asBlocks, paragraph } from "./normalize-shape";
import {
  type MentionText,
  type MentionTriggers,
  plainText,
  textToInline,
} from "./normalize-text";
import { headingLevels } from "./schema";

export { NODE_TYPE } from "./node-types";
export type { MentionText, MentionTriggers } from "./normalize-text";

export interface NormalizeConfig {
  blocks: readonly BlockKind[];
  marks: readonly InlineMark[];
  links: LinkPolicy;
  // The editor's schema: node and mark types it defines (a consumer's own
  // extensions) are kept; without it only anbase's own kinds survive.
  schema?: Schema;
  maxDepth?: number;
  mentionText?: MentionText;
  // Mention sources by kind, so a mention flattened to text keeps its live
  // trigger (`@`, `#`) rather than only the one stored on the node.
  sources?: MentionTriggers;
}

const defaultMentionText: MentionText = ({ kind, id }) =>
  DEFAULT_MARKDOWN_MENTIONS.write(kind, id);

function contextOf(config: NormalizeConfig): WalkContext {
  return {
    blocks: new Set(config.blocks),
    marks: new Set<string>(config.marks),
    levels: headingLevels(config.blocks),
    links: config.links,
    protocols: protocolSet(config.links.protocols),
    schema: config.schema,
    maxDepth: config.maxDepth ?? DEFAULT_BLOCK_EDITOR_OPTIONS.maxDepth,
    mentionText: config.mentionText ?? defaultMentionText,
    sources: config.sources,
  };
}

function fitsSchema(schema: Schema, content: JSONContent[]): boolean {
  try {
    schema.nodeFromJSON({ type: NODE_TYPE.doc, content }).check();
    return true;
  } catch {
    return false;
  }
}

// A block the schema still rejects (a consumer node in the wrong place)
// becomes its text rather than making Tiptap drop the whole document.
function fitToSchema(blocks: JSONContent[], context: WalkContext) {
  const { schema } = context;
  if (schema === undefined || fitsSchema(schema, blocks)) return blocks;
  return blocks.map((block) =>
    fitsSchema(schema, [block])
      ? block
      : paragraph(textToInline(plainText(block, context))),
  );
}

// Brings any value (stored JSON, parsed Markdown) inside the
// configured schema without losing text: a disabled block becomes its
// closest allowed shape, a disabled mark or a disallowed link keeps its text,
// and anything nested deeper than `maxDepth` is flattened to text.
export function normalizeDocument(
  doc: unknown,
  config: NormalizeConfig,
): JSONContent {
  const context = contextOf(config);
  const root = readNode(doc);
  const isDoc = root?.type === NODE_TYPE.doc;
  const children = isDoc ? root.content : [doc];
  const normalized = children.flatMap((child) =>
    normalizeNode(child, context, 1),
  );
  const blocks = fitToSchema(asBlocks(normalized, context.schema), context);
  if (!blocks.length) blocks.push(paragraph([]));
  const attrs = isDoc ? root.attrs : undefined;
  return { type: NODE_TYPE.doc, attrs, content: blocks };
}
