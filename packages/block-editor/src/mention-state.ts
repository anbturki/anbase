import { BORDER_WIDTH_CLASSES, cn } from "@anbase/ui";
import { MENTION_STATE, type MentionState } from "./constants";
import type { BlockEditorLabels } from "./label-defaults";
import type {
  MentionClassName,
  MentionRenderProps,
  MentionSource,
} from "./types";

const MENTION_STATE_CLASSES: Record<MentionState, string> = {
  resolved:
    "bg-[var(--block-editor-mention-bg,var(--muted))] text-[color:var(--block-editor-mention-fg,var(--primary-text))]",
  missing:
    "border-dashed border-[color:var(--block-editor-mention-missing-border,var(--destructive))] text-[color:var(--block-editor-mention-missing-fg,var(--destructive))] line-through",
  pending:
    "bg-[var(--block-editor-mention-bg,var(--muted))] text-[color:var(--block-editor-mention-pending-fg,var(--muted-foreground))] animate-pulse motion-reduce:animate-none",
};

export const MENTION_CHIP_CLASSES = `inline-block rounded-[var(--block-editor-mention-radius,calc(var(--radius)*0.6))] ${BORDER_WIDTH_CLASSES.all} border-transparent px-[var(--block-editor-mention-padding-x,0.25em)] align-baseline`;

interface Resolution {
  state: MentionState;
  label: string | undefined;
}

export function resolveMention(
  source: MentionSource | undefined,
  id: string,
  snapshotLabel: string | undefined,
): Resolution {
  if (source === undefined) {
    return { state: MENTION_STATE.missing, label: snapshotLabel };
  }
  if (source.resolve === undefined) {
    return { state: MENTION_STATE.resolved, label: snapshotLabel };
  }
  const resolved = source.resolve(id);
  if (resolved !== undefined) {
    return { state: MENTION_STATE.resolved, label: resolved.label };
  }
  const ready = source.ready ?? true;
  return {
    state: ready ? MENTION_STATE.missing : MENTION_STATE.pending,
    label: snapshotLabel,
  };
}

export function statusText(
  labels: BlockEditorLabels,
  props: MentionRenderProps,
): string | null {
  const args = {
    kind: props.kind,
    id: props.id,
    label: props.label ?? props.id,
  };
  if (props.state === MENTION_STATE.missing) return labels.missingMention(args);
  if (props.state === MENTION_STATE.pending) return labels.pendingMention(args);
  return null;
}

export function chipClassName(
  props: MentionRenderProps,
  shared: MentionClassName | undefined,
  source: MentionSource | undefined,
): string {
  const sharedClasses = typeof shared === "function" ? shared(props) : shared;
  return cn(
    MENTION_CHIP_CLASSES,
    MENTION_STATE_CLASSES[props.state],
    sharedClasses,
    source?.className,
  );
}
