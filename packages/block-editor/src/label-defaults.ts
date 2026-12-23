import type { BlockKind } from "./constants";

export interface BlockLabel {
  title: string;
  description: string;
}

export interface MentionLabelArgs {
  kind: string;
  id: string;
  /** The text the chip shows: the resolved or stored label, else the id. */
  label: string;
}

export interface BlockEditorLabels {
  editor: string;
  placeholder: (slashTrigger: string | null) => string;
  blocks: Record<BlockKind, BlockLabel>;
  slashMenu: string;
  mentionMenu: (kind: string) => string;
  noResults: string;
  loading: string;
  suggestionError: string;
  missingMention: (mention: MentionLabelArgs) => string;
  pendingMention: (mention: MentionLabelArgs) => string;
}

export const DEFAULT_BLOCK_EDITOR_LABELS: BlockEditorLabels = {
  editor: "Editor",
  placeholder: (slashTrigger) =>
    slashTrigger === null
      ? "Write something"
      : `Write something, or type ${slashTrigger} for blocks`,
  blocks: {
    paragraph: { title: "Text", description: "Plain paragraph" },
    heading1: { title: "Heading 1", description: "Large section heading" },
    heading2: { title: "Heading 2", description: "Medium section heading" },
    heading3: { title: "Heading 3", description: "Small section heading" },
    bulletList: { title: "Bulleted list", description: "A simple list" },
    orderedList: { title: "Numbered list", description: "A numbered list" },
    blockquote: { title: "Quote", description: "A quotation" },
    codeBlock: { title: "Code", description: "A block of code" },
    divider: { title: "Divider", description: "A horizontal rule" },
  },
  slashMenu: "Blocks",
  mentionMenu: (kind) => `Mention ${kind}`,
  noResults: "No results",
  loading: "Loading",
  suggestionError: "Could not load results",
  missingMention: () => " (missing)",
  pendingMention: () => " (loading)",
};
