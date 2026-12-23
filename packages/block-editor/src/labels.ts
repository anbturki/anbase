import { BLOCK_KINDS, type BlockKind } from "./constants";
import {
  type BlockEditorLabels,
  type BlockLabel,
  DEFAULT_BLOCK_EDITOR_LABELS,
} from "./label-defaults";

export type BlockEditorLabelsInput = Partial<
  Omit<BlockEditorLabels, "blocks">
> & {
  blocks?: Partial<Record<BlockKind, Partial<BlockLabel>>>;
};

function resolveBlocks(
  input: BlockEditorLabelsInput["blocks"],
): Record<BlockKind, BlockLabel> {
  const defaults = DEFAULT_BLOCK_EDITOR_LABELS.blocks;
  const resolved = { ...defaults };
  for (const kind of BLOCK_KINDS) {
    resolved[kind] = { ...defaults[kind], ...input?.[kind] };
  }
  return resolved;
}

export function resolveLabels(
  input: BlockEditorLabelsInput | undefined,
): BlockEditorLabels {
  return {
    ...DEFAULT_BLOCK_EDITOR_LABELS,
    ...input,
    blocks: resolveBlocks(input?.blocks),
  };
}
