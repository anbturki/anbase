"use client";

import {
  NodeViewWrapper,
  type ReactNodeViewProps,
  ReactNodeViewRenderer,
} from "@tiptap/react";
import {
  type ComponentProps,
  createContext,
  forwardRef,
  type ReactNode,
  useContext,
} from "react";
import { AUTO_DIRECTION } from "./constants";
import {
  type BlockEditorLabels,
  DEFAULT_BLOCK_EDITOR_LABELS,
} from "./label-defaults";
import { mentionAttributes, mentionTrigger } from "./mention-node";
import { chipClassName, resolveMention, statusText } from "./mention-state";
import type {
  MentionClassName,
  MentionRenderProps,
  MentionSource,
} from "./types";

export { MENTION_CHIP_CLASSES, resolveMention } from "./mention-state";

export interface MentionRenderContextValue {
  sources: ReadonlyMap<string, MentionSource>;
  labels: BlockEditorLabels;
  renderMention?: (props: MentionRenderProps) => ReactNode;
  className?: MentionClassName;
}

export const MentionRenderContext = createContext<MentionRenderContextValue>({
  sources: new Map(),
  labels: DEFAULT_BLOCK_EDITOR_LABELS,
});

function DefaultMention({
  props,
  labels,
}: {
  props: MentionRenderProps;
  labels: BlockEditorLabels;
}) {
  const status = statusText(labels, props);
  return (
    <>
      {props.trigger}
      {props.label ?? props.id}
      {status !== null && <span className="sr-only">{status}</span>}
    </>
  );
}

// NodeViewWrapper spreads its `as` prop onto the element it renders; this
// span drops it so the chip carries no stray `as` attribute.
const ChipSpan = forwardRef<
  HTMLSpanElement,
  ComponentProps<"span"> & { as?: unknown }
>(({ as: _as, ...props }, ref) => <span ref={ref} {...props} />);
ChipSpan.displayName = "MentionChip";

function MentionChipView({ node }: ReactNodeViewProps) {
  const context = useContext(MentionRenderContext);
  const { id, kind, label } = mentionAttributes(node.attrs);
  const safeKind = kind ?? "";
  const safeId = id ?? "";
  const source = context.sources.get(safeKind);
  const resolution = resolveMention(source, safeId, label ?? undefined);
  const props: MentionRenderProps = {
    kind: safeKind,
    id: safeId,
    trigger: mentionTrigger(node.attrs, source),
    ...resolution,
  };
  return (
    <NodeViewWrapper
      as={ChipSpan}
      data-slot="mention"
      dir={AUTO_DIRECTION}
      data-kind={safeKind}
      data-state={resolution.state}
      className={chipClassName(props, context.className, source)}
    >
      {context.renderMention ? (
        context.renderMention(props)
      ) : (
        <DefaultMention props={props} labels={context.labels} />
      )}
    </NodeViewWrapper>
  );
}

export const mentionNodeView = ReactNodeViewRenderer(MentionChipView, {
  as: "span",
});
