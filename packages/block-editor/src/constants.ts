import {
  DEFAULT_LINK_POLICY,
  DEFAULT_MARKDOWN_LIMITS,
  type FieldVariant,
  type Rounded,
  TEXT_DIRECTION,
  type TextDirection,
} from "@anbase/components";
import type { SuggestionPlacement } from "@tiptap/suggestion";
import {
  BLOCK_KINDS,
  type BlockKind,
  INLINE_MARKS,
  type InlineMark,
} from "./block-kinds";

export {
  BLOCK_KIND,
  BLOCK_KINDS,
  type BlockKind,
  HEADING_KINDS,
  HEADING_LEVELS,
  type HeadingKind,
  type HeadingLevel,
  INLINE_MARK,
  INLINE_MARKS,
  type InlineMark,
} from "./block-kinds";

export const AUTO_DIRECTION = TEXT_DIRECTION.auto;

export const MENTION_STATE = {
  resolved: "resolved",
  missing: "missing",
  pending: "pending",
} as const;
export const MENTION_STATES = [
  MENTION_STATE.resolved,
  MENTION_STATE.missing,
  MENTION_STATE.pending,
] as const;
export type MentionState = (typeof MENTION_STATES)[number];

export const SUGGESTION_TYPE = {
  slash: "slash",
  mention: "mention",
} as const;
export const SUGGESTION_TYPES = [
  SUGGESTION_TYPE.slash,
  SUGGESTION_TYPE.mention,
] as const;
export type SuggestionType = (typeof SUGGESTION_TYPES)[number];

export const SUGGESTION_PLACEMENTS = [
  "top",
  "top-start",
  "top-end",
  "bottom",
  "bottom-start",
  "bottom-end",
] as const satisfies readonly SuggestionPlacement[];

// A code block language is written into the fence's info string, where a
// newline or backtick would end the fence and turn the rest into Markdown.
export const CODE_LANGUAGE_PATTERN = /^[\w+#.-]*$/;

export interface BlockEditorOptions {
  blocks: readonly BlockKind[];
  marks: readonly InlineMark[];
  slash: boolean;
  slashTrigger: string;
  changeDebounceMs: number;
  readOnly: boolean;
  autoFocus: boolean;
  dir: TextDirection;
  linkProtocols: readonly string[];
  relativeLinks: boolean;
  linkRel: string;
  linkTarget: string;
  openLinksOnClick: boolean;
  maxDepth: number;
  maxMarkdownLength: number;
  maxMarkdownNesting: number;
  maxMarkdownInlineCost: number;
  maxMarkdownListItemCost: number;
  maxMarkdownBlocks: number;
  maxMarkdownTableCells: number;
  suggestionPlacement: SuggestionPlacement;
  suggestionOffset: number;
  suggestionLayerClassName: string;
  mentionDebounceMs: number;
  mentionMinQueryLength: number;
  variant: FieldVariant;
  rounded: Rounded;
}

export const DEFAULT_BLOCK_EDITOR_OPTIONS = {
  blocks: BLOCK_KINDS,
  marks: INLINE_MARKS,
  slash: true,
  slashTrigger: "/",
  changeDebounceMs: 150,
  readOnly: false,
  autoFocus: false,
  dir: AUTO_DIRECTION,
  linkProtocols: DEFAULT_LINK_POLICY.protocols,
  relativeLinks: DEFAULT_LINK_POLICY.relativeLinks,
  linkRel: DEFAULT_LINK_POLICY.rel,
  linkTarget: DEFAULT_LINK_POLICY.target,
  openLinksOnClick: false,
  maxDepth: 100,
  maxMarkdownLength: DEFAULT_MARKDOWN_LIMITS.maxLength,
  maxMarkdownNesting: DEFAULT_MARKDOWN_LIMITS.maxNesting,
  maxMarkdownInlineCost: DEFAULT_MARKDOWN_LIMITS.maxInlineCost,
  maxMarkdownListItemCost: DEFAULT_MARKDOWN_LIMITS.maxListItemCost,
  // The block count bounds Markdown's per-block render cost; fromMarkdown
  // builds 66,000 paragraphs in about 0.15 s, so the editor needs no cap.
  maxMarkdownBlocks: Number.POSITIVE_INFINITY,
  maxMarkdownTableCells: DEFAULT_MARKDOWN_LIMITS.maxTableCells,
  suggestionPlacement: "bottom-start",
  suggestionOffset: 4,
  // The stacking layer every other floating surface (PopoverContent) uses.
  suggestionLayerClassName: "z-50",
  mentionDebounceMs: 0,
  mentionMinQueryLength: 0,
  variant: "outline",
  rounded: "lg",
} as const satisfies BlockEditorOptions;
