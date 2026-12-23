import {
  type BlockKind,
  DEFAULT_BLOCK_EDITOR_OPTIONS,
  type InlineMark,
} from "./constants";
import type { MarkdownLimits } from "./markdown-limits";
import { parseOrLiteral } from "./markdown-literal";
import { withMentions } from "./markdown-manager";
import { DEFAULT_MARKDOWN_MENTIONS } from "./markdown-mentions";
import { type NormalizeConfig, normalizeDocument } from "./normalize";
import type { EditorDocument, MarkdownMentions } from "./types";

export interface MarkdownConversionOptions {
  blocks?: readonly BlockKind[];
  marks?: readonly InlineMark[];
  linkProtocols?: readonly string[];
  relativeLinks?: boolean;
  mentionKinds?: readonly string[];
  maxDepth?: number;
  maxMarkdownLength?: number;
  maxMarkdownNesting?: number;
  maxMarkdownInlineCost?: number;
  maxMarkdownListItemCost?: number;
  maxMarkdownBlocks?: number;
  maxMarkdownTableCells?: number;
}

function normalizeConfigOf(
  options: MarkdownConversionOptions,
  mentions: MarkdownMentions,
): NormalizeConfig {
  return {
    blocks: options.blocks ?? DEFAULT_BLOCK_EDITOR_OPTIONS.blocks,
    marks: options.marks ?? DEFAULT_BLOCK_EDITOR_OPTIONS.marks,
    links: {
      protocols:
        options.linkProtocols ?? DEFAULT_BLOCK_EDITOR_OPTIONS.linkProtocols,
      relativeLinks:
        options.relativeLinks ?? DEFAULT_BLOCK_EDITOR_OPTIONS.relativeLinks,
    },
    maxDepth: options.maxDepth,
    mentionText: ({ kind, id }) => mentions.write(kind, id),
  };
}

function limitsOf(options: MarkdownConversionOptions): MarkdownLimits {
  const defaults = DEFAULT_BLOCK_EDITOR_OPTIONS;
  return {
    maxLength: options.maxMarkdownLength ?? defaults.maxMarkdownLength,
    maxNesting: options.maxMarkdownNesting ?? defaults.maxMarkdownNesting,
    maxInlineCost:
      options.maxMarkdownInlineCost ?? defaults.maxMarkdownInlineCost,
    maxListItemCost:
      options.maxMarkdownListItemCost ?? defaults.maxMarkdownListItemCost,
    maxBlocks: options.maxMarkdownBlocks ?? defaults.maxMarkdownBlocks,
    maxTableCells:
      options.maxMarkdownTableCells ?? defaults.maxMarkdownTableCells,
  };
}

export function toMarkdown(
  doc: EditorDocument,
  mentions: MarkdownMentions = DEFAULT_MARKDOWN_MENTIONS,
  options: MarkdownConversionOptions = {},
): string {
  const config = normalizeConfigOf(options, mentions);
  const normalized = normalizeDocument(doc, config);
  return withMentions({ mentions }, (manager) => manager.serialize(normalized));
}

export function fromMarkdown(
  markdown: string,
  mentions: MarkdownMentions = DEFAULT_MARKDOWN_MENTIONS,
  options: MarkdownConversionOptions = {},
): EditorDocument {
  const conversion = { mentions, kinds: options.mentionKinds };
  const parsed = withMentions(conversion, (manager) =>
    parseOrLiteral(markdown, limitsOf(options), (input) =>
      manager.parse(input),
    ),
  );
  return normalizeDocument(parsed, normalizeConfigOf(options, mentions));
}
