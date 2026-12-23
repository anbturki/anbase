import { useMemo } from "react";
import type { MentionRenderContextValue } from "./mention-chip";

export function useMentionContext({
  sources,
  labels,
  renderMention,
  className,
}: MentionRenderContextValue): MentionRenderContextValue {
  return useMemo(
    () => ({ sources, labels, renderMention, className }),
    [sources, labels, renderMention, className],
  );
}
