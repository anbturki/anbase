import type { TextDirection } from "@anbase/components";
import { useState } from "react";
import type { BlockEditorLabels } from "./label-defaults";
import type { BlockEditorOpenLink } from "./link-click";
import type { MentionSource, SlashItem } from "./types";
import { useLatest } from "./use-latest";

export interface EditorGetterValues {
  slashItems: readonly SlashItem[];
  sources: ReadonlyMap<string, MentionSource>;
  labels: BlockEditorLabels;
  attributes: Record<string, string>;
  dir: TextDirection;
  slashTrigger: string | null;
  openLink: BlockEditorOpenLink;
}

// Stable functions the editor's extensions call at use time, so a new label,
// source or item list takes effect without recreating the editor.
export function useEditorGetters(values: EditorGetterValues) {
  const latest = useLatest(values);
  const [getters] = useState(() => ({
    getSlashItems: () => latest.current.slashItems,
    getSource: (kind: string) => latest.current.sources.get(kind),
    getPlaceholder: () =>
      latest.current.labels.placeholder(latest.current.slashTrigger),
    getAttributes: () => latest.current.attributes,
    getDirection: () => latest.current.dir,
    getOpenLink: () => latest.current.openLink,
  }));
  return getters;
}
