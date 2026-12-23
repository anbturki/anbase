import {
  type Extensions,
  getSchema,
  type JSONContent,
  Mark,
  Node,
} from "@tiptap/core";
import {
  type BlockKind,
  DEFAULT_BLOCK_EDITOR_OPTIONS,
  type InlineMark,
} from "../src/constants";
import { createMentionNode } from "../src/mention-node";
import type { NormalizeConfig } from "../src/normalize";
import { createSchemaExtensions } from "../src/schema";

export const CALLOUT = "callout";
export const CHIP = "chip";
export const HIGHLIGHT = "highlight";
export const STEPS = "steps";
const STEP = "step";

export const Callout = Node.create({
  name: CALLOUT,
  group: "block",
  content: "inline*",
  addAttributes: () => ({ tone: { default: null } }),
  parseHTML: () => [{ tag: "aside" }],
  renderHTML: ({ HTMLAttributes }) => ["aside", HTMLAttributes, 0],
});

export const Chip = Node.create({
  name: CHIP,
  group: "inline",
  inline: true,
  atom: true,
  addAttributes: () => ({ value: { default: null } }),
  parseHTML: () => [{ tag: "span[data-chip]" }],
  renderHTML: ({ HTMLAttributes }) => [
    "span",
    { "data-chip": "", ...HTMLAttributes },
  ],
});

export const Highlight = Mark.create({
  name: HIGHLIGHT,
  parseHTML: () => [{ tag: "mark" }],
  renderHTML: ({ HTMLAttributes }) => ["mark", HTMLAttributes, 0],
});

const Steps = Node.create({
  name: STEPS,
  group: "block",
  content: `${STEP}+`,
  renderHTML: () => ["ol", 0],
});

const Step = Node.create({
  name: STEP,
  content: "paragraph",
  renderHTML: () => ["li", 0],
});

export const CUSTOM_EXTENSIONS: Extensions = [
  Callout,
  Chip,
  Highlight,
  Steps,
  Step,
];

export function configFor(
  blocks: readonly BlockKind[] = DEFAULT_BLOCK_EDITOR_OPTIONS.blocks,
  marks: readonly InlineMark[] = DEFAULT_BLOCK_EDITOR_OPTIONS.marks,
): NormalizeConfig {
  return {
    blocks,
    marks,
    links: {
      protocols: DEFAULT_BLOCK_EDITOR_OPTIONS.linkProtocols,
      relativeLinks: DEFAULT_BLOCK_EDITOR_OPTIONS.relativeLinks,
    },
  };
}

export function editorExtensions(
  config: NormalizeConfig,
  extra: Extensions = [],
): Extensions {
  const links = {
    ...config.links,
    rel: DEFAULT_BLOCK_EDITOR_OPTIONS.linkRel,
    target: DEFAULT_BLOCK_EDITOR_OPTIONS.linkTarget,
    openOnClick: false,
  };
  return [
    ...createSchemaExtensions({ ...config, links }),
    createMentionNode({}),
    ...extra,
  ];
}

export function schemaFor(config: NormalizeConfig, extra: Extensions = []) {
  return getSchema(editorExtensions(config, extra));
}

export function paragraphOf(content: readonly unknown[]) {
  return { type: "doc", content: [{ type: "paragraph", content }] };
}

export function firstInline(doc: JSONContent): JSONContent | undefined {
  return doc.content?.[0]?.content?.[0];
}

export function nest(
  depth: number,
  leaf: unknown,
  type = "blockquote",
): unknown {
  let node = leaf;
  for (let level = 0; level < depth; level += 1) {
    node = { type, content: [node] };
  }
  return node;
}

export function textOf(doc: JSONContent): string {
  return (
    JSON.stringify(doc)
      .match(/"text":"[^"]*"/g)
      ?.join("") ?? ""
  );
}
