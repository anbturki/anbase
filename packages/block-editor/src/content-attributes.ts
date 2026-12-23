import type { TextDirection } from "@anbase/components";
import { cn } from "@anbase/ui";
import type { AriaAttributes } from "react";
import type { BlockEditorLabels } from "./label-defaults";

export const BLOCK_EDITOR_CONTENT_CLASSES =
  "min-h-full outline-hidden p-[var(--block-editor-padding,calc(var(--spacing)*3))] caret-[var(--block-editor-caret-color,currentColor)] [&_[data-placeholder]]:before:pointer-events-none [&_[data-placeholder]]:before:float-start [&_[data-placeholder]]:before:h-0 [&_[data-placeholder]]:before:text-[color:var(--block-editor-placeholder-color,var(--muted-foreground))] [&_[data-placeholder]]:before:content-[attr(data-placeholder)]";

export const BLOCK_EDITOR_OWNED_ARIA = [
  "aria-activedescendant",
  "aria-autocomplete",
  "aria-controls",
  "aria-haspopup",
  "aria-label",
  "aria-multiline",
  "aria-readonly",
] as const;
type OwnedAria = (typeof BLOCK_EDITOR_OWNED_ARIA)[number];
const OWNED_ARIA: ReadonlySet<string> = new Set(BLOCK_EDITOR_OWNED_ARIA);

type ContentAttributeValue = string | number | boolean | undefined;

export type BlockEditorContentProps = Omit<AriaAttributes, OwnedAria> & {
  id?: string;
  lang?: string;
  title?: string;
  spellcheck?: boolean;
  [dataAttribute: `data-${string}`]: ContentAttributeValue;
};

export interface ContentAttributesInput {
  labels: BlockEditorLabels;
  readOnly: boolean;
  dir: TextDirection;
  className: string | undefined;
  contentProps: BlockEditorContentProps | undefined;
  hasPopup: boolean;
  listboxId: string | null;
  activeOptionId: string | null;
}

function consumerAttributes(
  props: BlockEditorContentProps | undefined,
): Record<string, string> {
  const attributes: Record<string, string> = {};
  for (const [name, value] of Object.entries(props ?? {})) {
    const owned = OWNED_ARIA.has(name);
    if (!owned && value !== undefined) attributes[name] = String(value);
  }
  return attributes;
}

// WAI-ARIA 1.2 allows aria-activedescendant and aria-autocomplete on a
// textbox but not aria-expanded, so an open menu is announced through
// aria-controls alone. Consumer attributes never override this wiring; the
// default aria-label gives way to a consumer aria-labelledby.
export function contentAttributes(
  input: ContentAttributesInput,
): Record<string, string> {
  const attributes: Record<string, string> = {
    ...consumerAttributes(input.contentProps),
    role: "textbox",
    "aria-multiline": "true",
    "aria-readonly": String(input.readOnly),
    "data-prose": "",
    dir: input.dir,
    class: cn(BLOCK_EDITOR_CONTENT_CLASSES, input.className),
  };
  if (attributes["aria-labelledby"] === undefined) {
    attributes["aria-label"] = input.labels.editor;
  }
  if (input.hasPopup) {
    attributes["aria-haspopup"] = "listbox";
    attributes["aria-autocomplete"] = "list";
  }
  if (input.listboxId !== null) attributes["aria-controls"] = input.listboxId;
  if (input.activeOptionId !== null) {
    attributes["aria-activedescendant"] = input.activeOptionId;
  }
  return attributes;
}
