import type { FieldVariant, Rounded, TextDirection } from "@anbase/components";
import type { Middleware } from "@floating-ui/dom";
import type { Editor, Extensions } from "@tiptap/core";
import type { SuggestionPlacement } from "@tiptap/suggestion";
import type { ComponentProps, ReactNode } from "react";
import type { BlockKind, InlineMark } from "./constants";
import type { BlockEditorContentProps } from "./content-attributes";
import type { BlockEditorLabelsInput } from "./labels";
import type { BlockEditorOpenLink } from "./link-click";
import type {
  RenderSuggestionItem,
  SuggestionMenuClassNames,
} from "./suggestion-menu";
import type {
  EditorDocument,
  MentionClassName,
  MentionRenderProps,
  MentionSource,
  SlashItem,
} from "./types";

export type SlashItemsProp =
  | readonly SlashItem[]
  | ((defaults: SlashItem[]) => readonly SlashItem[]);

export interface BlockEditorProps
  extends Omit<
    ComponentProps<"div">,
    "onChange" | "defaultValue" | "dir" | "children"
  > {
  value?: EditorDocument;
  defaultValue?: EditorDocument;
  onChange?: (doc: EditorDocument) => void;
  changeDebounceMs?: number;
  readOnly?: boolean;
  autoFocus?: boolean;
  dir?: TextDirection;
  blocks?: readonly BlockKind[];
  marks?: readonly InlineMark[];
  slash?: boolean;
  slashTrigger?: string;
  slashItems?: SlashItemsProp;
  mentionSources?: readonly MentionSource[];
  mentionDebounceMs?: number;
  mentionMinQueryLength?: number;
  suggestionPlacement?: SuggestionPlacement;
  suggestionOffset?: number;
  suggestionContainer?: HTMLElement | string;
  suggestionMiddleware?: Middleware[];
  suggestionClassName?: string;
  suggestionClassNames?: SuggestionMenuClassNames;
  suggestionLayerClassName?: string;
  renderSuggestionItem?: RenderSuggestionItem;
  renderMention?: (props: MentionRenderProps) => ReactNode;
  mentionClassName?: MentionClassName;
  linkProtocols?: readonly string[];
  relativeLinks?: boolean;
  linkRel?: string;
  linkTarget?: string;
  openLinksOnClick?: boolean;
  onOpenLink?: BlockEditorOpenLink;
  maxDepth?: number;
  extensions?: Extensions;
  onReady?: (editor: Editor) => void;
  labels?: BlockEditorLabelsInput;
  variant?: FieldVariant;
  rounded?: Rounded;
  contentClassName?: string;
  contentProps?: BlockEditorContentProps;
  scrollerClassName?: string;
}

const BLOCK_EDITOR_SHELL_PROPS = [
  "value",
  "defaultValue",
  "onChange",
  "changeDebounceMs",
  "autoFocus",
  "onReady",
  "renderSuggestionItem",
  "suggestionClassName",
  "suggestionClassNames",
  "suggestionLayerClassName",
  "renderMention",
  "mentionClassName",
  "variant",
  "rounded",
  "className",
  "scrollerClassName",
] as const;
type ShellProp = (typeof BLOCK_EDITOR_SHELL_PROPS)[number];
export type BlockEditorSetupProps = Omit<BlockEditorProps, ShellProp>;

export function slashItemsFor(
  prop: SlashItemsProp | undefined,
  defaults: SlashItem[],
): readonly SlashItem[] {
  if (prop === undefined) return defaults;
  return typeof prop === "function" ? prop(defaults) : prop;
}
