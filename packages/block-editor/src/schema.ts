import type { Extensions } from "@tiptap/core";
import { StarterKit } from "@tiptap/starter-kit";
import {
  BLOCK_KIND,
  type BlockKind,
  HEADING_KINDS,
  HEADING_LEVELS,
  type HeadingLevel,
  INLINE_MARK,
  type InlineMark,
} from "./constants";
import { isAllowedHref, type LinkPolicy, protocolSet } from "./links";

export interface LinkConfig extends LinkPolicy {
  rel: string;
  target: string;
  openOnClick: boolean;
}

export interface SchemaConfig {
  blocks: readonly BlockKind[];
  marks: readonly InlineMark[];
  links: LinkConfig;
}

export function headingLevels(blocks: readonly BlockKind[]): HeadingLevel[] {
  return HEADING_KINDS.filter((kind) => blocks.includes(kind)).map(
    (kind) => HEADING_LEVELS[kind],
  );
}

function linkExtension(links: LinkConfig) {
  const allowed = protocolSet(links.protocols);
  return {
    openOnClick: links.openOnClick,
    HTMLAttributes: { rel: links.rel, target: links.target },
    isAllowedUri: (url: string) => isAllowedHref(url, links, allowed),
  };
}

// Every StarterKit node or mark outside `blocks`/`marks` is left out of the
// schema, so the editor can never hold something Markdown cannot write.
export function createSchemaExtensions(config: SchemaConfig): Extensions {
  const blocks = new Set<BlockKind>(config.blocks);
  const marks = new Set<InlineMark>(config.marks);
  const levels = headingLevels(config.blocks);
  const hasList =
    blocks.has(BLOCK_KIND.bulletList) || blocks.has(BLOCK_KIND.orderedList);
  const on = (enabled: boolean) => (enabled ? {} : false);
  return [
    StarterKit.configure({
      heading: levels.length ? { levels } : false,
      bulletList: on(blocks.has(BLOCK_KIND.bulletList)),
      orderedList: on(blocks.has(BLOCK_KIND.orderedList)),
      listItem: on(hasList),
      listKeymap: on(hasList),
      blockquote: on(blocks.has(BLOCK_KIND.blockquote)),
      codeBlock: on(blocks.has(BLOCK_KIND.codeBlock)),
      horizontalRule: on(blocks.has(BLOCK_KIND.divider)),
      bold: on(marks.has(INLINE_MARK.bold)),
      italic: on(marks.has(INLINE_MARK.italic)),
      strike: on(marks.has(INLINE_MARK.strike)),
      code: on(marks.has(INLINE_MARK.code)),
      link: marks.has(INLINE_MARK.link) ? linkExtension(config.links) : false,
      underline: false,
      trailingNode: false,
    }),
  ];
}
