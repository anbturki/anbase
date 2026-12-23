import type { ChainedCommands } from "@tiptap/core";
import {
  BLOCK_KIND,
  BLOCK_KINDS,
  type BlockKind,
  HEADING_LEVELS,
} from "./constants";
import type { BlockLabel } from "./label-defaults";
import type { SlashCommandContext, SlashItem } from "./types";

type BlockCommand = (chain: ChainedCommands) => ChainedCommands;

const BLOCK_COMMANDS: Record<BlockKind, BlockCommand> = {
  paragraph: (chain) => chain.setParagraph(),
  heading1: (chain) =>
    chain.setHeading({ level: HEADING_LEVELS[BLOCK_KIND.heading1] }),
  heading2: (chain) =>
    chain.setHeading({ level: HEADING_LEVELS[BLOCK_KIND.heading2] }),
  heading3: (chain) =>
    chain.setHeading({ level: HEADING_LEVELS[BLOCK_KIND.heading3] }),
  bulletList: (chain) => chain.toggleBulletList(),
  orderedList: (chain) => chain.toggleOrderedList(),
  blockquote: (chain) => chain.toggleBlockquote(),
  codeBlock: (chain) => chain.toggleCodeBlock(),
  divider: (chain) => chain.setHorizontalRule(),
};

function blockRunner(kind: BlockKind) {
  return ({ editor, range }: SlashCommandContext) => {
    BLOCK_COMMANDS[kind](editor.chain().focus().deleteRange(range)).run();
  };
}

export function createBlockSlashItems(
  blocks: readonly BlockKind[],
  labels: Record<BlockKind, BlockLabel>,
): SlashItem[] {
  return BLOCK_KINDS.filter((kind) => blocks.includes(kind)).map((kind) => ({
    id: kind,
    label: labels[kind].title,
    description: labels[kind].description,
    run: blockRunner(kind),
  }));
}

function matches(item: SlashItem, query: string): boolean {
  const words = [item.label, item.id, ...(item.keywords ?? [])];
  return words.some((word) => word.toLowerCase().includes(query));
}

export function filterSlashItems(
  items: readonly SlashItem[],
  query: string,
): SlashItem[] {
  const needle = query.trim().toLowerCase();
  if (needle === "") return [...items];
  return items.filter((item) => matches(item, needle));
}
